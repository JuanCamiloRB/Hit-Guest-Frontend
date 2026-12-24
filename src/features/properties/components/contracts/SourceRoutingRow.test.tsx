import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import type { Provider } from "../../types/automation"
import type { ContractType } from "../../types/contract-routing"
// La vista previa de la garantía pide su texto al montarse; acá no importa.
vi.mock("./GuaranteePreview", () => ({ GuaranteePreview: () => null }))

import { SourceRoutingRow } from "./SourceRoutingRow"

// Nota de backend 2026-12-23 (firma nativa con garantía): qué tipos firma
// cada proveedor sale de `contract_types`, y si conviene otro lo dice el
// backend con `signatureRecommendations`. El front recomienda, no bloquea.
const RECOMMENDATION = "Con TuFirma, la firma de la garantía tiene mayor respaldo legal."
const NATIVE: Provider = {
    id: 1005, name: "Firma nativa", description: null, order: 0, statusProviderId: 8,
    signatureRecommendations: { guarantee_only: RECOMMENDATION, agreement_and_guarantee: RECOMMENDATION },
    parameters: { slug: "hitguest_signature", signature: { synchronous: true, contract_types: ["agreement_only", "guarantee_only", "agreement_and_guarantee"] } },
}
const TUFIRMA: Provider = {
    id: 1002, name: "TuFirma", description: null, order: 0, statusProviderId: 8,
    parameters: { slug: "tufirma", signature: { synchronous: false, contract_types: ["agreement_only", "guarantee_only", "agreement_and_guarantee"] } },
}

function renderRow(contract_type: ContractType, provider_slug: string) {
    render(
        <SourceRoutingRow
            routing={{ contract_type, provider_slug }}
            onChange={vi.fn()}
            providers={[NATIVE, TUFIRMA]}
            text=""
            onTextChange={vi.fn()}
            shortcodes={[]}
            hasTextGap={false}
            showText={false}
        />,
    )
}

describe("SourceRoutingRow — recomendación de firma del backend", () => {
    it("firma nativa con garantía: muestra el texto del backend tal cual", () => {
        renderRow("guarantee_only", "hitguest_signature")
        expect(screen.getByText(RECOMMENDATION)).toBeInTheDocument()
    })

    it("firma nativa con solo contrato: el mapa no trae ese tipo, no hay recomendación", () => {
        renderRow("agreement_only", "hitguest_signature")
        expect(screen.queryByText(RECOMMENDATION)).not.toBeInTheDocument()
    })

    it("TuFirma (sin recomendaciones) no muestra nada, y ya no aparece el aviso fijo de «solo TuFirma»", () => {
        renderRow("agreement_and_guarantee", "tufirma")
        expect(screen.queryByText(RECOMMENDATION)).not.toBeInTheDocument()
        expect(screen.queryByText(/solo puede firmarse con TuFirma/)).not.toBeInTheDocument()
    })
})
