import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { Property } from "@/types"

const mocks = vi.hoisted(() => ({
    patch: vi.fn(),
    getPending: vi.fn(),
    user: { current: null as { isAccountOwner?: boolean } | null },
}))
vi.mock("../services/properties-service", () => ({
    propertiesService: { patch: mocks.patch, getPendingCheckinLinks: mocks.getPending, sendPendingCheckinLinks: vi.fn() },
}))
vi.mock("@/lib/store/auth-store", () => ({
    useAuthStore: (select: (state: { user: unknown }) => unknown) => select({ user: mocks.user.current }),
}))
vi.mock("../hooks/usePropertyTypeLabel", () => ({ usePropertyTypeLabel: () => null }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/features/reservations/services/reservations-service", () => ({
    reservationsService: { countAffectedReservations: async () => 3 },
}))

import { PropertyCard } from "./PropertyCard"

function property(status: "ACTIVE" | "INACTIVE"): Property {
    return { uuid: "p-1", id: "p-1", name: "Casa del Mar", status } as unknown as Property
}

describe("PropertyCard — desactivar pide confirmación (pedido 2026-10-27)", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.patch.mockResolvedValue({})
    })

    it("apagar el switch abre la confirmación y NO guarda nada todavía", async () => {
        render(<PropertyCard property={property("ACTIVE")} />)
        await userEvent.setup().click(screen.getByRole("switch"))

        expect(screen.getByRole("alertdialog")).toHaveTextContent("Se detienen las automatizaciones de sus reservas")
        expect(mocks.patch).not.toHaveBeenCalled()
        // Con el diálogo abierto el fondo queda oculto a la accesibilidad.
        expect(screen.getByRole("switch", { hidden: true })).toBeChecked()
    })

    it("cancelar la deja activa, sin cambios", async () => {
        const onStatusChange = vi.fn()
        render(<PropertyCard property={property("ACTIVE")} onStatusChange={onStatusChange} />)
        const user = userEvent.setup()
        await user.click(screen.getByRole("switch"))
        await user.click(screen.getByRole("button", { name: "Cancelar" }))

        expect(mocks.patch).not.toHaveBeenCalled()
        expect(onStatusChange).not.toHaveBeenCalled()
        expect(screen.getByRole("switch")).toBeChecked()
    })

    it("confirmar desactiva (statusRecordId 7)", async () => {
        const onStatusChange = vi.fn()
        render(<PropertyCard property={property("ACTIVE")} onStatusChange={onStatusChange} />)
        const user = userEvent.setup()
        await user.click(screen.getByRole("switch"))
        await user.click(screen.getByRole("button", { name: "Desactivar y detener automatizaciones" }))

        await vi.waitFor(() => expect(mocks.patch).toHaveBeenCalledWith("p-1", { statusRecordId: 7 }))
        expect(onStatusChange).toHaveBeenCalledWith("p-1", "INACTIVE")
    })

    it("activar no pregunta", async () => {
        render(<PropertyCard property={property("INACTIVE")} />)
        await userEvent.setup().click(screen.getByRole("switch"))

        expect(screen.queryByRole("alertdialog")).toBeNull()
        await vi.waitFor(() => expect(mocks.patch).toHaveBeenCalledWith("p-1", { statusRecordId: 6 }))
    })
})

describe("PropertyCard — menú de gestión", () => {
    it("«Automatizaciones» abre la pestaña que existe (antes ?tab=automation la dejaba vacía)", async () => {
        window.HTMLElement.prototype.hasPointerCapture = () => false
        render(<PropertyCard property={property("ACTIVE")} />)
        const user = userEvent.setup()
        // El disparador del menú es el único botón sin nombre propio de acción de estado.
        const triggers = screen.getAllByRole("button").filter((b) => b.getAttribute("aria-haspopup") === "menu")
        await user.click(triggers[0])
        expect(await screen.findByRole("menuitem", { name: "Automatizaciones" }))
            .toHaveAttribute("href", "/dashboard/properties/p-1?tab=automations")
    })
})

describe("PropertyCard — importada sin envío del link (contrato 2026-11-28)", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.user.current = null
        mocks.patch.mockResolvedValue({})
        mocks.getPending.mockResolvedValue({ data: { pending: 4, reachable: 4, unreachable: 0, linkDeliveryConfigured: true } })
    })

    it("inactiva con `linkDeliveryConfigured: false`: llamado a configurar y después activar, con atajo", () => {
        render(<PropertyCard property={{ ...property("INACTIVE"), linkDeliveryConfigured: false }} />)
        expect(screen.getByText(/Crea y configura las automatizaciones y el envío del link de check-in; después activa la propiedad/)).toBeInTheDocument()
        expect(screen.getByRole("link", { name: "Configurar" })).toHaveAttribute("href", "/dashboard/properties/p-1?tab=automations")
    })

    it("sin el dato (o `true`) no hay aviso", () => {
        render(<PropertyCard property={property("INACTIVE")} />)
        expect(screen.queryByRole("link", { name: "Configurar" })).toBeNull()
    })

    it("la tarjeta ya no abre el diálogo: lo hace la lista (la tarjeta se remonta al cambiar de estado)", async () => {
        mocks.user.current = { isAccountOwner: true }
        const onStatusChange = vi.fn()
        render(<PropertyCard property={property("INACTIVE")} onStatusChange={onStatusChange} />)
        await userEvent.setup().click(screen.getByRole("switch"))
        await vi.waitFor(() => expect(onStatusChange).toHaveBeenCalledWith("p-1", "ACTIVE"))
        expect(screen.queryByRole("dialog")).toBeNull()
        expect(mocks.getPending).not.toHaveBeenCalled()
    })
})
