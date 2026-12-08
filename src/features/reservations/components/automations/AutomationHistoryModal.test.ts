import { describe, expect, it } from "vitest"
import { SKIPPED_REASON_COPY, chargeLabel, describePayload, recordDetail, recordStatusMeta } from "./AutomationHistoryModal"

describe("describePayload", () => {
    it("explica el skip documentado de PDF", () => {
        expect(describePayload({ skipped: true, reason: "no_recipients" }))
            .toBe("No se envió: no hay destinatarios configurados.")
    })

    it("traduce los nueve motivos documentados de ejecución omitida", () => {
        const reasons = [
            "no_recipients",
            "no_whatsapp_phone",
            "whatsapp_not_configured",
            "not_imported_from_pms",
            "pms_integration_unavailable",
            "kunas_messaging_not_configured",
            "calry_not_configured",
            "no_ota_thread",
            "already_posted",
        ]
        expect(Object.keys(SKIPPED_REASON_COPY).sort()).toEqual([...reasons].sort())
        for (const reason of reasons) {
            const text = describePayload({ skipped: true, reason })
            expect(text).toBe(SKIPPED_REASON_COPY[reason])
            expect(text).not.toContain(reason)
        }
    })

    it("un motivo desconocido cae al texto genérico, sin el código crudo", () => {
        expect(describePayload({ skipped: true, reason: "rate_limited_by_meta" })).toBe("La ejecución fue omitida.")
        expect(describePayload({ skipped: true, reason: "toString" })).toBe("La ejecución fue omitida.")
    })

    it("no muestra claves ni valores crudos desconocidos al PM", () => {
        const text = describePayload({ access_token: "SECRETO", external_response: { document: "PII" } })

        expect(text).toBe("—")
        expect(text).not.toContain("SECRETO")
        expect(text).not.toContain("PII")
    })
})

describe("chargeLabel", () => {
    const base = { status: "completed" as const, billable: true, unitCost: null, responsePayload: null }

    it("un registro omitido es «Sin cargo» aunque llegue billable", () => {
        expect(chargeLabel({ ...base, responsePayload: { skipped: true, reason: "no_recipients" } }))
            .toBe("Sin cargo")
    })

    it("billable con tarifa 0 no se lee como «0.0000»", () => {
        expect(chargeLabel({ ...base, unitCost: "0.0000" })).toBe("Facturable · sin costo por ahora")
    })

    it("billable con tarifa la muestra; no billable es «Sin cargo»", () => {
        expect(chargeLabel({ ...base, unitCost: "0.0625" })).toBe("Facturable · 0.0625")
        expect(chargeLabel({ ...base, billable: false })).toBe("Sin cargo")
    })

    // Nota backend 2026-12-08: `billable` = «se cobraría si se completa»; solo
    // `completed` se cobra (el mismo criterio del tablero de consumo).
    it("un fallido o abandonado no costó nada aunque llegue billable con tarifa", () => {
        expect(chargeLabel({ ...base, status: "failed", unitCost: "0.2500" })).toBe("Sin cargo")
    })

    it("uno en curso dice que se cobra solo si se completa", () => {
        expect(chargeLabel({ ...base, status: "pending", unitCost: "0.2500" })).toBe("Se cobra si se completa · 0.2500")
        expect(chargeLabel({ ...base, status: "pending" })).toBe("Se cobra si se completa")
    })
})

describe("recordDetail — abandoned_timeout (nota backend 2026-12-08)", () => {
    it("cerrado por abandono: el huésped no completó, nunca el código crudo", () => {
        const record = { status: "failed" as const, lastError: { message: "abandoned_timeout", httpStatus: null, httpBody: null }, responsePayload: { error: "abandoned_timeout" } }
        expect(recordDetail(record)).toBe("El huésped no completó la verificación.")
        expect(recordStatusMeta(record)).toEqual({ label: "Sin completar", tone: "idle" })
    })

    it("otro fallo sigue siendo «Fallido»; un completado no cambia", () => {
        expect(recordStatusMeta({ status: "failed", lastError: { message: "identity_not_verified", httpStatus: null, httpBody: null } })).toEqual({ label: "Fallido", tone: "danger" })
        expect(recordStatusMeta({ status: "completed", lastError: { message: "abandoned_timeout", httpStatus: null, httpBody: null } }).label).toBe("OK")
    })
})

describe("recordDetail — credenciales rechazadas (nota backend 2026-11-11)", () => {
    it("traduce el código y agrega el mensaje del proveedor, con el estado que llegue", () => {
        for (const status of ["pending", "failed"] as const) {
            expect(recordDetail({ status, lastError: { message: "credentials_rejected", httpStatus: null, httpBody: null }, responsePayload: { provider_message: "[infoEmpresaNoActualizada]" } }))
                .toBe("En espera: el proveedor rechazó las credenciales. Se reanuda sola al guardar las credenciales. Mensaje del proveedor: [infoEmpresaNoActualizada]")
        }
    })

    it("una completada que arrastra el código conserva su detalle", () => {
        expect(recordDetail({ status: "completed", lastError: { message: "credentials_rejected", httpStatus: null, httpBody: null }, responsePayload: { skipped: true, reason: "no_recipients" } }))
            .toBe("No se envió: no hay destinatarios configurados.")
    })
})
