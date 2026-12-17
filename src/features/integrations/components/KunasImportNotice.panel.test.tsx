import { act, fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { User } from "@/features/auth/types"
import { useAuthStore } from "@/lib/store/auth-store"
import { KunasImportNotice } from "@/components/shared/kunas-import-notice"
import { useKunasImportStore } from "../lib/kunas-import"
import { KunasIntegrationPanel } from "./KunasIntegrationPanel"

const mocks = vi.hoisted(() => ({
    getKunas: vi.fn(),
    connect: vi.fn(),
    refresh: vi.fn(),
    order: [] as string[],
}))
vi.mock("../services/integrations-service", () => ({
    integrationsService: {
        getKunas: mocks.getKunas,
        connect: mocks.connect,
        activate: vi.fn(),
        deactivate: vi.fn(),
        updateConfiguration: vi.fn(),
        disconnect: vi.fn(),
    },
}))
vi.mock("@/features/properties/lib/properties-cache", () => ({ propertiesCache: { refresh: mocks.refresh } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const integration = { token: "int-1", providerId: 5, name: "Kunas", parameters: { email: "pm@x.co", pmsProperties: [] }, statusProviderId: 8, credentialsStatus: null }

describe("Configuración › KunasPMS — después de conectar se ve que las propiedades están cargando", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.order.length = 0
        useAuthStore.setState({ user: { id: "u1", clientId: "c1" } as User })
        useKunasImportStore.setState({ byAccount: {} })
    })

    it("cuenta las propiedades ANTES de conectar, y muestra el aviso con «Ver propiedades» dentro de la tarjeta, con un solo spinner", async () => {
        mocks.getKunas.mockResolvedValue(null)
        mocks.refresh.mockImplementation(async () => { mocks.order.push("count"); return [{ uuid: "manual" }] })
        mocks.connect.mockImplementation(async () => { mocks.order.push("connect"); return integration })
        render(<KunasIntegrationPanel />)
        await screen.findByRole("button", { name: /Conectar KunasPMS/ })
        fireEvent.change(screen.getByLabelText(/Email/), { target: { value: "pm@x.co" } })
        fireEvent.change(screen.getByLabelText(/Contraseña/), { target: { value: "secreto" } })
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Conectar KunasPMS/ })) })

        expect(mocks.order.slice(0, 2)).toEqual(["count", "connect"])
        expect(useKunasImportStore.getState().byAccount.c1.baseline).toBe(1)
        expect(await screen.findByText("Cargando tus propiedades desde KunasPMS")).toBeInTheDocument()
        expect(screen.getByRole("link", { name: "Ver propiedades" })).toHaveAttribute("href", "/dashboard/properties")
        // Una sola tarjeta de Kunas, y el aviso va adentro.
        const card = document.querySelector("[data-kunas-card]")!
        expect(card).toContainElement(screen.getByText("Cargando tus propiedades desde KunasPMS"))
        // El encabezado dice qué pasa sin repetir el spinner: el único es el del aviso.
        expect(screen.getByText("Importando propiedades…")).toBeInTheDocument()
        expect(card.querySelectorAll("[data-slot=refresh-indicator][data-active=true]")).toHaveLength(1)
        expect(screen.getByText("Activa")).toBeInTheDocument()
    })

    it("si no se pueden contar antes, igual conecta y espera (cuenta todas)", async () => {
        mocks.getKunas.mockResolvedValue(null)
        mocks.refresh.mockRejectedValue(new Error("red"))
        mocks.connect.mockResolvedValue(integration)
        render(<KunasIntegrationPanel />)
        await screen.findByRole("button", { name: /Conectar KunasPMS/ })
        fireEvent.change(screen.getByLabelText(/Email/), { target: { value: "pm@x.co" } })
        fireEvent.change(screen.getByLabelText(/Contraseña/), { target: { value: "secreto" } })
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Conectar KunasPMS/ })) })
        expect(mocks.connect).toHaveBeenCalledTimes(1)
        expect(useKunasImportStore.getState().byAccount.c1.baseline).toBeNull()
        expect(await screen.findByText("Cargando tus propiedades desde KunasPMS")).toBeInTheDocument()
    })

    it("una conexión rechazada no empieza ninguna espera", async () => {
        mocks.getKunas.mockResolvedValue(null)
        mocks.refresh.mockResolvedValue([])
        mocks.connect.mockRejectedValue(new Error("boom"))
        render(<KunasIntegrationPanel />)
        await screen.findByRole("button", { name: /Conectar KunasPMS/ })
        fireEvent.change(screen.getByLabelText(/Email/), { target: { value: "pm@x.co" } })
        fireEvent.change(screen.getByLabelText(/Contraseña/), { target: { value: "secreto" } })
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Conectar KunasPMS/ })) })
        expect(useKunasImportStore.getState().byAccount.c1).toBeUndefined()
        expect(screen.queryByText("Cargando tus propiedades desde KunasPMS")).toBeNull()
    })
})

