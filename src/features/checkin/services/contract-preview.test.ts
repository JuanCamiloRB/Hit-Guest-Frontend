import { describe, it, expect } from "vitest"
import { readContractPreview } from "./checkin-service"

// Nota de backend 2026-12-23 (firma nativa con garantía): `agreement: null`
// significa «solo garantía», y entonces `/main/sign` va sin `documentUuid`.
// Por eso un texto mal formado no puede pasar como si fuera válido.
describe("readContractPreview", () => {
    it("contrato y garantía, tal cual", () => {
        expect(readContractPreview({
            contractType: "agreement_and_guarantee", providerSlug: "hitguest_signature",
            agreement: { uuid: "doc-1", rendered: "<p>Contrato</p>" }, guarantee: { rendered: "<p>Garantía</p>" },
        })).toEqual({
            contractType: "agreement_and_guarantee", providerSlug: "hitguest_signature",
            agreement: { uuid: "doc-1", rendered: "<p>Contrato</p>" }, guarantee: { rendered: "<p>Garantía</p>" },
        })
    })

    it("solo garantía: agreement null", () => {
        expect(readContractPreview({ contractType: "guarantee_only", providerSlug: "hitguest_signature", agreement: null, guarantee: { rendered: "<p>G</p>" } }))
            .toMatchObject({ contractType: "guarantee_only", agreement: null, guarantee: { rendered: "<p>G</p>" } })
    })

    it("un contrato sin uuid o sin texto, o una garantía sin texto, quedan en null", () => {
        const preview = readContractPreview({ providerSlug: "tufirma", agreement: { uuid: "", rendered: "x" }, guarantee: { rendered: 5 } })
        expect(preview.agreement).toBeNull()
        expect(preview.guarantee).toBeNull()
        expect(readContractPreview({ agreement: { uuid: "doc-1" } }).agreement).toBeNull()
    })

    it("snake_case y contractType desconocido: se deduce de lo que llegó", () => {
        expect(readContractPreview({ provider_slug: "tufirma", contract_type: "otro", guarantee: { rendered: "g" } }))
            .toMatchObject({ providerSlug: "tufirma", contractType: "guarantee_only" })
    })
})
