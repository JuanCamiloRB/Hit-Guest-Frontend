"use client"

import { AlertCircle, Info } from "lucide-react"
import { Icon } from "@/components/ui/icon"
import { cn } from "@/lib/utils"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Label } from "@/components/ui/label"
import { Note } from "@/components/ui/note"
import { DocumentEditor } from "../documents/DocumentEditor"
import { GuaranteePreview } from "./GuaranteePreview"
import {
    CONTRACT_TYPE_LABELS,
    CONTRACT_TYPE_OWNERS,
    requiresAgreementDocument,
    requiresGuaranteeText,
    type ContractType,
    type SourceRouting,
} from "../../types/contract-routing"
import { providerSupportsContractType, signatureRecommendation, type Provider } from "../../types/automation"
import { UnstyledButton } from "@/components/ui/unstyled-button"

const CONTRACT_TYPES = Object.keys(CONTRACT_TYPE_LABELS) as ContractType[]

interface Props {
    routing: SourceRouting
    onChange: (routing: SourceRouting) => void
    /** Active providers with signature capability (parameters.signature present). */
    providers: Provider[]
    text: string
    onTextChange: (text: string) => void
    shortcodes: string[]
    /** True when this channel needs agreement text but has none typed yet. */
    hasTextGap: boolean
    /**
     * `false` cuando el canal usa el texto general (firma por canal con un solo
     * texto, contrato 2026-10-19 §2.4 bis): el editor vive fuera de la fila.
     */
    showText?: boolean
}

/**
 * One channel's full configuration: what gets signed (`contract_type`), who
 * signs it (`provider_slug`, filtered to what that contract_type allows), and
 * the contract text when applicable. Used both for the single "all" channel
 * (all_sources mode) and per-channel rows (per_source mode) — the caller
 * decides which, this component doesn't know about modes.
 */
export function SourceRoutingRow({
    routing,
    onChange,
    providers,
    text,
    onTextChange,
    shortcodes,
    hasTextGap,
    showText = true,
}: Props) {
    const needsAgreement = requiresAgreementDocument(routing.contract_type)
    const needsGuarantee = requiresGuaranteeText(routing.contract_type)

    // Only providers that actually support the CHOSEN contract_type — read
    // from parameters.signature.contract_types, never hardcoded (backend plan §3.2).
    const availableProviders = providers.filter((p) => providerSupportsContractType(p, routing.contract_type))
    // Qué tipos firma cada proveedor lo dice `contract_types`; si conviene otro,
    // lo dice el backend con su texto (nota 2026-12-23). Recomienda, no bloquea.
    const recommendation = signatureRecommendation(
        providers.find((p) => p.parameters.slug === routing.provider_slug),
        routing.contract_type,
    )

    const handleContractTypeChange = (contract_type: ContractType) => {
        // A provider valid for the old contract_type may not be valid for the
        // new one (hitguest_signature only allows agreement_only) — clear it
        // instead of silently carrying over an invalid combination.
        const current = providers.find((p) => p.parameters.slug === routing.provider_slug)
        const stillValid = current && providerSupportsContractType(current, contract_type)
        onChange({
            contract_type,
            provider_slug: stillValid ? routing.provider_slug : "",
        })
    }

    return (
        <div className="space-y-5">
            {/* contract_type */}
            <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-ink-2">Qué se firma</Label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {CONTRACT_TYPES.map((type) => (
                        <UnstyledButton
                            key={type}
                            type="button"
                            aria-pressed={routing.contract_type === type}
                            onClick={() => handleContractTypeChange(type)}
                            className={cn(
                                "rounded-lg border px-3 py-2 text-left text-xs font-semibold transition-colors",
                                routing.contract_type === type
                                    ? "border-primary bg-primary/5 text-primary"
                                    : "border-rule text-ink-2 hover:border-input-hover",
                            )}
                        >
                            <span className="block">{CONTRACT_TYPE_LABELS[type]}</span>
                            <span className="mt-0.5 block text-xs font-medium opacity-70">
                                {CONTRACT_TYPE_OWNERS[type]}
                            </span>
                        </UnstyledButton>
                    ))}
                </div>
            </div>

            {/* provider_slug */}
            <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-ink-2">Quién firma</Label>
                <Select
                    value={routing.provider_slug || undefined}
                    onValueChange={(slug) => onChange({ ...routing, provider_slug: slug })}
                >
                    <SelectTrigger className="max-w-xs">
                        <SelectValue placeholder="Selecciona el proveedor de firma" />
                    </SelectTrigger>
                    <SelectContent>
                        {availableProviders.map((p) => (
                            <SelectItem key={p.parameters.slug} value={p.parameters.slug}>
                                {p.name}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                {recommendation && <Note tone="accent" icon={Info}>{recommendation}</Note>}
            </div>

            {/* Agreement text */}
            {needsAgreement && !showText && (
                <p className="text-xs text-ink-3">Firma el texto para todos los canales.</p>
            )}
            {needsAgreement && showText && (
                <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-ink-2">
                        Texto del contrato
                    </Label>
                    {hasTextGap && (
                        <p className="flex items-center gap-1.5 text-xs text-warning">
                            <Icon icon={AlertCircle} size="sm" /> Este canal necesita texto de contrato antes de guardar.
                        </p>
                    )}
                    <DocumentEditor value={text} onChange={onTextChange} shortcodes={shortcodes} />
                </div>
            )}

            {/* Guarantee preview */}
            {needsGuarantee && <GuaranteePreview />}
        </div>
    )
}