describe("KunasImportNotice — lo que dice en cada momento", () => {
    it("cargando: sin llegadas todavía, y con llegadas dice cuántas", () => {
        const { rerender } = render(<KunasImportNotice phase="importing" imported={0} context="properties" />)
        expect(screen.getByText("Esperando las primeras propiedades…")).toBeInTheDocument()
        expect(screen.queryByRole("link", { name: "Ver propiedades" })).toBeNull()
        rerender(<KunasImportNotice phase="importing" imported={1} context="properties" />)
        expect(screen.getByText("Ya llegaron 1 propiedad…")).toBeInTheDocument()
        rerender(<KunasImportNotice phase="importing" imported={6} context="properties" />)
        expect(screen.getByText("Ya llegaron 6 propiedades…")).toBeInTheDocument()
    })

    it("llegaron: cuántas, que llegan inactivas y qué hacer; en Propiedades se cierra con «Entendido»", () => {
        const onDismiss = vi.fn()
        render(<KunasImportNotice phase="arrived" imported={6} context="properties" onDismiss={onDismiss} />)
        expect(screen.getByText("Llegaron 6 propiedades de KunasPMS")).toBeInTheDocument()
        expect(screen.getByText(/Llegan inactivas: configura sus automatizaciones y actívalas/)).toBeInTheDocument()
        fireEvent.click(screen.getByRole("button", { name: "Entendido" }))
        expect(onDismiss).toHaveBeenCalledTimes(1)
    })

    it("todavía no llegan: lo dice sin inventar una causa y ofrece revisar de nuevo", () => {
        const onRetry = vi.fn()
        render(<KunasImportNotice phase="timeout" imported={0} context="settings" onRetry={onRetry} />)
        expect(screen.getByText("Todavía no llegan propiedades de KunasPMS")).toBeInTheDocument()
        fireEvent.click(screen.getByRole("button", { name: "Revisar de nuevo" }))
        expect(onRetry).toHaveBeenCalledTimes(1)
    })

    it("se anuncia sin interrumpir (aviso dinámico)", () => {
        render(<KunasImportNotice phase="importing" imported={0} context="settings" />)
        const banner = screen.getByText("Cargando tus propiedades desde KunasPMS").closest("[data-slot=feedback-banner]")
        expect(banner).toHaveAttribute("data-mode", "dynamic")
    })
})

describe("Configuración › KunasPMS — volver a la pestaña mientras se importa", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        useAuthStore.setState({ user: { id: "u1", clientId: "c1" } as User })
        useKunasImportStore.setState({ byAccount: {} })
    })

    it("con la importación en curso y el GET aún en 404: «Conectando», un solo aviso y sin formulario", async () => {
        useKunasImportStore.getState().start("c1", 0, Date.now())
        mocks.getKunas.mockResolvedValue(null)
        mocks.refresh.mockResolvedValue([])
        render(<KunasIntegrationPanel />)
        expect(await screen.findByText("Conectando")).toBeInTheDocument()
        expect(screen.getByText("Cargando tus propiedades desde KunasPMS")).toBeInTheDocument()
        expect(screen.queryByText("Sin conectar")).toBeNull()
        expect(screen.queryByRole("button", { name: /Conectar KunasPMS/ })).toBeNull()
        expect(screen.queryByText("Recibimos la conexión con KunasPMS")).toBeNull()
    })

    it("si la espera terminó sin llegadas, vuelve el formulario junto al aviso", async () => {
        useKunasImportStore.getState().start("c1", 0, Date.now() - 6 * 60_000)
        mocks.getKunas.mockResolvedValue(null)
        mocks.refresh.mockResolvedValue([])
        render(<KunasIntegrationPanel />)
        expect(await screen.findByRole("button", { name: /Conectar KunasPMS/ })).toBeInTheDocument()
        expect(screen.getByText("Todavía no llegan propiedades de KunasPMS")).toBeInTheDocument()
    })
})
