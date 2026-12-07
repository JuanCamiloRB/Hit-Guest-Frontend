import { describe, it, expect, vi, beforeEach } from "vitest"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { EMPTY_IDENTITY_DOCUMENT } from "../lib/identity-document"
import { EMPTY_VERIFICATION_SIGNALS } from "../lib/guest-verification"
import { readVerificationAttempt, type VerificationAttempt } from "../lib/verification-attempts"
import type { ReservationGuest } from "../services/reservations-service"

const mocks = vi.hoisted(() => ({ getGuests: vi.fn(), getVerificationAttempts: vi.fn() }))

vi.mock("../services/reservations-service", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../services/reservations-service")>()),
    reservationsService: { getGuests: mocks.getGuests, getVerificationAttempts: mocks.getVerificationAttempts },
}))
vi.mock("@/lib/store/auth-store", () => ({ useAuthStore: () => ({ user: { isAccountOwner: true } }) }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() } }))
/** Se prueba qué fotos se piden y cómo, no la descarga (jsdom no tiene object URLs). */
vi.mock("./AuthenticatedImage", () => ({
    AuthenticatedImage: ({ src, alt, requireApiOrigin }: { src: string; alt: string; requireApiOrigin?: boolean }) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} data-require-api-origin={requireApiOrigin ? "true" : "false"} />
    ),
}))

import { GuestDocumentsCard } from "./GuestDocumentsCard"
import { VerificationAttemptDetail } from "./VerificationAttemptDetail"
import { VerificationAttemptsSheet } from "./VerificationAttemptsSheet"

const EVIDENCE = "https://guest.hit.tools/api/v1/reservations/res-1/guests/guest-1/verification/attempts"

function attempt(over: Record<string, unknown> = {}): VerificationAttempt {
    return readVerificationAttempt({
        id: 41,
        createdAt: "2026-11-26T23:56:01Z",
        provider: "AWS Textract",
        method: "document_upload",
        outcome: "rejected",
        countsAsAttempt: true,
        errorType: "DOCUMENT_NUMBER_UNREADABLE",
        failureReason: "document_image_quality",
        guestMessages: [{ code: "document_number_unreadable", message: "No pudimos leer el número que aparece junto a «NÚMERO»." }],
        explanations: [{ code: "document_number_unreadable", meaning: "HIT no encontró un número en el documento.", action: "Contacta a soporte de HIT." }],
        detail: {
            documentType: "cc", numberLabel: "NUMERO", faceSimilarity: null, faceThreshold: null, duplicateOf: null,
            documentNumber: { read: "CÉDULA DE CIUDADANÍA", registered: "1143877919" },
        },
        evidence: {
            status: "retained", retainedUntil: "2026-12-26T23:56:01Z", purgedAt: null,
            images: { front: `${EVIDENCE}/41/evidence/front`, back: `${EVIDENCE}/41/evidence/back`, selfie: null },
        },
        ...over,
    })!
}

function guest(over: Partial<ReservationGuest> = {}): ReservationGuest {
    return {
        uuid: "guest-1",
        name: "Ana",
        lastname: "Ruiz",
        isMain: true,
        isCheckinCompleted: false,
        verificationStatus: "rejected",
        identityDocument: EMPTY_IDENTITY_DOCUMENT,
        identityWaiver: null,
        verificationSignals: { ...EMPTY_VERIFICATION_SIGNALS, reported: true, status: "ocr_rejected", currentStep: "rejected", canRetry: true, attemptsRemaining: 2 },
        latestRejection: attempt(),
        ...over,
    }
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, "error").mockImplementation(() => {})
})

