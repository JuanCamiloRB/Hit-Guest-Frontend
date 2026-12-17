import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { KunasStatusCard } from "./KunasStatusCard"
import { KunasIntegrationPanel } from "./KunasIntegrationPanel"
import { useKunasIntegration } from "../hooks/useKunasIntegration"
import type { Integration } from "../types"

const mocks = vi.hoisted(() => ({
    getKunas: vi.fn(),
    activate: vi.fn(),
    deactivate: vi.fn(),
    updateConfiguration: vi.fn(),
    connect: vi.fn(),
}))

vi.mock("../services/integrations-service", () => ({
    integrationsService: {
        getKunas: mocks.getKunas,
        activate: mocks.activate,
        deactivate: mocks.deactivate,
        updateConfiguration: mocks.updateConfiguration,
        connect: mocks.connect,
        disconnect: vi.fn(),
    },
}))

const rejected: Integration = {
    token: "int-1",
    providerId: 5,
    name: "Kunas",
    parameters: { email: "pm@example.com", pmsProperties: [] },
    statusProviderId: 8,
    credentialsStatus: { status: "rejected", reason: "login_rejected", providerMessage: "HTTP 401", since: null },
} as Integration

const noop = async () => {}

describe("KunasStatusCard — credenciales rechazadas (nota backend 2026-11-11)", () => {
    it("muestra el aviso y el único botón de credenciales dice «Actualizar credenciales»", () => {
        render(<KunasStatusCard integration={rejected} importing={false} onSetActive={noop} onUpdateCredentials={noop} onDisconnect={noop} />)
        expect(screen.getByText("Credenciales rechazadas")).toBeInTheDocument()
        expect(screen.getByText(/usuario o la contraseña fueron rechazados/)).toBeInTheDocument()
        expect(screen.getByText("Mensaje del proveedor: HTTP 401")).toBeInTheDocument()
        expect(screen.getByRole("button", { name: /Actualizar credenciales/ })).toBeInTheDocument()
        expect(screen.queryByRole("button", { name: /Editar credenciales/ })).toBeNull()
    })

    it("sin pausa, el botón de siempre y ningún aviso", () => {
        render(<KunasStatusCard integration={{ ...rejected, credentialsStatus: null }} importing={false} onSetActive={noop} onUpdateCredentials={noop} onDisconnect={noop} />)
        expect(screen.queryByText(/Credenciales rechazadas/)).toBeNull()
        expect(screen.getByRole("button", { name: /Editar credenciales/ })).toBeInTheDocument()
    })
})

describe("useKunasIntegration — qué respuesta levanta la pausa", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.getKunas.mockResolvedValue(rejected)
    })

    it("pausar o activar no la levanta: si la respuesta no trae el campo, se conserva", async () => {
        const withoutField = { ...rejected }
        delete withoutField.credentialsStatus
        mocks.deactivate.mockResolvedValue({ ...withoutField, statusProviderId: 10 })
        const { result } = renderHook(() => useKunasIntegration())
        await waitFor(() => expect(result.current.integration).not.toBeNull())
        await act(async () => { await result.current.setActive(false) })
        expect(result.current.integration?.statusProviderId).toBe(10)
        expect(result.current.integration?.credentialsStatus).toEqual(rejected.credentialsStatus)
    })

    it("guardar credenciales sí la levanta, aunque la respuesta no traiga el campo", async () => {
        const withoutField = { ...rejected }
        delete withoutField.credentialsStatus
        mocks.updateConfiguration.mockResolvedValue(withoutField)
        const { result } = renderHook(() => useKunasIntegration())
        await waitFor(() => expect(result.current.integration).not.toBeNull())
        await act(async () => { await result.current.updateCredentials({ email: "pm@example.com", password: "x" }) })
        expect(result.current.integration?.credentialsStatus).toBeNull()
    })
})

describe("KunasStatusCard — el diálogo no se desmonta al levantar la pausa", () => {
    it("guardar quita el aviso pero el diálogo abierto sigue montado", async () => {
        const { fireEvent } = await import("@testing-library/react")
        const { rerender } = render(<KunasStatusCard integration={rejected} importing={false} onSetActive={noop} onUpdateCredentials={noop} onDisconnect={noop} />)
        fireEvent.click(screen.getByRole("button", { name: /Actualizar credenciales/ }))
        expect(screen.getByRole("dialog")).toBeInTheDocument()
        // El guardado levantó la pausa: llega la integración sin rechazo.
        rerender(<KunasStatusCard integration={{ ...rejected, credentialsStatus: null }} importing={false} onSetActive={noop} onUpdateCredentials={noop} onDisconnect={noop} />)
        expect(screen.queryByText(/Credenciales rechazadas/)).toBeNull()
        expect(screen.getByRole("dialog")).toBeInTheDocument()
    })
})

