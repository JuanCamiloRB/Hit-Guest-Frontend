"use client"

import { isCredentialsRejectedError } from "@/lib/credentials-rejection"
import { Button } from "@/components/ui/button"
import { useEffect, useState } from "react"
import { FileText } from "lucide-react"
import { Icon } from "@/components/ui/icon"
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from "@/components/ui/dialog"
import { StatusPill, type StatusTone } from "@/components/ui/status-pill"
import { API_BASE } from "@/lib/config"
import { automationService } from "@/features/properties/services/automation-service"
import type {
    AutomationUsageRecord,
    UsageRecordStatus,
} from "@/features/properties/types/automation"
import { ABANDONED_META, formatRunDate, isAbandonedTimeout, recordFailureText, TRIGGERED_BY_LABELS } from "./automation-status-meta"
import { CHANNEL_LABEL } from "@/features/properties/lib/checkin-link-delivery"
import { SKIPPED_REASON_COPY } from "../../lib/skipped-reasons"
import { LoadingState } from "@/components/ui/loading-state"
import { FeedbackBanner } from "@/components/ui/feedback-banner"
import { EmptyState } from "@/components/ui/empty-state"

interface AutomationHistoryModalProps {
    reservationUuid: string
    /** Automation to filter records by (null closes the modal). */
    automation: { uuid: string; name: string } | null
    onClose: () => void
}

/**
 * El estado se pinta con `StatusPill`, no con verdes y rojos propios: es la
 * misma escala que usa la tarjeta desde la que se abre este modal, y con dos
 * paletas distintas el mismo "OK" se leía como dos cosas. De paso, los tonos
 * son tokens, así que el modal sigue el tema claro/oscuro en vez de quedar con
 * texto slate ilegible sobre fondo oscuro.
 */
const RECORD_STATUS_META: Record<UsageRecordStatus, { label: string; tone: StatusTone }> = {
    completed: { label: "OK", tone: "success" },
    failed: { label: "Fallido", tone: "danger" },
    pending: { label: "Procesando", tone: "warning" },
}

/** La pastilla de un registro. Cerrado por abandono (nota backend 2026-12-08): no es un fallo. */
export function recordStatusMeta(record: Pick<AutomationUsageRecord, "status" | "lastError">): { label: string; tone: StatusTone } {
    if (record.status === "failed" && isAbandonedTimeout(record.lastError)) return ABANDONED_META
    return RECORD_STATUS_META[record.status]
}

/** Lo que respondió (o no) la carga de UNA automatización concreta. */
interface HistoryResult {
    forUuid: string
    records: AutomationUsageRecord[]
    error: string | null
}

