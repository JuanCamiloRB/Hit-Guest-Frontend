import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { ReservationDetailData } from "../services/reservations-service"
import { readCheckinLinkDelivery } from "../lib/checkin-link-delivery-status"
import { readReservationOrigin } from "../lib/reservation-origin"

const mocks = vi.hoisted(() => ({
    getById: vi.fn(),
    sendCheckinLink: vi.fn(),
    toast: { success: vi.fn(), error: vi.fn() },
    linkChannels: {
        current: { channels: ["email"], deliveryNotConfigured: false, resolved: false, unitCosts: { whatsapp: null, ota_inbox: null } } as Record<string, unknown>,
    },
}))

vi.mock("../services/reservations-service", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../services/reservations-service")>()),
    reservationsService: { getById: mocks.getById, sendCheckinLink: mocks.sendCheckinLink },
}))
vi.mock("sonner", () => ({ toast: mocks.toast }))
// Los hijos cargan sus propios datos; aquí se prueba solo cómo el panel usa la ficha.
vi.mock("./automations", () => ({ AutomationStatusList: () => null }))
vi.mock("./GuestDocumentsCard", () => ({ GuestDocumentsCard: () => null }))
vi.mock("./PropertyDocumentsCard", () => ({ PropertyDocumentsCard: () => null }))
vi.mock("./CheckinLinkDeliveryCard", () => ({ CheckinLinkDeliveryCard: () => null }))
vi.mock("./ReservationDialog", () => ({ ReservationDialog: () => null }))
vi.mock("./RegisterPriceDialog", () => ({ RegisterPriceDialog: () => null }))
vi.mock("../hooks/useCheckinLinkChannels", () => ({
    useCheckinLinkChannels: () => mocks.linkChannels.current,
}))

import { ApiError } from "@/types/api"
import { detailCacheFor, prefetchReservationDetail, resetReservationDetailCache } from "../lib/reservation-detail-cache"
import { OperationsPanel } from "./OperationsPanel"

function detail(guestName: string): ReservationDetailData {
    return {
        uuid: "r1",
        guestName,
        email: "ana@example.com",
        phone: "+573001112233",
        propertyName: "Pullman",
        unitName: "Suite 101",
        unitListings: [{ uuid: "l-101", name: "Suite 101" }],
        checkIn: new Date(2026, 10, 13),
        checkOut: new Date(2026, 10, 15),
        nights: 2,
        status: "CONFIRMED",
        statusLabel: "Confirmada",
        statusId: 27,
        source: "Airbnb",
        totalPrice: 350000,
        currency: "COP",
        totalGuests: 2,
        externalId: "MANUAL-001",
        origin: readReservationOrigin({}),
        capacityDeclarationRequired: false,
        priceUnconfirmed: false,
        priceDeclaredByGuest: false,
        guestPriceDeclaration: null,
        overwrittenEdits: [],
        propertyUuid: "p1",
        listingUuid: "l1",
        listingInactiveReason: null,
        checkinLinkDelivery: readCheckinLinkDelivery({}),
        contractSignature: null,
        statusReason: null,
        automationStatus: { link: "none", checkin: "pending", contract: "none", code: "none", tra: "none", sireIn: "none", sireOut: "none" },
    }
}

const skeleton = () => screen.queryByText("Cargando reserva…")

