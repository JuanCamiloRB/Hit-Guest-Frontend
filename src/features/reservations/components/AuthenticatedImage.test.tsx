import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"

const getState = vi.hoisted(() => vi.fn())

vi.mock("@/lib/store/auth-store", () => ({ useAuthStore: { getState } }))
vi.mock("@/lib/config", () => ({ CONFIG: { API_URL_GUEST: "https://guest.hit.tools/api/v1" } }))

import { AuthenticatedImage } from "./AuthenticatedImage"

const API_IMAGE = "https://guest.hit.tools/api/v1/reservations/r/identity-documents/g/front"

function imageResponse() {
    return { ok: true, status: 200, blob: async () => new Blob(["bytes"], { type: "image/jpeg" }) }
}

function authHeaderOf(fetchMock: ReturnType<typeof vi.fn>): string | undefined {
    const [, init] = fetchMock.mock.calls[0]
    return (init?.headers as Record<string, string>)?.Authorization
}

beforeEach(() => {
    vi.clearAllMocks()
    getState.mockReturnValue({ user: { token: "pm-token" } })
    vi.stubGlobal("URL", Object.assign(URL, {
        createObjectURL: vi.fn(() => "blob:mock"),
        revokeObjectURL: vi.fn(),
    }))
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe("AuthenticatedImage — token", () => {
    it("adjunta el Bearer cuando la imagen es del propio origen de la API", async () => {
        const fetchMock = vi.fn().mockResolvedValue(imageResponse())
        vi.stubGlobal("fetch", fetchMock)

        render(<AuthenticatedImage src={API_IMAGE} alt="Documento" />)

        await waitFor(() => expect(fetchMock).toHaveBeenCalled())
        expect(authHeaderOf(fetchMock)).toBe("Bearer pm-token")
    })

    it("NUNCA manda el token del PM a un host de imágenes ajeno", async () => {
        const fetchMock = vi.fn().mockResolvedValue(imageResponse())
        vi.stubGlobal("fetch", fetchMock)

        render(<AuthenticatedImage src="https://otro-host.com/foto.jpg" alt="Documento" />)

        await waitFor(() => expect(fetchMock).toHaveBeenCalled())
        expect(authHeaderOf(fetchMock)).toBeUndefined()
    })
})

describe("AuthenticatedImage — errores", () => {
    it("un 404 dice que el documento no está, no un error genérico", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 404 }))

        render(<AuthenticatedImage src={API_IMAGE} alt="Documento" />)

        expect(await screen.findByText("No disponible")).toBeInTheDocument()
    })

    it("un 401 avisa de la sesión pero NO cierra la sesión del PM", async () => {
        // Cerrar sesión por una miniatura echaría al PM a /login en medio de la
        // reserva que está revisando.
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 401 }))

        render(<AuthenticatedImage src={API_IMAGE} alt="Documento" />)

        expect(await screen.findByText("Sesión expirada")).toBeInTheDocument()
        // El store solo se leyó para el token; nadie disparó un logout.
        expect(getState).toHaveBeenCalled()
    })

    it("un fallo de red se distingue de una respuesta del servidor", async () => {
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")))

        render(<AuthenticatedImage src={API_IMAGE} alt="Documento" />)

        expect(await screen.findByText("No se pudo cargar")).toBeInTheDocument()
    })

    it("no reintenta tras un 404 cuando el componente se vuelve a renderizar", async () => {
        const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 404 })
        vi.stubGlobal("fetch", fetchMock)

        const { rerender } = render(<AuthenticatedImage src={API_IMAGE} alt="Documento" />)
        await screen.findByText("No disponible")
        rerender(<AuthenticatedImage src={API_IMAGE} alt="Documento" />)

        expect(fetchMock).toHaveBeenCalledTimes(1)
    })
})

describe("AuthenticatedImage — ciclo de vida del blob", () => {
    it("libera el object URL al desmontar", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(imageResponse()))

        const { unmount } = render(<AuthenticatedImage src={API_IMAGE} alt="Documento" />)
        await screen.findByAltText("Documento")
        unmount()

        expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:mock")
    })
})

