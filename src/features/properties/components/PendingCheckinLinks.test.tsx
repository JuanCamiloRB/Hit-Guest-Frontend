import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "@/types/api"

const mocks = vi.hoisted(() => ({
    getPending: vi.fn(),
    sendPending: vi.fn(),
    toastSuccess: vi.fn(),
    notifyError: vi.fn(),
    user: { current: { isAccountOwner: true } as { isAccountOwner?: boolean } | null },
}))

vi.mock("../services/properties-service", () => ({
    propertiesService: { getPendingCheckinLinks: mocks.getPending, sendPendingCheckinLinks: mocks.sendPending },
}))
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess, error: vi.fn() } }))
vi.mock("@/lib/notify-error", () => ({ notifyError: mocks.notifyError }))
vi.mock("@/lib/store/auth-store", () => ({
    useAuthStore: (select: (state: { user: unknown }) => unknown) => select({ user: mocks.user.current }),
}))

import { PendingCheckinLinksCard, PendingCheckinLinksDialog } from "./PendingCheckinLinks"

const COSTS = { whatsapp: null, ota_inbox: null }
const PRICED = { whatsapp: { billable: true, unit_cost: 0.1 }, ota_inbox: { billable: true, unit_cost: 0.0625 } }
const summary = (over: Record<string, unknown> = {}) => ({
    data: { pending: 12, reachable: 9, unreachable: 3, linkDeliveryConfigured: true, ...over },
})

