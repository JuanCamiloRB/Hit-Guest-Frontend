import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { User } from "@/features/auth/types"
import { useAuthStore } from "@/lib/store/auth-store"
import { useKunasImportStore } from "@/features/integrations/lib/kunas-import"

window.HTMLElement.prototype.hasPointerCapture = () => false
window.HTMLElement.prototype.releasePointerCapture = () => {}
window.HTMLElement.prototype.scrollIntoView = () => {}

const mocks = vi.hoisted(() => ({ bffFetch: vi.fn(), getKunas: vi.fn() }))
vi.mock("@/lib/bff-client", () => ({ bffFetch: mocks.bffFetch }))
vi.mock("@/features/integrations/services/integrations-service", () => ({ integrationsService: { getKunas: mocks.getKunas } }))
vi.mock("@/hooks/useMediaQuery", () => ({ SMALL_SCREEN_QUERY: "(max-width: 767px)", useMediaQuery: () => false }))
vi.mock("./PropertyCard", () => ({ PropertyCard: ({ property }: { property: { name: string } }) => <div>{property.name}</div> }))

import { resetPropertiesCaches } from "../lib/properties-cache"
import { PropertiesList } from "./PropertiesList"

const LIGHT = "/api/bff/properties"
const property = (uuid: string, name: string) => ({ uuid, name, statusRecordId: 7, extra: {} })

function serve(properties: ReturnType<typeof property>[]) {
    mocks.bffFetch.mockImplementation((path: string) => Promise.resolve(path === LIGHT
        ? { data: properties }
        : { properties, listings: [], automationsByProperty: {} }))
}

describe("Propiedades — mientras se importan las de KunasPMS", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        resetPropertiesCaches()
        useAuthStore.setState({ user: { id: "u1", clientId: "c1" } as User })
        useKunasImportStore.setState({ byAccount: {} })
        mocks.getKunas.mockResolvedValue(null)
    })

    it("recién conectado y sin propiedades todavía: un cargador, no «Todavía no tienes propiedades»", async () => {
        serve([])
        useKunasImportStore.getState().start("c1", 0, Date.now())
        render(<PropertiesList />)
        expect(await screen.findByRole("status", { name: "Cargando tus propiedades desde KunasPMS…" })).toBeInTheDocument()
        expect(screen.getByText("Cargando tus propiedades desde KunasPMS")).toBeInTheDocument()
        expect(screen.queryByText("Todavía no tienes propiedades")).toBeNull()
    })

    it("con algunas ya llegadas: las tarjetas a la vista y el aviso dice cuántas", async () => {
        serve([property("p1", "Casa de Pinos Hostal"), property("p2", "Strada Suites")])
        useKunasImportStore.getState().start("c1", 0, Date.now())
        render(<PropertiesList />)
        expect(await screen.findByText("Casa de Pinos Hostal")).toBeInTheDocument()
        expect(await screen.findByText("Ya llegaron 2 propiedades…")).toBeInTheDocument()
    })

    it("sin una importación de esta sesión pero con KunasPMS conectado: el vacío lo dice y ofrece buscar de nuevo", async () => {
        serve([])
        mocks.getKunas.mockResolvedValue({ token: "int-1" })
        render(<PropertiesList />)
        expect(await screen.findByText(/Tienes KunasPMS conectado/)).toBeInTheDocument()
        expect(screen.getByRole("button", { name: "Buscar de nuevo" })).toBeInTheDocument()
        expect(screen.getByRole("link", { name: /Añadir propiedad/ })).toBeInTheDocument()
    })

    it("sin KunasPMS (o si no se puede saber): el vacío de siempre", async () => {
        serve([])
        mocks.getKunas.mockRejectedValue(new Error("500"))
        render(<PropertiesList />)
        expect(await screen.findByText("Añade tu primera propiedad para empezar a recibir check-ins.")).toBeInTheDocument()
        expect(screen.queryByRole("button", { name: "Buscar de nuevo" })).toBeNull()
    })

    it("con propiedades, no pregunta por KunasPMS", async () => {
        serve([property("p1", "Casa Curití")])
        render(<PropertiesList />)
        await screen.findByText("Casa Curití")
        expect(mocks.getKunas).not.toHaveBeenCalled()
    })
})