export function AutomationHistoryModal({ reservationUuid, automation, onClose }: AutomationHistoryModalProps) {
    // Un solo estado, con el uuid al que pertenece. `isLoading` y `error` se
    // DERIVAN de compararlo con la automatización abierta — mismo patrón de
    // request-key que ContractRoutingSection — así el efecto no necesita ningún
    // setState síncrono para "resetear" (la regla `set-state-in-effect` del repo).
    const [result, setResult] = useState<HistoryResult | null>(null)

    const isOpen = automation !== null
    const current = automation && result?.forUuid === automation.uuid ? result : null
    const isLoading = isOpen && current === null
    const records = current?.records ?? []
    const error = current?.error ?? null

    useEffect(() => {
        if (!automation) return
        let mounted = true
        const { uuid } = automation
        automationService
            .listUsageRecords(reservationUuid, uuid)
            .then(all => {
                if (!mounted) return
                // Backend filters by automationUuid; keep a client guard, and cap at
                // the 10 most recent (records arrive newest-first) per the API spec.
                const forAutomation = all.filter(r => r.automationUuid === uuid)
                setResult({ forUuid: uuid, records: forAutomation.slice(0, 10), error: null })
            })
            .catch((e: unknown) => {
                if (!mounted) return
                const message = e instanceof Error && e.message ? e.message : "No se pudo cargar el historial"
                setResult({ forUuid: uuid, records: [], error: message })
            })
        return () => { mounted = false }
    }, [automation, reservationUuid])

    return (
        <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose() }}>
            {/* `sm:max-w-2xl` lleva la variante a propósito: `DialogContent` ya trae
                `sm:max-w-lg`, y una `max-w-2xl` sin variante nunca le gana en ≥640px
                — el diálogo se quedaba en 512px y la tabla se desbordaba. */}
            <DialogContent className="w-[95vw] sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>Historial de ejecuciones</DialogTitle>
                    <DialogDescription>{automation?.name}</DialogDescription>
                </DialogHeader>

                {isLoading ? (
                    <LoadingState rows={3} label="Cargando historial…" />
                ) : error ? (
                    <FeedbackBanner tone="danger" mode="blocking">{error}</FeedbackBanner>
                ) : records.length === 0 ? (
                    <EmptyState title="Aún no hay ejecuciones registradas para esta automatización." className="py-8" />
                ) : (
                    /* Una lista, no una tabla. Con seis columnas —dos de ellas un id
                       crudo y un detalle casi siempre vacío— no había ancho de
                       diálogo que alcanzara: el badge del contrato se partía en tres
                       líneas y aparecía una barra horizontal. Apilado, el contenido
                       nunca excede el ancho, así que el desborde deja de existir en
                       vez de quedar detrás de un scroll. */
                    <ul className="max-h-[60vh] space-y-2 overflow-y-auto">
                        {records.map(rec => (
                            <HistoryRow key={rec.id} record={rec} reservationUuid={reservationUuid} />
                        ))}
                    </ul>
                )}
            </DialogContent>
        </Dialog>
    )
}


/**
 * La línea de detalle de un registro del historial.
 *
 * Nota backend 2026-11-11: una ejecución en pausa por credenciales rechazadas
 * trae el código en `lastError` (`pending` o `failed`) y el texto del proveedor
 * en `responsePayload.provider_message`. Una completada conserva su detalle
 * aunque arrastre el código.
 *
 * Nota backend 2026-12-18: el texto del fallo es `displayMessage`, tal cual
 * (`recordFailureText`). Lo que dijo el proveedor o el Ministerio se agrega
 * solo si ese texto no lo trae ya.
 */
export function recordDetail(
    record: Pick<AutomationUsageRecord, "status" | "lastError" | "responsePayload">
        & Partial<Pick<AutomationUsageRecord, "displayMessage">>,
): string {
    if (record.status !== "completed" && isCredentialsRejectedError(record.lastError)) {
        return withQuote(recordFailureText(record), "Mensaje del proveedor", record.responsePayload?.provider_message)
    }
    if (record.status === "failed") {
        // `tra_data_rejected` (nota backend 2026-12-17): lo que hay que corregir
        // lo dice el Ministerio; el normalizador ya lo dejó legible y acotado.
        return withQuote(recordFailureText(record) || "Error", "Respuesta del Ministerio", record.responsePayload?.ministry_message)
    }
    // Nota backend 2026-12-20: un registro que no falló también puede traer su
    // texto, p. ej. «Se devolvió el cobro: el huésped rechazó firmar el contrato.»
    return record.displayMessage || describePayload(record.responsePayload)
}

/** Agrega `label: quote` al texto, salvo que la cita falte o el texto ya la traiga. */
function withQuote(text: string | null, label: string, quote: unknown): string {
    const cited = typeof quote === "string" ? quote.trim() : ""
    if (!cited || text?.includes(cited)) return text ?? ""
    return [text, `${label}: ${cited}`].filter(Boolean).join(" ")
}

