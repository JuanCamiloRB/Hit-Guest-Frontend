import { render, screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { IntegrationsHub } from "./IntegrationsHub"

vi.mock("./KunasIntegrationPanel", () => ({ KunasIntegrationPanel: () => <p>panel-kunas</p> }))
vi.mock("./AirbnbIcalPanel", () => ({ AirbnbIcalPanel: () => <p>panel-airbnb</p> }))

describe("Integraciones — cómo se agrupan (rediseño de Configuración)", () => {
    it("PMS: Kunas y una línea para los demás PMS vía Calry.app", () => {
        render(<IntegrationsHub />)
        const pms = screen.getByRole("region", { name: "PMS" })
        expect(within(pms).getByText("panel-kunas")).toBeInTheDocument()
        expect(within(pms).getByText(/Guesty, CloudBeds y otros se conectan a través de Calry.app/)).toBeInTheDocument()
    })

    it("Canales de venta: Airbnb con sus calendarios y Booking.com «Próximamente»", () => {
        render(<IntegrationsHub />)
        const channels = screen.getByRole("region", { name: "Canales de venta" })
        const airbnb = within(channels).getByRole("article", { name: "Airbnb" })
        expect(within(airbnb).getByText("panel-airbnb")).toBeInTheDocument()
        expect(within(airbnb).getByText("iCal")).toBeInTheDocument()
        const booking = within(channels).getByRole("article", { name: "Booking.com" })
        expect(within(booking).getByText("Próximamente")).toBeInTheDocument()
    })

    it("los títulos siguen el orden del documento: h3 por grupo, h4 por proveedor", () => {
        render(<IntegrationsHub />)
        expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["PMS", "Canales de venta"])
        expect(screen.getAllByRole("heading", { level: 4 }).map((h) => h.textContent)).toEqual(["Airbnb", "Booking.com"])
    })
})