describe("Integraciones — respuestas sin la integración completa (crash de producción 2026-11-18)", () => {
    beforeEach(() => vi.clearAllMocks())

    it("la tarjeta no revienta si `parameters` faltara: dice «—» en el correo", () => {
        const broken = { ...rejected, credentialsStatus: null, parameters: undefined } as unknown as Integration
        render(<KunasStatusCard integration={broken} importing={false} onSetActive={noop} onUpdateCredentials={noop} onDisconnect={noop} />)
        expect(screen.getByText("—")).toBeInTheDocument()
    })

    it("conectar con un 202 sin la integración: se vuelve a pedir; si todavía no existe, se dice que se está procesando", async () => {
        mocks.getKunas.mockResolvedValueOnce(null).mockResolvedValueOnce(null)
        mocks.connect.mockResolvedValueOnce(null)
        const { result } = renderHook(() => useKunasIntegration())
        await waitFor(() => expect(result.current.isLoading).toBe(false))
        await act(async () => { await result.current.connect({ email: "a@b.co", password: "x" }) })
        await waitFor(() => expect(mocks.getKunas).toHaveBeenCalledTimes(2))
        expect(result.current.justConnected).toBe(true)
        expect(result.current.integration).toBeNull()
    })

    it("conectar con un 202 sin la integración y el GET ya la trae: se muestra la integración", async () => {
        mocks.getKunas.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...rejected, credentialsStatus: null })
        mocks.connect.mockResolvedValueOnce(null)
        const { result } = renderHook(() => useKunasIntegration())
        await waitFor(() => expect(result.current.isLoading).toBe(false))
        await act(async () => { await result.current.connect({ email: "a@b.co", password: "x" }) })
        await waitFor(() => expect(result.current.integration?.token).toBe("int-1"))
    })

    it("pausar con una respuesta sin la integración: se conserva lo que se veía y se relee", async () => {
        mocks.getKunas.mockResolvedValue({ ...rejected, credentialsStatus: null })
        mocks.deactivate.mockResolvedValueOnce(null)
        const { result } = renderHook(() => useKunasIntegration())
        await waitFor(() => expect(result.current.integration?.token).toBe("int-1"))
        await act(async () => { await result.current.setActive(false) })
        await waitFor(() => expect(mocks.getKunas).toHaveBeenCalledTimes(2))
        expect(result.current.integration?.token).toBe("int-1")
    })

    it("el panel, tras conectar sin que la integración exista todavía, avisa y no pide reconectar", async () => {
        mocks.getKunas.mockResolvedValue(null)
        mocks.connect.mockResolvedValueOnce(null)
        render(<KunasIntegrationPanel />)
        await screen.findByRole("button", { name: /Conectar/ })
        await act(async () => {
            fireEvent.change(screen.getByLabelText(/Email/), { target: { value: "pm@x.co" } })
            fireEvent.change(screen.getByLabelText(/Contraseña/), { target: { value: "secreto" } })
        })
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Conectar/ })) })
        expect(await screen.findByText("Recibimos la conexión con KunasPMS")).toBeInTheDocument()
        expect(screen.getByText(/No hace falta volver a conectar/)).toBeInTheDocument()
    })
})

describe("KunasStatusCard — una sola tarjeta con estado, resumen y acciones (rediseño de Configuración)", () => {
    const ok = { ...rejected, credentialsStatus: null, parameters: { email: "pm@example.com", pmsProperties: [{}, {}] } } as unknown as Integration

    it("conectada: estado, correo y cuántas propiedades, sin cuerpo de avisos", () => {
        render(<KunasStatusCard integration={ok} importing={false} onSetActive={noop} onUpdateCredentials={noop} onDisconnect={noop} />)
        expect(screen.getByRole("heading", { name: "Kunas PMS" })).toBeInTheDocument()
        expect(screen.getByText("Activa")).toBeInTheDocument()
        expect(screen.getByText("pm@example.com")).toBeInTheDocument()
        expect(screen.getByText("propiedades sincronizadas")).toBeInTheDocument()
        expect(screen.getByText("2")).toBeInTheDocument()
        expect(screen.queryByText(/En pausa/)).toBeNull()
        for (const name of [/Editar credenciales/, /Pausar/, /Desconectar/]) {
            expect(screen.getByRole("button", { name })).toBeInTheDocument()
        }
    })

    it("una sola propiedad se dice en singular", () => {
        const one = { ...ok, parameters: { email: "pm@example.com", pmsProperties: [{}] } } as unknown as Integration
        render(<KunasStatusCard integration={one} importing={false} onSetActive={noop} onUpdateCredentials={noop} onDisconnect={noop} />)
        expect(screen.getByText("propiedad sincronizada")).toBeInTheDocument()
    })

    it("importando: dice «Importando propiedades…» en vez del conteo y muestra el aviso que recibe", () => {
        render(
            <KunasStatusCard
                integration={ok}
                importing
                importNotice={<p>aviso de importación</p>}
                onSetActive={noop}
                onUpdateCredentials={noop}
                onDisconnect={noop}
            />,
        )
        expect(screen.getByText("Importando propiedades…")).toBeInTheDocument()
        expect(screen.queryByText("propiedades sincronizadas")).toBeNull()
        expect(screen.getByText("aviso de importación")).toBeInTheDocument()
    })

    it("en pausa: «Inactiva», el botón «Activar» y el aviso de que se rechazan los cambios", () => {
        render(<KunasStatusCard integration={{ ...ok, statusProviderId: 10 }} importing={false} onSetActive={noop} onUpdateCredentials={noop} onDisconnect={noop} />)
        expect(screen.getByText("Inactiva")).toBeInTheDocument()
        expect(screen.getByRole("button", { name: /Activar/ })).toBeInTheDocument()
        expect(screen.getByText(/En pausa: mientras esté inactiva, los cambios que envía KunasPMS se rechazan/)).toBeInTheDocument()
    })
})