describe("AuthenticatedImage — evidencia (contrato 2026-11-26)", () => {
    const EVIDENCE = "https://guest.hit.tools/api/v1/reservations/r/guests/g/verification/attempts/41/evidence/front"

    it("con `requireApiOrigin`, una URL de otro origen NO se descarga, ni anónima", async () => {
        const fetchMock = vi.fn().mockResolvedValue(imageResponse())
        vi.stubGlobal("fetch", fetchMock)

        render(<AuthenticatedImage src="https://otro-host.com/evidence/front" alt="Intento — Frente" requireApiOrigin />)

        expect(await screen.findByText("No disponible")).toBeInTheDocument()
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it("con `requireApiOrigin` y el origen de la API, descarga con el Bearer y el idioma", async () => {
        const fetchMock = vi.fn().mockResolvedValue(imageResponse())
        vi.stubGlobal("fetch", fetchMock)

        render(<AuthenticatedImage src={EVIDENCE} alt="Intento — Frente" requireApiOrigin />)

        await waitFor(() => expect(fetchMock).toHaveBeenCalled())
        const [, init] = fetchMock.mock.calls[0]
        expect(init.headers).toMatchObject({ Authorization: "Bearer pm-token", "X-Locale": expect.any(String) })
        expect(init.cache).toBe("no-store")
    })

    it("un 404 con `message` JSON (evidencia purgada) muestra el texto del backend", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
            ok: false, status: 404,
            headers: new Headers({ "content-type": "application/json" }),
            json: async () => ({ message: "La evidencia de este intento ya se eliminó." }),
        }))

        render(<AuthenticatedImage src={EVIDENCE} alt="Intento — Frente" requireApiOrigin />)

        expect(await screen.findByText("La evidencia de este intento ya se eliminó.")).toBeInTheDocument()
    })

    it("cancela la descarga al desmontar", async () => {
        let signal: AbortSignal | undefined
        vi.stubGlobal("fetch", vi.fn().mockImplementation((_url: string, init: RequestInit) => {
            signal = init.signal ?? undefined
            return new Promise(() => {})
        }))

        const { unmount } = render(<AuthenticatedImage src={EVIDENCE} alt="Intento — Frente" requireApiOrigin />)
        await waitFor(() => expect(signal).toBeDefined())
        expect(signal!.aborted).toBe(false)
        unmount()
        expect(signal!.aborted).toBe(true)
    })
})

describe("AuthenticatedImage — el `message` del backend solo para evidencia 404 (revisión 2026-11-30)", () => {
    const jsonError = (status: number, message: string) => ({
        ok: false, status,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => ({ message }),
    })

    it("un 401 JSON de un documento sigue diciendo «Sesión expirada», no «Unauthenticated.»", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonError(401, "Unauthenticated.")))
        render(<AuthenticatedImage src={API_IMAGE} alt="Documento" />)
        expect(await screen.findByText("Sesión expirada")).toBeInTheDocument()
        expect(screen.queryByText("Unauthenticated.")).toBeNull()
    })

    it("un 404 de Laravel en un documento no muestra el nombre de una clase interna", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonError(404, "No query results for model [App\\Models\\Guest].")))
        render(<AuthenticatedImage src={API_IMAGE} alt="Documento" />)
        expect(await screen.findByText("No disponible")).toBeInTheDocument()
        expect(screen.queryByText(/App\\Models/)).toBeNull()
    })

    it("en evidencia, un 401 o 403 también usa el texto local", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonError(403, "This action is unauthorized.")))
        render(<AuthenticatedImage src={API_IMAGE} alt="Evidencia" requireApiOrigin />)
        expect(await screen.findByText("Sin permiso")).toBeInTheDocument()
    })

    it("a otro host no le manda los encabezados de idioma (evita una verificación de CORS)", async () => {
        const fetchMock = vi.fn().mockResolvedValue(imageResponse())
        vi.stubGlobal("fetch", fetchMock)
        render(<AuthenticatedImage src="https://cdn.otro-host.com/foto.jpg" alt="Documento" />)
        await waitFor(() => expect(fetchMock).toHaveBeenCalled())
        expect(fetchMock.mock.calls[0][1].headers).toEqual({ Accept: "image/*" })
    })
})