describe("LatestRejectionCard en la ficha", () => {
    it("el PM ve por qué se rechazó, qué hacer y lo que leyó HIT; nunca un código", async () => {
        mocks.getGuests.mockResolvedValue([guest()])
        render(<GuestDocumentsCard reservationUuid="res-1" />)

        expect(await screen.findByText(/Último intento rechazado/)).toBeInTheDocument()
        expect(screen.getByText("HIT no encontró un número en el documento.")).toBeInTheDocument()
        expect(screen.getByText("Contacta a soporte de HIT.")).toBeInTheDocument()
        expect(screen.getByText(/junto a «NUMERO»/)).toBeInTheDocument()
        expect(screen.getByText("«CÉDULA DE CIUDADANÍA»")).toBeInTheDocument()
        expect(screen.getByText("Es un error de lectura de HIT, no del huésped.")).toBeInTheDocument()
        for (const code of [/DOCUMENT_NUMBER_UNREADABLE/, /document_image_quality/, /document_number_unreadable/]) {
            expect(screen.queryByText(code)).toBeNull()
        }
    })

    it("intentos: solo «restantes» si el backend lo dijo; nunca «de N» (el máximo no viene acá)", async () => {
        mocks.getGuests.mockResolvedValue([guest()])
        render(<GuestDocumentsCard reservationUuid="res-1" />)
        expect(await screen.findByText("Le quedan 2 intentos.")).toBeInTheDocument()
        expect(screen.queryByText(/de 3/)).toBeNull()
        // La lista de intentos no se pide hasta que el PM la abre.
        expect(mocks.getVerificationAttempts).not.toHaveBeenCalled()
    })

    it("sin `attemptsRemaining` no dice nada de intentos", async () => {
        mocks.getGuests.mockResolvedValue([guest({ verificationSignals: { ...EMPTY_VERIFICATION_SIGNALS, reported: true, status: "rejected", currentStep: "rejected" } })])
        render(<GuestDocumentsCard reservationUuid="res-1" />)
        await screen.findByText(/Último intento rechazado/)
        expect(screen.queryByText(/intento\.|intentos\./)).toBeNull()
    })

    it("con un `latestRejection` viejo y el huésped ya no rechazado, no hay tarjeta (falla cerrada)", async () => {
        mocks.getGuests.mockResolvedValue([guest({
            verificationStatus: "approved",
            verificationSignals: { ...EMPTY_VERIFICATION_SIGNALS, reported: true, status: "approved", currentStep: "form" },
        })])
        render(<GuestDocumentsCard reservationUuid="res-1" />)
        await screen.findByText("Ana Ruiz")
        expect(screen.queryByText(/Último intento rechazado/)).toBeNull()
    })

    describe("foto borrosa que no contó (nota de backend 2026-12-08)", () => {
        const blurry = () => attempt({
            countsAsAttempt: false,
            errorType: "DOCUMENT_IMAGE_BLURRY",
            failureReason: "document_image_quality",
            explanations: [{ code: "document_image_blurry", meaning: "La foto se veía borrosa.", action: "Pídele que la tome de nuevo con buena luz." }],
            detail: {},
        })

        it("pastilla «Foto borrosa · puede reintentar» y tarjeta informativa que dice que no contó", async () => {
            mocks.getGuests.mockResolvedValue([guest({ verificationStatus: "ocr_rejected", latestRejection: blurry(), verificationSignals: { ...EMPTY_VERIFICATION_SIGNALS, reported: true, status: "ocr_rejected", currentStep: "rejected", canRetry: true, attemptsRemaining: 3 } })])
            render(<GuestDocumentsCard reservationUuid="res-1" />)
            expect(await screen.findByText("Foto borrosa · puede reintentar")).toBeInTheDocument()
            expect(screen.queryByText("Verificación con incidencia")).toBeNull()
            const card = screen.getByText(/Foto borrosa · no contó como intento/).closest("[data-slot=feedback-banner]")
            expect(card).toHaveAttribute("data-tone", "info")
            expect(screen.queryByText(/Último intento rechazado/)).toBeNull()
            expect(screen.getByText("La foto se veía borrosa.")).toBeInTheDocument()
            expect(screen.getByText("Le quedan 3 intentos.")).toBeInTheDocument()
        })

        it("si el intento SÍ contó (o el backend no lo dice), sigue siendo una incidencia", async () => {
            for (const countsAsAttempt of [true, null]) {
                mocks.getGuests.mockResolvedValue([guest({ verificationStatus: "ocr_rejected", latestRejection: attempt({ ...blurry(), countsAsAttempt, errorType: "DOCUMENT_IMAGE_BLURRY" }) })])
                const { unmount } = render(<GuestDocumentsCard reservationUuid="res-1" />)
                expect(await screen.findByText("Verificación con incidencia")).toBeInTheDocument()
                expect(screen.getByText(/Último intento rechazado/)).toBeInTheDocument()
                unmount()
            }
        })

        it("con un rechazo borroso viejo y el huésped ya no rechazado, la etiqueta no se suaviza (falla cerrada)", async () => {
            mocks.getGuests.mockResolvedValue([guest({ verificationStatus: "ocr_rejected", latestRejection: blurry(), verificationSignals: { ...EMPTY_VERIFICATION_SIGNALS, reported: true, status: "ocr_rejected", currentStep: "verification" } })])
            render(<GuestDocumentsCard reservationUuid="res-1" />)
            expect(await screen.findByText("Verificación con incidencia")).toBeInTheDocument()
            expect(screen.queryByText("Foto borrosa · puede reintentar")).toBeNull()
        })
    })

    it("sin `latestRejection` no hay tarjeta", async () => {
        mocks.getGuests.mockResolvedValue([guest({ latestRejection: null })])
        render(<GuestDocumentsCard reservationUuid="res-1" />)
        await screen.findByText("Ana Ruiz")
        expect(screen.queryByText(/Último intento rechazado/)).toBeNull()
    })
})

