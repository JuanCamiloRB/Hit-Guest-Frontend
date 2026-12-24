import { afterEach, describe, expect, it, vi } from "vitest"
import { apiClient } from "@/lib/api-client"
import { automationService } from "./automation-service"
import { errorMessage } from "@/features/reservations/components/automations/automation-status-meta"

/**
 * Contrato 2026-09-15 (§4.5): la fila de identidad dejó de cerrar en
 * `completed` cuando el proveedor NO verificó al huésped. Es el caso que la
 * reserva 3195533 destapó — la tarjeta decía «Completado» sobre una
 * verificación rechazada.
 *
 * Lo que se fija acá es el CABLEADO de esa corrección, que atraviesa dos
 * módulos: el backend puede mandar el código en `lastError` o en
 * `responsePayload.error` (misma forma que `insufficient_balance` y
 * `price_unconfirmed`), y la pantalla tiene que traducirlo igual en los dos
 * casos sin aprender un segundo lugar donde mirar.
 */
describe("fila de identidad que no verificó (identity_not_verified)", () => {
    afterEach(() => vi.restoreAllMocks())

    it("traduce el código llegue donde llegue: lastError o responsePayload.error", async () => {
        vi.spyOn(apiClient, "get").mockResolvedValue([
            {
                automation_uuid: "identity-1",
                automation_name: "Verificación de Identidad (Principal)",
                provider_slug: "didit",
                status: "failed",
                last_error: "identity_not_verified",
                can_redispatch: false,
            },
            {
                automation_uuid: "identity-2",
                automation_name: "Verificación de Identidad (Secundarios)",
                provider_slug: "textract",
                status: "failed",
                // El backend documenta las dos formas; con `lastError` vacío el
                // código viaja en el payload y hay que sintetizarlo al mismo canal.
                response_payload: { error: "identity_not_verified" },
                can_redispatch: false,
            },
        ])

        const [principal, secundario] = await automationService.getReservationStatus("reservation-1")

        for (const item of [principal, secundario]) {
            expect(item.status).toBe("failed")
            // `canRedispatch: false` es deliberado: la verificación la dispara el
            // huésped desde el portal, y el redespacho siempre respondió 422.
            expect(item.canRedispatch).toBe(false)
            expect(errorMessage(item.lastError)).toContain("no fue aprobada")
            // El código crudo nunca se le muestra al PM.
            expect(errorMessage(item.lastError)).not.toBe("identity_not_verified")
        }
    })

    it("sin el flag del backend, el redespacho NO se asume disponible", async () => {
        vi.spyOn(apiClient, "get").mockResolvedValue([{
            automation_uuid: "identity-1",
            automation_name: "Verificación de Identidad (Principal)",
            provider_slug: "didit",
            status: "failed",
            last_error: "identity_not_verified",
        }])

        const [item] = await automationService.getReservationStatus("reservation-1")

        expect(item.canRedispatch).toBe(false)
    })
})

describe("dispatchBlockedMessage en automation-status (nota backend 2026-12-19)", () => {
    afterEach(() => vi.restoreAllMocks())

    it("lee el texto en camelCase o snake_case y deja null lo vacío o ajeno", async () => {
        vi.spyOn(apiClient, "get").mockResolvedValue([
            { automation_uuid: "a", provider_slug: "sire_colombia", status: "not_started", dispatchBlockedMessage: "  Solo desde el día de salida.  " },
            { automation_uuid: "b", provider_slug: "sire_colombia", status: "not_started", dispatch_blocked_message: "Ningún huésped aplica." },
            { automation_uuid: "c", provider_slug: "tra_colombia", status: "not_started", dispatchBlockedMessage: "   " },
            { automation_uuid: "d", provider_slug: "tra_colombia", status: "not_started", dispatchBlockedMessage: 3 },
            { automation_uuid: "e", provider_slug: "tra_colombia", status: "not_started" },
        ])

        const items = await automationService.getReservationStatus("reservation-1")

        expect(items.map((i) => i.dispatchBlockedMessage)).toEqual([
            "Solo desde el día de salida.", "Ningún huésped aplica.", null, null, null,
        ])
    })
})

describe("status «blocked» en automation-status (nota backend 2026-12-24)", () => {
    afterEach(() => vi.restoreAllMocks())

    it("conserva blocked y lee lastErrorMessage en camelCase o snake_case, recortado", async () => {
        vi.spyOn(apiClient, "get").mockResolvedValue([
            { automation_uuid: "tra", provider_slug: "tra_colombia", status: "blocked", last_error: "checkin_not_completed", lastErrorMessage: "  1 de 10 huéspedes completaron el check-in.  " },
            { automation_uuid: "sire", provider_slug: "sire_colombia", status: "blocked", last_error: "listing_inactive", last_error_message: "El alojamiento está inactivo." },
            { automation_uuid: "pdf", provider_slug: "pdf_report", status: "failed", lastErrorMessage: "   " },
            { automation_uuid: "x", provider_slug: "tra_colombia", status: "not_started", lastErrorMessage: 7 },
        ])

        const items = await automationService.getReservationStatus("reservation-356")

        expect(items.map((i) => i.status)).toEqual(["blocked", "blocked", "failed", "not_started"])
        expect(items.map((i) => i.lastErrorMessage)).toEqual([
            "1 de 10 huéspedes completaron el check-in.", "El alojamiento está inactivo.", null, null,
        ])
        expect(items[0].lastError).toBe("checkin_not_completed")
    })

    it("un status que la app no conoce se lee como not_started, en la fila y por huésped", async () => {
        vi.spyOn(apiClient, "get").mockResolvedValue([
            {
                automation_uuid: "sire", provider_slug: "sire_colombia", status: "frozen", is_per_guest: true,
                guests: [
                    { guest_uuid: "g1", name: "Ana", status: "blocked" },
                    { guest_uuid: "g2", name: "Luis", status: "frozen" },
                    { guest_uuid: "g3", name: "Eva", status: "skipped" },
                ],
            },
            { automation_uuid: "tra", provider_slug: "tra_colombia" },
        ])

        const [sire, tra] = await automationService.getReservationStatus("reservation-1")

        expect(sire.status).toBe("not_started")
        expect(sire.guests.map((g) => g.status)).toEqual(["blocked", "not_started", "skipped"])
        expect(tra.status).toBe("not_started")
    })
})
