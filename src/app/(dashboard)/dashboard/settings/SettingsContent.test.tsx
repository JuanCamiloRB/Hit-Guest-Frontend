import { fireEvent, render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { SettingsContent } from "./SettingsContent"

const mocks = vi.hoisted(() => ({ user: null as null | { isPrincipal: boolean }, tab: null as string | null }))

vi.mock("@/features/auth/hooks/use-auth", () => ({ useAuth: () => ({ user: mocks.user, isLoading: false }) }))
vi.mock("next/navigation", () => ({ useSearchParams: () => ({ get: () => mocks.tab }) }))
vi.mock("@/features/auth/components/ProfileForm", () => ({ ProfileForm: () => <p>contenido-mi-cuenta</p> }))
vi.mock("@/features/users/components/UserManagement", () => ({ UserManagement: () => <p>contenido-usuarios</p> }))
vi.mock("@/features/integrations/components/IntegrationsHub", () => ({ IntegrationsHub: () => <p>contenido-integraciones</p> }))
vi.mock("@/features/billing/components/BillingSettings", () => ({ BillingSettings: () => <p>contenido-facturacion</p> }))

const nav = () => screen.getByRole("navigation", { name: "Secciones de configuración" })

describe("Configuración — el menú de secciones (rediseño)", () => {
    beforeEach(() => { mocks.tab = null })

    it("el dueño ve las cuatro secciones en tres grupos, con su descripción", () => {
        mocks.user = { isPrincipal: true }
        render(<SettingsContent />)
        for (const group of ["Cuenta", "Conexiones", "Pagos"]) expect(within(nav()).getByText(group)).toBeInTheDocument()
        for (const [label, hint] of [
            ["Mi cuenta", "Titular, contacto y logo"],
            ["Usuarios", "Quién entra a la cuenta"],
            ["Integraciones", "PMS y canales de venta"],
            ["Facturación", "Saldo, recargas y movimientos"],
        ]) {
            const button = within(nav()).getByRole("button", { name: new RegExp(label) })
            expect(button).toHaveTextContent(hint)
        }
    })

    it("empieza en «Mi cuenta», marcada como actual, y cambia de sección al pulsar", () => {
        mocks.user = { isPrincipal: true }
        render(<SettingsContent />)
        expect(within(nav()).getByRole("button", { name: /Mi cuenta/ })).toHaveAttribute("aria-current", "page")
        expect(screen.getByText("contenido-mi-cuenta")).toBeInTheDocument()
        fireEvent.click(within(nav()).getByRole("button", { name: /Integraciones/ }))
        expect(within(nav()).getByRole("button", { name: /Integraciones/ })).toHaveAttribute("aria-current", "page")
        expect(within(nav()).getByRole("button", { name: /Mi cuenta/ })).not.toHaveAttribute("aria-current")
        expect(screen.getByRole("heading", { level: 2, name: "Integraciones" })).toBeInTheDocument()
        expect(screen.getByText("contenido-integraciones")).toBeInTheDocument()
    })

    it("abre la sección que pide `?tab=`", () => {
        mocks.user = { isPrincipal: true }
        mocks.tab = "billing"
        render(<SettingsContent />)
        expect(screen.getByText("contenido-facturacion")).toBeInTheDocument()
    })

    it("un usuario no principal solo ve «Mi cuenta», sin grupos vacíos", () => {
        mocks.user = { isPrincipal: false }
        render(<SettingsContent />)
        expect(within(nav()).getAllByRole("button")).toHaveLength(1)
        expect(within(nav()).getByText("Cuenta")).toBeInTheDocument()
        expect(within(nav()).queryByText("Conexiones")).toBeNull()
        expect(within(nav()).queryByText("Pagos")).toBeNull()
    })
})