describe("PendingCheckinLinksCard (contrato 2026-11-28 §3)", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.user.current = { isAccountOwner: true }
        mocks.getPending.mockResolvedValue(summary())
    })

    it("al staff no se le muestra ni se consulta", () => {
        mocks.user.current = { isAccountOwner: false }
        const { container } = render(<PendingCheckinLinksCard propertyUuid="p-1" costs={COSTS} />)
        expect(container).toBeEmptyDOMElement()
        expect(mocks.getPending).not.toHaveBeenCalled()
    })

    it("dice pendientes, alcanzables y sin canal; el botón nombra cuántas recibirán el link", async () => {
        render(<PendingCheckinLinksCard propertyUuid="p-1" costs={COSTS} />)
        expect(await screen.findByText(/12 reservas esperan su link de check-in\. Se le puede enviar a 9 reservas\./)).toBeInTheDocument()
        expect(screen.getByText(/3 reservas no tienen email ni otro canal\./)).toBeInTheDocument()
        expect(screen.getByText(/En los alojamientos donde estén activos, WhatsApp: puede generar costo; mensaje en la OTA: puede generar costo\./)).toBeInTheDocument()
        expect(screen.getByRole("button", { name: "Enviar link de check-in a 9 reservas" })).toBeInTheDocument()
        expect(mocks.getPending).toHaveBeenCalledWith("p-1", expect.any(AbortSignal))
    })

    it("sin la confirmación del resumen (envío no configurado) no hay botón y se ofrece configurarlo", async () => {
        mocks.getPending.mockResolvedValue(summary({ linkDeliveryConfigured: false }))
        const onClick = vi.fn()
        render(<PendingCheckinLinksCard propertyUuid="p-1" costs={COSTS} configureDelivery={{ onClick }} />)
        expect(await screen.findByText(/Configura y activa el envío del link/)).toBeInTheDocument()
        expect(screen.queryByRole("button", { name: /Enviar link/ })).toBeNull()
        await userEvent.setup().click(screen.getByRole("button", { name: "Configurar envío" }))
        expect(onClick).toHaveBeenCalled()
    })

    it("con reachable 0 no hay botón", async () => {
        mocks.getPending.mockResolvedValue(summary({ reachable: 0, unreachable: 12 }))
        render(<PendingCheckinLinksCard propertyUuid="p-1" costs={COSTS} />)
        expect(await screen.findByText(/12 reservas no tienen email ni otro canal/)).toBeInTheDocument()
        expect(screen.queryByRole("button", { name: /Enviar link/ })).toBeNull()
    })

    it("un resumen ilegible no ofrece el envío", async () => {
        mocks.getPending.mockResolvedValue({ data: { pending: "12" } })
        render(<PendingCheckinLinksCard propertyUuid="p-1" costs={COSTS} />)
        expect(await screen.findByText(/No pudimos leer el resumen/)).toBeInTheDocument()
        expect(screen.queryByRole("button", { name: /Enviar link/ })).toBeNull()
    })

    it("las tarifas conservan «USD» y «OTA» (no se pasa todo a minúsculas)", async () => {
        render(<PendingCheckinLinksCard propertyUuid="p-1" costs={PRICED} />)
        expect(await screen.findByText(/WhatsApp: 0,10 USD por mensaje; mensaje en la OTA: 0,0625 USD por mensaje\./)).toBeInTheDocument()
    })

    it("sin pendientes lo dice", async () => {
        mocks.getPending.mockResolvedValue(summary({ pending: 0, reachable: 0, unreachable: 0 }))
        render(<PendingCheckinLinksCard propertyUuid="p-1" costs={COSTS} />)
        expect(await screen.findByText("No hay reservas esperando su link de check-in.")).toBeInTheDocument()
    })

    it("confirmar envía, muestra el mensaje del backend tal cual y relee el resumen", async () => {
        mocks.sendPending.mockResolvedValue({ message: "Check-in link queued for 9 reservation(s).", data: { dispatched: 9, unreachable: 3 } })
        const user = userEvent.setup()
        render(<PendingCheckinLinksCard propertyUuid="p-1" costs={COSTS} />)
        await user.click(await screen.findByRole("button", { name: "Enviar link de check-in a 9 reservas" }))
        // Confirmación antes de un envío cobrado: todavía no se llamó.
        const confirm = screen.getByRole("alertdialog")
        expect(confirm).toHaveTextContent("¿Enviar el link a 9 reservas?")
        expect(mocks.sendPending).not.toHaveBeenCalled()
        await user.click(within(confirm).getByRole("button", { name: "Enviar" }))

        await waitFor(() => expect(mocks.sendPending).toHaveBeenCalledWith("p-1"))
        expect(mocks.toastSuccess).toHaveBeenCalledWith("Check-in link queued for 9 reservation(s).")
        await waitFor(() => expect(mocks.getPending).toHaveBeenCalledTimes(2))
    })

    it("tras un envío aceptado, si el resumen aún no cambia (cola), no se ofrece repetirlo", async () => {
        mocks.sendPending.mockResolvedValue({ message: "Check-in link queued for 9 reservation(s).", data: { dispatched: 9 } })
        const user = userEvent.setup()
        render(<PendingCheckinLinksCard propertyUuid="p-1" costs={COSTS} />)
        await user.click(await screen.findByRole("button", { name: /Enviar link/ }))
        await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Enviar" }))

        expect(await screen.findByText(/El envío quedó en cola/)).toBeInTheDocument()
        expect(screen.queryByRole("button", { name: /Enviar link/ })).toBeNull()

        // Cuando la cola se refleja, las cifras cambian y vuelve el estado normal.
        mocks.getPending.mockResolvedValue(summary({ pending: 0, reachable: 0, unreachable: 0 }))
        await user.click(screen.getByRole("button", { name: "Actualizar" }))
        expect(await screen.findByText("No hay reservas esperando su link de check-in.")).toBeInTheDocument()
    })

    it("sin `linkDeliveryConfigured` en el resumen no se afirma que falte configurarlo", async () => {
        mocks.getPending.mockResolvedValue({ data: { pending: 12, reachable: 9, unreachable: 3 } })
        render(<PendingCheckinLinksCard propertyUuid="p-1" costs={COSTS} configureDelivery={{ onClick: vi.fn() }} />)
        expect(await screen.findByText(/No pudimos confirmar que el envío del link esté configurado/)).toBeInTheDocument()
        expect(screen.queryByText(/Configura y activa el envío/)).toBeNull()
        expect(screen.queryByRole("button", { name: /Enviar link/ })).toBeNull()
    })

    it("propiedad inactiva (422 PROPERTY_INACTIVE en el GET): mensaje del backend, no un error de carga", async () => {
        mocks.getPending.mockRejectedValue(new ApiError(422, { message: "Activa la propiedad primero.", code: "PROPERTY_INACTIVE" }))
        render(<PendingCheckinLinksCard propertyUuid="p-1" costs={COSTS} />)
        expect(await screen.findByText("Activa la propiedad primero.")).toBeInTheDocument()
        expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull()
    })

    it("un 403 al enviar explica que es solo para el dueño", async () => {
        mocks.sendPending.mockRejectedValue(new ApiError(403, { message: "This action is unauthorized." }))
        const user = userEvent.setup()
        render(<PendingCheckinLinksCard propertyUuid="p-1" costs={COSTS} />)
        await user.click(await screen.findByRole("button", { name: /Enviar link/ }))
        await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Enviar" }))
        expect(await screen.findByText(/Solo el dueño de la cuenta puede enviar los links en bloque/)).toBeInTheDocument()
        expect(mocks.notifyError).not.toHaveBeenCalled()
    })

    it("422 LINK_DELIVERY_NOT_CONFIGURED al enviar: mensaje del backend con el atajo", async () => {
        mocks.sendPending.mockRejectedValue(new ApiError(422, { message: "Crea y activa «Check-in Link Delivery».", code: "LINK_DELIVERY_NOT_CONFIGURED" }))
        const user = userEvent.setup()
        render(<PendingCheckinLinksCard propertyUuid="p-1" costs={COSTS} configureDelivery={{ onClick: vi.fn() }} />)
        await user.click(await screen.findByRole("button", { name: /Enviar link/ }))
        await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Enviar" }))
        expect(await screen.findByText("Crea y activa «Check-in Link Delivery».")).toBeInTheDocument()
        expect(screen.getByRole("button", { name: "Configurar envío" })).toBeInTheDocument()
    })

    it("otro error al cargar: aviso bloqueante con Reintentar", async () => {
        mocks.getPending.mockRejectedValueOnce(new ApiError(500, { message: "boom" }))
        const user = userEvent.setup()
        render(<PendingCheckinLinksCard propertyUuid="p-1" costs={COSTS} />)
        await user.click(await screen.findByRole("button", { name: "Reintentar" }))
        expect(await screen.findByRole("button", { name: /Enviar link/ })).toBeInTheDocument()
    })
})

