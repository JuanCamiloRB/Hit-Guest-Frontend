import { describe, it, expect } from "vitest"
import { readAutomationGuests } from "./automation-service"

describe("readAutomationGuests — `guests[]` de automation-status (contrato 2026-10-27 §2.5)", () => {
    it("lee cada huésped con sus permisos del backend", () => {
        expect(readAutomationGuests([{
            guestUuid: "g-1", name: "Ana Pérez", isMainGuest: true, checkinCompleted: true, status: "failed",
            usageRecordId: 123, lastError: "timeout", lastRunAt: "2026-10-27 09:00:00", canDispatch: false, canRedispatch: true,
        }])).toEqual([{
            guestUuid: "g-1", name: "Ana Pérez", isMainGuest: true, checkinCompleted: true, status: "failed", statusMessage: null,
            usageRecordId: 123, lastError: "timeout", lastErrorMessage: null, lastRunAt: "2026-10-27 09:00:00", canDispatch: false, canRedispatch: true,
        }])
    })

    // Nota de backend 2026-12-22: el porqué del estado y el error ya redactados.
    it("lee `statusMessage` y `lastErrorMessage` (camelCase y snake_case); vacío o ausente = null", () => {
        const [camel] = readAutomationGuests([{ guestUuid: "g-1", status: "skipped",
            statusMessage: "No aplica: es solo para huéspedes extranjeros.", lastErrorMessage: "  SIRE no se envió.  " }])
        expect(camel).toMatchObject({ statusMessage: "No aplica: es solo para huéspedes extranjeros.", lastErrorMessage: "SIRE no se envió." })
        const [snake] = readAutomationGuests([{ guest_uuid: "g-2", status_message: "No se envía: falta la nacionalidad del huésped.", last_error_message: "Falló." }])
        expect(snake).toMatchObject({ statusMessage: "No se envía: falta la nacionalidad del huésped.", lastErrorMessage: "Falló." })
        const [blank] = readAutomationGuests([{ guestUuid: "g-3", statusMessage: "   ", lastErrorMessage: 42 }])
        expect(blank).toMatchObject({ statusMessage: null, lastErrorMessage: null })
    })

    it("`skipped` se conserva; un estado desconocido no habilita nada", () => {
        expect(readAutomationGuests([{ guestUuid: "g-1", status: "skipped" }])[0].status).toBe("skipped")
        const odd = readAutomationGuests([{ guestUuid: "g-2", status: "rarísimo" }])[0]
        expect(odd).toMatchObject({ status: "not_started", canDispatch: false, canRedispatch: false })
    })

    it("sin guestUuid no sirve para despachar: se descarta; sin lista, vacío", () => {
        expect(readAutomationGuests([{ name: "Sin uuid" }])).toEqual([])
        expect(readAutomationGuests(undefined)).toEqual([])
    })

    it("lee también snake_case", () => {
        expect(readAutomationGuests([{ guest_uuid: "g-1", can_dispatch: true, usage_record_id: 5 }])[0])
            .toMatchObject({ guestUuid: "g-1", canDispatch: true, usageRecordId: 5 })
    })
})
