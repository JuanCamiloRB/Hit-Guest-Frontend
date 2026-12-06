/**
 * Si al guardar la reserva salió el link de check-in al email nuevo (nota de
 * backend 2026-12-03, plan `20261203_put-reserva-devuelve-envio-link`).
 *
 * `PUT /reservations/{uuid}` trae dos campos AL LADO de `data` (no adentro):
 * `checkinLinkSentTo` (la dirección, si salió) y `checkinLinkSkipReason` (por
 * qué no salió). Siempre vienen, aunque sea en `null`; los dos en `null` = el
 * PUT no tocó el link y no se dice nada.
 *
 * No se usa `data.extra.checkinLinkSentTo`: es la última dirección a la que
 * salió el correo, la escribe el envío en segundo plano y en la respuesta del
 * PUT todavía puede ser la anterior. «Se envió» = quedó en cola, solo por
 * correo y sin costo.
 */

export type SaveCheckinLinkOutcome =
    | { kind: "sent"; to: string; message: string }
    | { kind: "scheduled"; message: string }
    | { kind: "skipped"; reason: string; message: string }

const NOT_SENT = "No se envió el link de check-in"

/** Motivos documentados. Uno desconocido cae al genérico: nunca el código crudo. */
const SKIP_REASON_COPY: Readonly<Record<string, string>> = {
    CHECKIN_NOT_ALLOWED: "la reserva ya no admite check-in",
    CHECKIN_COMPLETED: "el check-in ya está completo",
    STAY_ENDED: "la estadía ya terminó",
    PROPERTY_INACTIVE: "la propiedad está inactiva",
    LISTING_INACTIVE: "el alojamiento está inactivo",
    LINK_DELIVERY_NOT_CONFIGURED: "la propiedad no tiene configurado el envío del link",
}

/**
 * `SCHEDULED` no es un fallo: la regla «X días antes» lo enviará en su fecha.
 * La respuesta no trae los días y el front no conoce la regla: no se inventa
 * el número.
 */
export const SCHEDULED_COPY = "El link de check-in saldrá automáticamente antes de la llegada, según la regla de envío de la propiedad."

function readText(value: unknown): string | null {
    return typeof value === "string" && value.trim() !== "" ? value.trim() : null
}

/** Lee el cuerpo COMPLETO del PUT (sin desenvolver `data`). `null` = no hay nada que decir. */
export function readSaveCheckinLink(body: unknown): SaveCheckinLinkOutcome | null {
    if (!body || typeof body !== "object") return null
    const record = body as Record<string, unknown>
    const to = readText(record.checkinLinkSentTo ?? record.checkin_link_sent_to)
    if (to) return { kind: "sent", to, message: `Se envió el link de check-in a ${to}.` }

    const reason = readText(record.checkinLinkSkipReason ?? record.checkin_link_skip_reason)
    if (!reason) return null
    if (reason === "SCHEDULED") return { kind: "scheduled", message: SCHEDULED_COPY }
    const why = Object.hasOwn(SKIP_REASON_COPY, reason) ? SKIP_REASON_COPY[reason] : null
    return { kind: "skipped", reason, message: why ? `${NOT_SENT}: ${why}.` : `${NOT_SENT} al nuevo email.` }
}