function HistoryRow({
    record,
    reservationUuid,
}: {
    record: AutomationUsageRecord
    reservationUuid: string
}) {
    const meta = recordStatusMeta(record)
    const detail = recordDetail(record)
    const trigger = record.triggeredBy
        ? (TRIGGERED_BY_LABELS[record.triggeredBy] ?? record.triggeredBy)
        : "—"
    // §13.6: WhatsApp y OTA comparten automatización y provider; sin el canal,
    // un cobro de uno y otro se ven idénticos en el historial.
    // Nota backend 2026-12-20: con qué proveedor se cobró. Un contrato de TuFirma
    // corre dentro de «HitGuest Signature», el nombre del encabezado.
    const origin = [trigger, record.channel ? CHANNEL_LABEL[record.channel] : null, record.providerName]
        .filter(Boolean)
        .join(" · ")
    const charge = chargeLabel(record)

    return (
        <li className="rounded-xl border border-rule p-3">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
                <div className="flex items-center gap-2 text-xs text-ink-3">
                    <span>{formatRunDate(record.createdAt)}</span>
                    <span className="font-mono text-ink-4">#{record.id}</span>
                </div>
            </div>

            <p className="mt-2 text-xs text-ink-2">
                {origin} <span className="text-ink-4">·</span> {charge}
            </p>

            {/* El detalle es "—" en casi toda ejecución: como columna dejaba un
                hueco permanente, como línea simplemente no se dibuja. */}
            {detail !== "—" && (
                <p className="mt-1 text-xs break-words text-ink-2">{detail}</p>
            )}

            {record.responsePayload?.pdf_path != null && (
                <Button asChild variant="outline" size="sm">
                    <a
                        href={`${API_BASE}/checkin/${reservationUuid}/contract/signed`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2 w-fit"
                    >
                        <Icon icon={FileText} size="sm" /> Ver contrato firmado
                    </a>
                </Button>
            )}
        </li>
    )
}

/**
 * Etiqueta de cobro de una ejecución. Un registro OMITIDO nunca se cobra
 * (contrato: todos los `skipped` llegan sin cargo), así que `skipped: true`
 * manda sobre `billable` — sin esto, un `completed + billable + skipped`
 * mostraba «Facturable» y «No se envió» a la vez. Es la misma regla con la
 * que el tablero de consumo lo excluye de la suma.
 *
 * Un provider facturable con tarifa 0 (WhatsApp mientras Finanzas no la fije,
 * contrato 2026-09-19 §9) no puede leerse como «0.0000», que parece un error.
 */
/**
 * Qué se cobra por un registro. `billable` significa «se cobraría si se
 * completa», no «se cobró» (nota backend 2026-12-08): solo una ejecución
 * `completed` se cobra, el mismo criterio que el tablero de consumo
 * (`consumption-service`). Un fallido o abandonado no costó nada.
 */
export function chargeLabel(
    record: Pick<AutomationUsageRecord, "status" | "billable" | "unitCost" | "responsePayload">,
): string {
    if (record.responsePayload?.skipped === true || !record.billable || record.status === "failed") return "Sin cargo"
    const unitCost = record.unitCost != null ? Number(record.unitCost) : null
    if (unitCost === 0) return "Facturable · sin costo por ahora"
    const cost = record.unitCost != null ? ` · ${record.unitCost}` : ""
    return record.status === "pending" ? `Se cobra si se completa${cost}` : `Facturable${cost}`
}

export { SKIPPED_REASON_COPY } from "../../lib/skipped-reasons"

/**
 * Resumen cerrado para el PM. `responsePayload` es un detalle crudo de soporte:
 * nunca se enumeran claves/valores arbitrarios ni se hace JSON.stringify.
 */
export function describePayload(payload: Record<string, unknown> | null): string {
    if (!payload || typeof payload !== "object") return "—"
    if (payload.skipped === true) {
        const reason = typeof payload.reason === "string" ? payload.reason : ""
        return Object.hasOwn(SKIPPED_REASON_COPY, reason) ? SKIPPED_REASON_COPY[reason] : "La ejecución fue omitida."
    }
    return "—"
}