describe("KunasIntegrationPanel — estados de la tarjeta", () => {
    beforeEach(() => vi.clearAllMocks())

    it("sin conectar: «Sin conectar» y el formulario dentro de la tarjeta", async () => {
        mocks.getKunas.mockResolvedValue(null)
        render(<KunasIntegrationPanel />)
        await screen.findByRole("button", { name: /Conectar KunasPMS/ })
        expect(screen.getByText("Sin conectar")).toBeInTheDocument()
        expect(screen.getByText(/Conecta tu cuenta de KunasPMS para sincronizar/)).toBeInTheDocument()
        const card = document.querySelector("[data-kunas-card]")!
        expect(card).toContainElement(screen.getByRole("button", { name: /Conectar KunasPMS/ }))
    })

    it("si falla la carga: un error con «Reintentar», que vuelve a pedir la integración", async () => {
        mocks.getKunas.mockRejectedValueOnce(new Error("500")).mockResolvedValueOnce(null)
        render(<KunasIntegrationPanel />)
        expect(await screen.findByText("No se pudo cargar el estado de la integración.")).toBeInTheDocument()
        expect(screen.getByRole("alert")).toBeInTheDocument()
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Reintentar" })) })
        expect(await screen.findByText("Sin conectar")).toBeInTheDocument()
        expect(mocks.getKunas).toHaveBeenCalledTimes(2)
    })
})

describe("KunasStatusCard — las acciones siguen llamando a lo mismo", () => {
    const ok = { ...rejected, credentialsStatus: null } as Integration

    it("«Pausar» llama a onSetActive(false); en pausa, «Activar» llama a onSetActive(true)", async () => {
        const onSetActive = vi.fn(async () => {})
        const { rerender } = render(<KunasStatusCard integration={ok} importing={false} onSetActive={onSetActive} onUpdateCredentials={noop} onDisconnect={noop} />)
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Pausar/ })) })
        expect(onSetActive).toHaveBeenLastCalledWith(false)
        rerender(<KunasStatusCard integration={{ ...ok, statusProviderId: 10 }} importing={false} onSetActive={onSetActive} onUpdateCredentials={noop} onDisconnect={noop} />)
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Activar/ })) })
        expect(onSetActive).toHaveBeenLastCalledWith(true)
    })

    it("«Desconectar» pide confirmación y solo entonces llama a onDisconnect", async () => {
        const onDisconnect = vi.fn(async () => {})
        render(<KunasStatusCard integration={ok} importing={false} onSetActive={noop} onUpdateCredentials={noop} onDisconnect={onDisconnect} />)
        fireEvent.click(screen.getByRole("button", { name: /Desconectar/ }))
        expect(onDisconnect).not.toHaveBeenCalled()
        const dialog = screen.getByRole("dialog")
        const { within } = await import("@testing-library/react")
        await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: /Desconectar/ })) })
        expect(onDisconnect).toHaveBeenCalledTimes(1)
    })
})

describe("useKunasIntegration — una relectura silenciosa vieja no pisa lo que hizo el PM", () => {
    beforeEach(() => vi.clearAllMocks())

    it("si el PM desconecta mientras la relectura está en vuelo, la integración no reaparece", async () => {
        const ok = { ...rejected, credentialsStatus: null } as Integration
        mocks.getKunas.mockResolvedValueOnce(ok)
        const { result } = renderHook(() => useKunasIntegration())
        await waitFor(() => expect(result.current.integration?.token).toBe("int-1"))
        let resolveLate: (value: Integration) => void = () => {}
        mocks.getKunas.mockReturnValueOnce(new Promise<Integration>((resolve) => { resolveLate = resolve }))
        act(() => { result.current.refetchSilently() })
        const { integrationsService } = await import("../services/integrations-service")
        vi.mocked(integrationsService.disconnect).mockResolvedValueOnce(undefined as never)
        await act(async () => { await result.current.disconnect() })
        expect(result.current.integration).toBeNull()
        await act(async () => { resolveLate(ok) })
        expect(result.current.integration).toBeNull()
    })
})