describe("OperationsPanel — la ficha desde la caché", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        resetReservationDetailCache()
        vi.spyOn(console, "error").mockImplementation(() => {})
    })

    it("sin precarga: esqueleto hasta que llega la ficha", async () => {
        mocks.getById.mockResolvedValue(detail("Ana García"))
        render(<OperationsPanel reservationId="r1" />)
        expect(skeleton()).toBeInTheDocument()
        expect(await screen.findByRole("heading", { level: 1, name: "Ana García" })).toBeInTheDocument()
        expect(skeleton()).toBeNull()
    })

    it("precargada: se pinta al instante, sin esqueleto, y se revalida detrás", async () => {
        mocks.getById.mockResolvedValueOnce(detail("Ana García"))
        prefetchReservationDetail("r1")
        await waitFor(() => expect(detailCacheFor("r1").read()).not.toBeNull())

        let release!: (value: ReservationDetailData) => void
        mocks.getById.mockReturnValueOnce(new Promise<ReservationDetailData>((res) => { release = res }))
        render(<OperationsPanel reservationId="r1" />)
        expect(skeleton()).toBeNull()
        expect(screen.getByRole("heading", { level: 1, name: "Ana García" })).toBeInTheDocument()

        await act(async () => release(detail("Ana García Ruiz")))
        expect(await screen.findByRole("heading", { level: 1, name: "Ana García Ruiz" })).toBeInTheDocument()
        expect(mocks.getById).toHaveBeenCalledTimes(2)
    })

    it("sin ficha y con fallo: «No pudimos cargar la reserva» con el mensaje", async () => {
        mocks.getById.mockRejectedValue(new Error("Servicio no disponible"))
        render(<OperationsPanel reservationId="r1" />)
        expect(await screen.findByText("No pudimos cargar la reserva")).toBeInTheDocument()
        expect(screen.getByText("Servicio no disponible")).toBeInTheDocument()
    })

    it("con ficha y una actualización fallida: se conserva y avisa; Reintentar vuelve a pedir", async () => {
        mocks.getById.mockResolvedValueOnce(detail("Ana García")).mockRejectedValueOnce(new Error("503"))
        render(<OperationsPanel reservationId="r1" />)
        await screen.findByRole("heading", { level: 1, name: "Ana García" })

        await act(async () => { window.dispatchEvent(new Event("reservationCreated")) })
        const notice = (await screen.findByText(/No pudimos actualizar la reserva/)).closest("[data-slot=feedback-banner]")
        // Aviso compartido: advertencia que aparece tras el fallo → status, sin interrumpir.
        expect(notice).toHaveAttribute("data-tone", "warning")
        expect(notice).toHaveAttribute("role", "status")
        expect(notice).toContainElement(screen.getByRole("button", { name: "Reintentar" }))
        expect(screen.getByRole("heading", { level: 1, name: "Ana García" })).toBeInTheDocument()

        mocks.getById.mockResolvedValueOnce(detail("Ana García"))
        fireEvent.click(screen.getByRole("button", { name: "Reintentar" }))
        await waitFor(() => expect(screen.queryByText(/No pudimos actualizar la reserva/)).toBeNull())
        expect(mocks.getById).toHaveBeenCalledTimes(3)
    })

    it("editar (reservationCreated) relee la ficha sin volver al esqueleto", async () => {
        mocks.getById.mockResolvedValueOnce(detail("Ana García")).mockResolvedValueOnce(detail("Ana Editada"))
        render(<OperationsPanel reservationId="r1" />)
        await screen.findByRole("heading", { level: 1, name: "Ana García" })

        await act(async () => { window.dispatchEvent(new Event("reservationCreated")) })
        expect(skeleton()).toBeNull()
        expect(await screen.findByRole("heading", { level: 1, name: "Ana Editada" })).toBeInTheDocument()
    })

    it("mientras relee, la ficha sigue a la vista y lo dice con «Actualizando reserva…»", async () => {
        // Sin colas `Once` (clearAllMocks no las vacía): la primera responde, la
        // segunda espera a `finish`; al final se restaura la respuesta por defecto.
        let finish: ((value: unknown) => void) | null = null
        let calls = 0
        const previous = mocks.getById.getMockImplementation()
        mocks.getById.mockImplementation(() => {
            calls += 1
            return calls === 1 ? Promise.resolve(detail("Ana García")) : new Promise((resolve) => { finish = resolve })
        })
        render(<OperationsPanel reservationId="r1" />)
        await screen.findByRole("heading", { level: 1, name: "Ana García" })
        const indicator = document.querySelector("[data-slot=refresh-indicator]")!
        expect(indicator).toBeEmptyDOMElement()

        await act(async () => { window.dispatchEvent(new Event("reservationCreated")) })
        await waitFor(() => expect(indicator).toHaveTextContent("Actualizando reserva…"))
        expect(screen.getByRole("heading", { level: 1, name: "Ana García" })).toBeInTheDocument()
        expect(skeleton()).toBeNull()

        await act(async () => { finish?.(detail("Ana Editada")) })
        expect(await screen.findByRole("heading", { level: 1, name: "Ana Editada" })).toBeInTheDocument()
        expect(indicator).toBeEmptyDOMElement()
        if (previous) mocks.getById.mockImplementation(previous)
        else mocks.getById.mockReset()
    })

    it("el canal se dice tal cual: Expedia es externa, sin canal es «Origen no informado» (nunca «directa»)", async () => {
        mocks.getById.mockResolvedValueOnce({ ...detail("Ana García"), source: "Expedia", sourceSlug: "expedia" })
        const first = render(<OperationsPanel reservationId="r1" />)
        expect(await screen.findByText(/Reserva externa · Expedia/)).toBeInTheDocument()
        first.unmount()
        resetReservationDetailCache()

        mocks.getById.mockResolvedValueOnce({ ...detail("Ana García"), source: null, sourceSlug: null })
        render(<OperationsPanel reservationId="r1" />)
        expect((await screen.findAllByText(/Origen no informado/)).length).toBeGreaterThan(0)
        expect(screen.queryByText(/Reserva directa/)).toBeNull()
    })

    it("«Directo» es reserva directa y «Desconocido» no se afirma como externa", async () => {
        mocks.getById.mockResolvedValueOnce({ ...detail("Ana García"), source: "Directo", sourceSlug: "direct" })
        const first = render(<OperationsPanel reservationId="r1" />)
        expect((await screen.findAllByText(/Reserva directa/)).length).toBeGreaterThan(0)
        first.unmount()
        resetReservationDetailCache()

        mocks.getById.mockResolvedValueOnce({ ...detail("Ana García"), source: "Desconocido", sourceSlug: "unknown" })
        render(<OperationsPanel reservationId="r1" />)
        expect((await screen.findAllByText(/Origen no informado/)).length).toBeGreaterThan(0)
        expect(screen.queryByText(/Reserva externa/)).toBeNull()
    })
})

