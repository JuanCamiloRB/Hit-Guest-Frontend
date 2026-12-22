/**
 * Contratos de TuFirma sin firma — nota backend 2026-12-20 (plan
 * `20261220_contratos-tufirma-sin-firma-seguimiento`).
 *
 * `GET /reservations/{uuid}` trae `data.contractSignature` (null sin contrato)
 * y `data.statusReason`. Los textos llegan listos en el idioma del request: en
 * pantalla va el `message`/`statusMessage`; los `code` y `status` son para la
 * lógica. Sin React ni fetch: el lector y las etiquetas de estado.
 */

export type ContractSignatureStatus = "pending" | "completed" | "rejected" | "cancelled"

export interface ContractSignature {
    /** `tufirma` o `hitguest`; `null` si llega otro valor. */
    provider: "tufirma" | "hitguest" | null
    /** `null` si llega un estado que el front no conoce. */
    status: ContractSignatureStatus | null
    statusMessage: string | null
    requestedAt: string | null
    signedAt: string | null
    cancelledAt: string | null
    /** Recordatorios automáticos ya enviados. */
    remindersSent: number
    lastReminderAt: string | null
    /** `null` = no queda ningún recordatorio automático. */
    nextReminderAt: string | null
    /** Cuándo se le avisó al dueño de la cuenta por correo. */
    pmNotifiedAt: string | null
    /** El correo al que TuFirma pidió la firma. */
    signerEmail: string | null
    /**
     * Solo un `true` explícito habilita el botón: el reenvío de un contrato
     * rechazado se cobra, así que ante la duda no se ofrece.
     */
    canResend: boolean
    resendBlockedMessage: string | null
}

export interface ReservationStatusReason {
    code: string
    message: string
}

const STATUSES: ReadonlySet<string> = new Set<ContractSignatureStatus>(["pending", "completed", "rejected", "cancelled"])

function record(value: unknown): Record<string, unknown> | null {
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function text(value: unknown): string | null {
    return typeof value === "string" && value.trim() !== "" ? value.trim() : null
}

function pick(raw: Record<string, unknown>, camel: string, snake: string): unknown {
    return raw[camel] ?? raw[snake]
}

/** `data.contractSignature` de la reserva; `null` si no hay contrato o no es un objeto. */
export function readContractSignature(value: unknown): ContractSignature | null {
    const raw = record(value)
    if (!raw) return null
    const provider = pick(raw, "provider", "provider")
    const status = pick(raw, "status", "status")
    const reminders = Number(pick(raw, "remindersSent", "reminders_sent"))
    return {
        provider: provider === "tufirma" || provider === "hitguest" ? provider : null,
        status: typeof status === "string" && STATUSES.has(status) ? status as ContractSignatureStatus : null,
        statusMessage: text(pick(raw, "statusMessage", "status_message")),
        requestedAt: text(pick(raw, "requestedAt", "requested_at")),
        signedAt: text(pick(raw, "signedAt", "signed_at")),
        cancelledAt: text(pick(raw, "cancelledAt", "cancelled_at")),
        remindersSent: Number.isInteger(reminders) && reminders > 0 ? reminders : 0,
        lastReminderAt: text(pick(raw, "lastReminderAt", "last_reminder_at")),
        nextReminderAt: text(pick(raw, "nextReminderAt", "next_reminder_at")),
        pmNotifiedAt: text(pick(raw, "pmNotifiedAt", "pm_notified_at")),
        signerEmail: text(pick(raw, "signerEmail", "signer_email")),
        canResend: pick(raw, "canResend", "can_resend") === true,
        resendBlockedMessage: text(pick(raw, "resendBlockedMessage", "resend_blocked_message")),
    }
}

/** `data.statusReason` de la reserva; sin `message` legible no hay nada que mostrar. */
export function readStatusReason(value: unknown): ReservationStatusReason | null {
    const raw = record(value)
    const message = text(raw?.message)
    if (!raw || !message) return null
    return { code: text(raw.code) ?? "", message }
}

export const CONTRACT_STATUS_META: Record<ContractSignatureStatus, { label: string; tone: "success" | "warning" | "danger" | "idle" }> = {
    pending: { label: "Esperando firma", tone: "warning" },
    completed: { label: "Firmado", tone: "success" },
    rejected: { label: "Rechazado", tone: "danger" },
    cancelled: { label: "Cancelado", tone: "idle" },
}

export const CONTRACT_PROVIDER_LABEL: Record<"tufirma" | "hitguest", string> = {
    tufirma: "Firma con TuFirma",
    hitguest: "Firma en el portal de HIT Guest",
}

/** Códigos del 422 de `POST /reservations/{uuid}/contract/resend` que el diálogo trata aparte. */
export const CONTRACT_NO_SIGNER_EMAIL = "CONTRACT_NO_SIGNER_EMAIL"