describe("VerificationAttemptDetail", () => {
    it("fotos retenidas: miniaturas solo del origen de la API, con alt sin el número", () => {
        render(<VerificationAttemptDetail attempt={attempt()} />)
        const images = screen.getAllByRole("img")
        expect(images).toHaveLength(2)
        for (const img of images) {
            expect(img).toHaveAttribute("data-require-api-origin", "true")
            expect(img.getAttribute("alt")).toMatch(/^Intento del .+ — (Frente|Reverso)$/)
            expect(img.getAttribute("alt")).not.toMatch(/1143877919/)
        }
        expect(screen.getByText(/Fotos disponibles hasta el/)).toBeInTheDocument()
    })

    it("la vista ampliada también exige el origen de la API", () => {
        render(<VerificationAttemptDetail attempt={attempt()} />)
        fireEvent.click(screen.getByRole("button", { name: /Intento del .+ — Frente/ }))
        const dialog = screen.getByRole("dialog")
        expect(within(dialog).getByRole("img")).toHaveAttribute("data-require-api-origin", "true")
    })

    it("purgada, no disponible y sin evidencia", () => {
        const { rerender } = render(<VerificationAttemptDetail attempt={attempt({ evidence: { status: "purged", purgedAt: "2026-12-26T23:56:01Z" } })} />)
        expect(screen.getByText(/Las fotos de este intento se eliminaron el/)).toBeInTheDocument()
        expect(screen.queryByRole("img")).toBeNull()

        rerender(<VerificationAttemptDetail attempt={attempt({ evidence: { status: "unavailable" } })} />)
        expect(screen.getByText("No se pudieron guardar las fotos de este intento.")).toBeInTheDocument()

        rerender(<VerificationAttemptDetail attempt={attempt({ evidence: { status: "none" } })} />)
        expect(screen.queryByText(/fotos/i)).toBeNull()
    })

    it("número que no coincide: leído frente a registrado", () => {
        render(<VerificationAttemptDetail attempt={attempt({
            errorType: "DOCUMENT_NUMBER_MISMATCH",
            detail: { documentType: "cc", documentNumber: { read: "1143877910", registered: "1143877919" } },
        })} />)
        expect(screen.getByText("1143877910")).toBeInTheDocument()
        expect(screen.getByText("1143877919")).toBeInTheDocument()
        expect(screen.queryByText(/error de lectura de HIT/)).toBeNull()
    })

    it("rostro en escala 0–100 con coma decimal; 0 también se muestra", () => {
        const { rerender } = render(<VerificationAttemptDetail attempt={attempt({
            errorType: "FACE_MISMATCH", detail: { documentType: "cc", faceSimilarity: 42.37, faceThreshold: 60 },
        })} />)
        expect(screen.getByText("Similitud 42,37 de 60 requerida")).toBeInTheDocument()

        rerender(<VerificationAttemptDetail attempt={attempt({
            errorType: "FACE_MISMATCH", detail: { documentType: "cc", faceSimilarity: 0, faceThreshold: 60 },
        })} />)
        expect(screen.getByText("Similitud 0 de 60 requerida")).toBeInTheDocument()
    })

    it("duplicado por número", () => {
        render(<VerificationAttemptDetail attempt={attempt({ errorType: "DUPLICATE_DOCUMENT", detail: { documentType: "cc", duplicateOf: "number" } })} />)
        expect(screen.getByText(/ya está registrado en otro huésped \(el mismo número\)/)).toBeInTheDocument()
    })

    it("el mensaje que recibió el huésped va plegado", () => {
        render(<VerificationAttemptDetail attempt={attempt()} />)
        expect(screen.queryByText(/No pudimos leer el número que aparece/)).toBeNull()
        fireEvent.click(screen.getByRole("button", { name: "Mensaje que recibió el huésped" }))
        expect(screen.getByText(/No pudimos leer el número que aparece/)).toBeInTheDocument()
    })
})

