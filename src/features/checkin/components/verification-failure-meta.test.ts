import { describe, expect, it } from "vitest"
import { attemptsRemainingNotice, describeVerificationFailure, shouldSuggestPassport } from "./verification-failure-meta"

describe("describeVerificationFailure", () => {
    it("cada código del contrato 2026-09-02 tiene instrucción propia, sin nombrar el código", () => {
        expect(describeVerificationFailure("document_image_quality", true)).toMatch(/borrosa|luz/)
        expect(describeVerificationFailure("face_match_failed", true)).toMatch(/selfie/)
        expect(describeVerificationFailure("document_not_approved", true)).toMatch(/documento/)
        expect(describeVerificationFailure("manual_review", true)).toMatch(/repite el proceso/)
    })

    it("un código que no conocemos cae al genérico según el reintento — nunca el código crudo", () => {
        expect(describeVerificationFailure("some_new_backend_code", true))
            .toBe("No completaste la verificación. Vuelve a intentarlo.")
        expect(describeVerificationFailure("some_new_backend_code", false)).toMatch(/anfitrión/)
        expect(describeVerificationFailure(undefined, true)).not.toMatch(/undefined/)
    })

    it("los rechazos OCR del contrato 2026-10-03 tienen copy propio", () => {
        expect(describeVerificationFailure("document_number_mismatch", false)).toMatch(/número del documento/)
        expect(describeVerificationFailure("duplicate_document", false)).toMatch(/ya está registrado/)
        // Una caída de AWS no gasta intento: el copy no puede sugerir lo contrario.
        expect(describeVerificationFailure("service_unavailable", true)).toMatch(/no se descontó/)
    })

    it("`document_expired` (vencido del OCR propio desde 2026-11-26) tiene copy propio, no el genérico", () => {
        expect(describeVerificationFailure("document_expired", false)).toMatch(/vencido/)
        expect(describeVerificationFailure("document_expired", true)).toMatch(/vencido/)
    })

    it("los motivos legacy conservan su copy de siempre", () => {
        expect(describeVerificationFailure("expired", false)).toBe("Tu documento está vencido.")
        expect(describeVerificationFailure("ocr_rejected", true)).toMatch(/fotos más claras/)
    })
})

describe("attemptsRemainingNotice", () => {
    it("solo habla cuando el margen aprieta, y sin nombrar el máximo", () => {
        expect(attemptsRemainingNotice(3)).toBeNull()
        expect(attemptsRemainingNotice(undefined)).toBeNull()
        expect(attemptsRemainingNotice(2)).toBe("Te quedan 2 intentos.")
        expect(attemptsRemainingNotice(1)).toBe("Te queda 1 intento.")
        // Con 0 el backend manda canRetry:false — el aviso sobraría junto al
        // fallo definitivo.
        expect(attemptsRemainingNotice(0)).toBeNull()
    })
})

describe("shouldSuggestPassport (contrato 2026-11-29 §4.1)", () => {
    const base = { documentSlug: "cc", qualityRejections: 2, canRetry: true }

    it("cédula o tarjeta de identidad con 2 o más rechazos por calidad y reintento: sí", () => {
        expect(shouldSuggestPassport(base)).toBe(true)
        expect(shouldSuggestPassport({ ...base, documentSlug: "ti", qualityRejections: 3 })).toBe(true)
    })

    it("con menos de 2 rechazos por calidad: no", () => {
        expect(shouldSuggestPassport({ ...base, qualityRejections: 1 })).toBe(false)
        expect(shouldSuggestPassport({ ...base, qualityRejections: 0 })).toBe(false)
    })

    it("otro documento (pasaporte, cédula de extranjería) o tipo desconocido: no", () => {
        expect(shouldSuggestPassport({ ...base, documentSlug: "passport" })).toBe(false)
        expect(shouldSuggestPassport({ ...base, documentSlug: "ce" })).toBe(false)
        expect(shouldSuggestPassport({ ...base, documentSlug: null })).toBe(false)
    })

    it("sin la cifra del backend o sin reintento: no", () => {
        expect(shouldSuggestPassport({ ...base, qualityRejections: undefined })).toBe(false)
        expect(shouldSuggestPassport({ ...base, canRetry: false })).toBe(false)
    })
})