describe("PendingCheckinLinksDialog — justo después de activar", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.user.current = { isAccountOwner: true }
        mocks.getPending.mockResolvedValue(summary())
        mocks.sendPending.mockResolvedValue({ message: "Check-in link queued for 9 reservation(s).", data: { dispatched: 9 } })
    })

    it("el diálogo es la confirmación: enviar va directo", async () => {
        render(<PendingCheckinLinksDialog property={{ uuid: "p-1", name: "Casa del Mar" }} costs={COSTS} onClose={vi.fn()} />)
        const dialog = await screen.findByRole("dialog")
        expect(dialog).toHaveTextContent("Casa del Mar ya está activa.")
        await userEvent.setup().click(await within(dialog).findByRole("button", { name: "Enviar link de check-in a 9 reservas" }))
        await waitFor(() => expect(mocks.sendPending).toHaveBeenCalledWith("p-1"))
    })

    it("cerrado no consulta; al staff no se le abre", () => {
        const { rerender } = render(<PendingCheckinLinksDialog property={null} costs={COSTS} onClose={vi.fn()} />)
        mocks.user.current = { isAccountOwner: false }
        rerender(<PendingCheckinLinksDialog property={{ uuid: "p-1", name: "Casa" }} costs={COSTS} onClose={vi.fn()} />)
        expect(screen.queryByRole("dialog")).toBeNull()
        expect(mocks.getPending).not.toHaveBeenCalled()
    })
})
