import { describe, expect, it } from "vitest"
import { readSaveCheckinLink, SCHEDULED_COPY } from "./save-checkin-link"

describe("readSaveCheckinLink — el PUT dice si salió el link al email nuevo (nota backend 2026-12-03)", () => {
    it("salió: la dirección de AFUERA de `data`, no la de `data.extra`", () => {
        expect(readSaveCheckinLink({
            data: { uuid: "r", extra: { checkinLinkSentTo: "vieja@example.com" } },
            checkinLinkSentTo: "nueva@example.com",
            checkinLinkSkipReason: null,
        })).toEqual({ kind: "sent", to: "nueva@example.com", message: "Se envió el link de check-in a nueva@example.com." })
    })

    it("los dos en null (no cambió el email, no venía o se borró): nada que decir, aunque `data.extra` traiga una dirección", () => {
        expect(readSaveCheckinLink({ data: { extra: { checkinLinkSentTo: "vieja@example.com" } }, checkinLinkSentTo: null, checkinLinkSkipReason: null })).toBeNull()
        expect(readSaveCheckinLink({ data: {} })).toBeNull()
        expect(readSaveCheckinLink({ checkinLinkSentTo: "  ", checkinLinkSkipReason: "" })).toBeNull()
        expect(readSaveCheckinLink(null)).toBeNull()
        expect(readSaveCheckinLink("ok")).toBeNull()
    })

    it.each([
        ["CHECKIN_NOT_ALLOWED", "No se envió el link de check-in: la reserva ya no admite check-in."],
        ["CHECKIN_COMPLETED", "No se envió el link de check-in: el check-in ya está completo."],
        ["STAY_ENDED", "No se envió el link de check-in: la estadía ya terminó."],
        ["PROPERTY_INACTIVE", "No se envió el link de check-in: la propiedad está inactiva."],
        ["LISTING_INACTIVE", "No se envió el link de check-in: el alojamiento está inactivo."],
        ["LINK_DELIVERY_NOT_CONFIGURED", "No se envió el link de check-in: la propiedad no tiene configurado el envío del link."],
    ])("%s → «%s»", (reason, message) => {
        expect(readSaveCheckinLink({ data: {}, checkinLinkSentTo: null, checkinLinkSkipReason: reason }))
            .toEqual({ kind: "skipped", reason, message })
    })

    it("SCHEDULED no es un fallo, y no inventa los días (la respuesta no los trae)", () => {
        expect(readSaveCheckinLink({ checkinLinkSentTo: null, checkinLinkSkipReason: "SCHEDULED" }))
            .toEqual({ kind: "scheduled", message: SCHEDULED_COPY })
        expect(SCHEDULED_COPY).not.toMatch(/\d/)
    })

    it("un motivo desconocido no muestra el código crudo", () => {
        const outcome = readSaveCheckinLink({ checkinLinkSentTo: null, checkinLinkSkipReason: "NEW_REASON_X" })
        expect(outcome).toEqual({ kind: "skipped", reason: "NEW_REASON_X", message: "No se envió el link de check-in al nuevo email." })
        expect(outcome?.message).not.toContain("NEW_REASON_X")
        // Ni una clave heredada de Object.prototype.
        expect(readSaveCheckinLink({ checkinLinkSkipReason: "toString" })?.message).toBe("No se envió el link de check-in al nuevo email.")
    })

    it("acepta snake_case y recorta espacios", () => {
        expect(readSaveCheckinLink({ checkin_link_sent_to: " a@b.co " })).toMatchObject({ kind: "sent", to: "a@b.co" })
        expect(readSaveCheckinLink({ checkin_link_skip_reason: "STAY_ENDED" })).toMatchObject({ kind: "skipped", reason: "STAY_ENDED" })
    })
})