describe("OperationsPanel — enviar el link sin correo del huésped", () => {
    // Aviso del backend (2026-11-27): `send-checkin-link` acepta una reserva sin
    // correo si WhatsApp o el chat de la OTA llegan al titular. El front no
    // decide: el botón no depende del correo y el 422 se muestra tal cual.
    const NO_EMAIL_MESSAGE = "La reserva no tiene correo del huésped, y ningún otro canal configurado puede hacerle llegar el link."

    beforeEach(() => {
        vi.clearAllMocks()
        resetReservationDetailCache()
        vi.spyOn(console, "error").mockImplementation(() => {})
        mocks.getById.mockResolvedValue({ ...detail("Ana García"), email: "" })
    })

    async function openDialogAndSend() {
        render(<OperationsPanel reservationId="r1" />)
        const trigger = await screen.findByRole("button", { name: /Enviar link de check-in/ })
        expect(trigger).toBeEnabled()
        fireEvent.click(trigger)
        expect(await screen.findByText(/Se envía por los canales configurados/)).toBeInTheDocument()
        expect(screen.getByLabelText("Correo del huésped (opcional)")).toHaveValue("")
        fireEvent.click(screen.getByRole("button", { name: "Enviar" }))
    }

    it("sin correo el botón sigue activo y el envío sale sin `email`: decide el backend", async () => {
        mocks.sendCheckinLink.mockResolvedValue("Link enviado por WhatsApp")
        await openDialogAndSend()
        await waitFor(() => expect(mocks.sendCheckinLink).toHaveBeenCalledTimes(1))
        expect(mocks.sendCheckinLink).toHaveBeenCalledWith("r1", { email: undefined, locale: undefined })
        expect(mocks.toast.success).toHaveBeenCalledWith("Link enviado por WhatsApp")
        expect(screen.getByRole("button", { name: /Escribir al huésped/ })).toBeDisabled()
    })

    it("el 422 `reservation.checkin_link.no_email` muestra el mensaje del backend tal cual", async () => {
        mocks.sendCheckinLink.mockRejectedValue(
            new ApiError(422, { message: NO_EMAIL_MESSAGE, errorType: "reservation.checkin_link.no_email" } as never),
        )
        await openDialogAndSend()
        await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledTimes(1))
        expect(mocks.toast.error.mock.calls[0][0]).toBe(NO_EMAIL_MESSAGE)
        expect(mocks.toast.success).not.toHaveBeenCalled()
        // El diálogo queda abierto para que el PM escriba un correo y reintente.
        expect(screen.getByLabelText("Correo del huésped (opcional)")).toBeInTheDocument()
    })
})