describe("VerificationAttemptsSheet", () => {
    const META = { attemptsUsed: 2, attemptsRemaining: 1, maxAttempts: 3, retentionDays: 30 }
    const passed = () => attempt({
        id: 40, outcome: "passed", errorType: null, explanations: [], guestMessages: [],
        evidence: { status: "retained", images: { front: `${EVIDENCE}/40/evidence/front` } },
    })

    function renderSheet(open = true) {
        return render(
            <VerificationAttemptsSheet open={open} onOpenChange={() => {}} reservationUuid="res-1" guestUuid="guest-1" guestName="Ana Ruiz" />,
        )
    }

    it("cerrado no pide nada", () => {
        renderSheet(false)
        expect(mocks.getVerificationAttempts).not.toHaveBeenCalled()
    })

    it("al abrir pide la lista; solo el más reciente abierto, y las fotos de los cerrados no se piden", async () => {
        mocks.getVerificationAttempts.mockResolvedValue({ attempts: [attempt(), passed()], meta: META })
        renderSheet()

        expect(screen.getByRole("status")).toBeInTheDocument()
        await screen.findByText("Rechazado")
        expect(mocks.getVerificationAttempts).toHaveBeenCalledWith("res-1", "guest-1", expect.any(AbortSignal))
        expect(screen.getByText("Aprobado")).toBeInTheDocument()

        const srcs = screen.getAllByRole("img").map((img) => img.getAttribute("src"))
        expect(srcs.every((src) => src?.includes("/41/"))).toBe(true)

        fireEvent.click(screen.getByRole("button", { name: /Aprobado/ }))
        expect(screen.getAllByRole("img").some((img) => img.getAttribute("src")?.includes("/40/"))).toBe(true)
    })

    it("el pie sale solo de `meta`", async () => {
        mocks.getVerificationAttempts.mockResolvedValue({ attempts: [attempt()], meta: META })
        renderSheet()
        expect(await screen.findByText("2 de 3 intentos usados · Las fotos se guardan 30 días")).toBeInTheDocument()
    })

    it("sin `meta` no inventa el conteo", async () => {
        mocks.getVerificationAttempts.mockResolvedValue({
            attempts: [attempt()], meta: { attemptsUsed: null, attemptsRemaining: null, maxAttempts: null, retentionDays: null },
        })
        renderSheet()
        await screen.findByText("Rechazado")
        expect(screen.queryByText(/intentos usados|se guardan/)).toBeNull()
    })

    it("un resultado desconocido se dice «Sin estado», nunca aprobado", async () => {
        mocks.getVerificationAttempts.mockResolvedValue({ attempts: [attempt({ outcome: "algo_nuevo" })], meta: META })
        renderSheet()
        expect(await screen.findByText("Sin estado")).toBeInTheDocument()
        expect(screen.queryByText("Aprobado")).toBeNull()
    })

    it("vacío: lo dice con su estado vacío", async () => {
        mocks.getVerificationAttempts.mockResolvedValue({ attempts: [], meta: META })
        renderSheet()
        expect(await screen.findByText("Todavía no hay intentos")).toBeInTheDocument()
    })

    it("error: el mensaje del backend y «Reintentar» vuelve a pedir", async () => {
        mocks.getVerificationAttempts
            .mockRejectedValueOnce(Object.assign(new Error("El huésped no pertenece a esta reserva."), { status: 404 }))
            .mockResolvedValueOnce({ attempts: [attempt()], meta: META })
        renderSheet()

        expect(await screen.findByText("El huésped no pertenece a esta reserva.")).toBeInTheDocument()
        fireEvent.click(screen.getByRole("button", { name: "Reintentar" }))
        expect(await screen.findByText("Rechazado")).toBeInTheDocument()
        expect(mocks.getVerificationAttempts).toHaveBeenCalledTimes(2)
    })

    it("«Actualizar» vuelve a pedir la lista", async () => {
        mocks.getVerificationAttempts.mockResolvedValue({ attempts: [attempt()], meta: META })
        renderSheet()
        await screen.findByText("Rechazado")
        fireEvent.click(screen.getByRole("button", { name: "Actualizar los intentos" }))
        await waitFor(() => expect(mocks.getVerificationAttempts).toHaveBeenCalledTimes(2))
    })

    it("cerrar cancela la petición en vuelo", async () => {
        let signal: AbortSignal | undefined
        mocks.getVerificationAttempts.mockImplementation((_r: string, _g: string, s: AbortSignal) => {
            signal = s
            return new Promise(() => {})
        })
        const { rerender } = renderSheet()
        await waitFor(() => expect(signal).toBeDefined())
        expect(signal!.aborted).toBe(false)
        await act(async () => {
            rerender(<VerificationAttemptsSheet open={false} onOpenChange={() => {}} reservationUuid="res-1" guestUuid="guest-1" guestName="Ana Ruiz" />)
        })
        expect(signal!.aborted).toBe(true)
    })
})
