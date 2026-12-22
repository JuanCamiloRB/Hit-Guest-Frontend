import { afterEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import { apiClient } from "@/lib/api-client"
import { AutomationHistoryModal } from "./AutomationHistoryModal"

/**
 * Nota backend 2026-12-20 (contratos de TuFirma sin firma, §4): cada registro
 * trae `providerName`, el proveedor con el que se cobró, y un contrato
 * rechazado trae en `displayMessage` que se devolvió el cobro.
 */
describe("Historial — proveedor del cobro y devolución por rechazo", () => {
    afterEach(() => vi.restoreAllMocks())

    it("muestra «TuFirma» en la fila y el texto de la devolución aunque el registro no haya fallado", async () => {
        vi.spyOn(apiClient, "get").mockResolvedValue([{
            id: 71,
            status: "completed",
            triggered_by: "on_checkin_completed",
            automation_uuid: "sig-1",
            automation_name: "HitGuest Signature",
            provider_slug: "tufirma",
            providerName: "  TuFirma  ",
            billable: true,
            unit_cost: "1.50",
            displayMessage: "Se devolvió el cobro: el huésped rechazó firmar el contrato.",
            response_payload: {},
            created_at: "2026-12-20 10:00:00",
            updated_at: "2026-12-20 10:00:01",
        }])

        render(<AutomationHistoryModal reservationUuid="res-1" automation={{ uuid: "sig-1", name: "HitGuest Signature" }} onClose={() => {}} />)

        expect(await screen.findByText(/· TuFirma/)).toBeInTheDocument()
        expect(screen.getByText("Se devolvió el cobro: el huésped rechazó firmar el contrato.")).toBeInTheDocument()
        expect(screen.getByText("HitGuest Signature")).toBeInTheDocument()
    })

    it("sin providerName no agrega nada a la línea", async () => {
        vi.spyOn(apiClient, "get").mockResolvedValue([{
            id: 72, status: "completed", triggered_by: "on_checkin_completed", automation_uuid: "sig-1",
            automation_name: "HitGuest Signature", provider_slug: "hitguest_signature", billable: false,
            created_at: "2026-12-20 10:00:00", updated_at: "2026-12-20 10:00:01",
        }])

        render(<AutomationHistoryModal reservationUuid="res-1" automation={{ uuid: "sig-1", name: "HitGuest Signature" }} onClose={() => {}} />)

        const line = await screen.findByText(/Sin cargo|No facturable|Gratis|USD/)
        expect(line.textContent).not.toMatch(/·\s*·/)
        expect(line.textContent).not.toMatch(/TuFirma/)
    })
})