describe("OperationsPanel — propiedad importada sin envío del link (contrato 2026-11-28)", () => {
    const DEFAULT_CHANNELS = mocks.linkChannels.current

    beforeEach(() => {
        vi.clearAllMocks()
        resetReservationDetailCache()
        vi.spyOn(console, "error").mockImplementation(() => {})
        mocks.getById.mockResolvedValue(detail("Ana García"))
        mocks.linkChannels.current = DEFAULT_CHANNELS
    })

    it("con el envío sin configurar el diálogo lo dice, ofrece configurarlo y no deja enviar", async () => {
        mocks.linkChannels.current = { ...DEFAULT_CHANNELS, channels: [], deliveryNotConfigured: true, resolved: true }
        render(<OperationsPanel reservationId="r1" />)
        fireEvent.click(await screen.findByRole("button", { name: /Enviar link de check-in/ }))
        expect(await screen.findByText(/no sale por\s+ningún canal, ni por email/)).toBeInTheDocument()
        expect(screen.getByRole("link", { name: "Configurar envío" })).toHaveAttribute("href", "/dashboard/properties/p1?tab=automations")
        expect(screen.getByRole("button", { name: "Enviar" })).toBeDisabled()
    })

    it("el 422 LINK_DELIVERY_NOT_CONFIGURED muestra el mensaje del backend con el atajo", async () => {
        mocks.sendCheckinLink.mockRejectedValue(
            new ApiError(422, { message: "Crea y activa «Check-in Link Delivery» primero.", code: "LINK_DELIVERY_NOT_CONFIGURED" }),
        )
        render(<OperationsPanel reservationId="r1" />)
        fireEvent.click(await screen.findByRole("button", { name: /Enviar link de check-in/ }))
        fireEvent.click(await screen.findByRole("button", { name: "Enviar" }))
        await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledTimes(1))
        const [title, options] = mocks.toast.error.mock.calls[0]
        expect(title).toBe("No se pudo enviar el link de check-in")
        expect(options).toMatchObject({
            description: "Crea y activa «Check-in Link Delivery» primero.",
            action: { label: "Configurar envío" },
        })
    })
})

describe("OperationsPanel — reserva de varias habitaciones (nota backend 2026-12-07 §4)", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        resetReservationDetailCache()
    })

    it("el detalle nombra todas las habitaciones", async () => {
        mocks.getById.mockResolvedValue({
            ...detail("Ana García"),
            unitName: "Suite Junior · 304",
            unitListings: [{ uuid: "a", name: "Suite Junior · 304" }, { uuid: "b", name: "Suite Junior · 305" }],
        })
        render(<OperationsPanel reservationId="r1" />)
        expect(await screen.findByText("2 habitaciones")).toBeInTheDocument()
        // Los nombres, completos, en su propio renglón (la pista se trunca).
        const rooms = screen.getByText("Suite Junior · 304, Suite Junior · 305")
        expect(rooms.closest("[data-slot=definition-item]")).toHaveTextContent(/^Habitaciones/)
        expect(rooms).not.toHaveClass("truncate")
    })

    it("con una sola, el alojamiento como siempre", async () => {
        mocks.getById.mockResolvedValue(detail("Ana García"))
        render(<OperationsPanel reservationId="r1" />)
        expect(await screen.findByText("Suite 101")).toBeInTheDocument()
        expect(screen.queryByText("Habitaciones")).toBeNull()
    })
})

describe("OperationsPanel — motivo del estado (nota backend 2026-12-20)", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        resetReservationDetailCache()
        vi.spyOn(console, "error").mockImplementation(() => {})
    })

    it("muestra statusReason.message junto al estado", async () => {
        mocks.getById.mockResolvedValue({
            ...detail("Ana García"),
            status: "ABANDONED",
            statusReason: { code: "signature_pending", message: "El huésped principal no firmó el contrato antes de la salida." },
        })
        render(<OperationsPanel reservationId="r1" />)

        expect(await screen.findByText("El huésped principal no firmó el contrato antes de la salida.")).toBeInTheDocument()
    })

    it("sin motivo no agrega nada", async () => {
        mocks.getById.mockResolvedValue(detail("Ana García"))
        render(<OperationsPanel reservationId="r1" />)

        await screen.findAllByText("Ana García")
        expect(screen.queryByText(/no firmó el contrato/)).toBeNull()
    })
})
