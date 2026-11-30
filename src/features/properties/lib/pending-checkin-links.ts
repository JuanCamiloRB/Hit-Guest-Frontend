/**
 * Propiedad importada inactiva y envío masivo de links pendientes (contrato
 * 2026-11-28, plan de backend `20261128_onboarding-propiedad-importada-inactiva`).
 *
 * - `linkDeliveryConfigured` (en `PropertyResource`, index y show): `false` =
 *   propiedad importada nueva SIN «Check-in Link Delivery» activa. Con eso no
 *   sale ningún link por ningún canal, ni siquiera email.
 * - `GET  /properties/{uuid}/pending-checkin-links` → resumen.
 * - `POST /properties/{uuid}/send-pending-checkin-links` → 202, idempotente.
 *
 * Todo lo que llega por la red se lee como `unknown`. Las cifras que deciden si
 * se ofrece el envío cierran en «no se sabe» (`null`): nunca se ofrece un envío
 * cobrado a partir de un número que no vino.
 */

export const LINK_DELIVERY_NOT_CONFIGURED = "LINK_DELIVERY_NOT_CONFIGURED"

/**
 * `true` / `false` solo si el backend lo afirma con un booleano. Cualquier otra
 * cosa (backend viejo sin la clave, un valor raro) es `null` = «no se sabe»:
 * quien lo use se comporta como hasta ahora (email por defecto) y no muestra el
 * aviso, porque el contrato dice que solo las importadas nuevas llegan en `false`.
 */
export function readLinkDeliveryConfigured(raw: unknown): boolean | null {
    if (!raw || typeof raw !== "object") return null
    const record = raw as Record<string, unknown>
    const value = record.linkDeliveryConfigured ?? record.link_delivery_configured
    return typeof value === "boolean" ? value : null
}

/**
 * El dato del backend vale hasta que el PM activa el envío en esta misma
 * pantalla: la definición del contrato es «sin una "Check-in Link Delivery"
 * activa», así que una fila activa lo resuelve sin esperar a releer la propiedad.
 */
export function effectiveLinkDeliveryConfigured(
    fromProperty: boolean | null,
    deliveryAutomationActive: boolean,
): boolean | null {
    if (deliveryAutomationActive) return true
    return fromProperty
}

export interface PendingCheckinLinksSummary {
    /** Reservas que siguen esperando su link. */
    pending: number
    /** Las que un envío alcanzaría (email, o un canal cobrado que llega sin él). */
    reachable: number
    /** El resto: sin email y sin otro canal. */
    unreachable: number
    /** `null` = el resumen no lo trajo: el botón no se ofrece. */
    linkDeliveryConfigured: boolean | null
}

function readCount(value: unknown): number | null {
    return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null
}

/**
 * Acepta el sobre `{data: {...}}` o el objeto suelto (el `apiClient` desenvuelve
 * `data`). Sin las tres cifras enteras no hay resumen: `null`.
 */
export function readPendingCheckinLinks(raw: unknown): PendingCheckinLinksSummary | null {
    if (!raw || typeof raw !== "object") return null
    const outer = raw as Record<string, unknown>
    const body = outer.data && typeof outer.data === "object" && !Array.isArray(outer.data)
        ? (outer.data as Record<string, unknown>)
        : outer
    const pending = readCount(body.pending)
    const reachable = readCount(body.reachable)
    const unreachable = readCount(body.unreachable)
    if (pending === null || reachable === null || unreachable === null) return null
    return { pending, reachable, unreachable, linkDeliveryConfigured: readLinkDeliveryConfigured(body) }
}

/** Regla del contrato: solo con `reachable > 0` y la confirmación explícita del propio resumen. */
export function canSendPendingLinks(summary: PendingCheckinLinksSummary | null): boolean {
    return summary !== null && summary.reachable > 0 && summary.linkDeliveryConfigured === true
}

export interface PendingLinksDispatch {
    /** Texto del backend (traducido por `X-Locale`), tal cual; `null` si no vino. */
    message: string | null
    dispatched: number | null
    unreachable: number | null
}

/** Lee la respuesta 202 completa (`{message, data: {dispatched, unreachable}}`). */
export function readPendingLinksDispatch(raw: unknown): PendingLinksDispatch {
    const body = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
    const data = body.data && typeof body.data === "object" ? (body.data as Record<string, unknown>) : body
    const message = typeof body.message === "string" && body.message.trim() !== "" ? body.message : null
    return { message, dispatched: readCount(data.dispatched), unreachable: readCount(data.unreachable) }
}

/** 422 `LINK_DELIVERY_NOT_CONFIGURED`, por `code` (nunca por el texto, que llega traducido). */
export function isLinkDeliveryNotConfigured(error: unknown): boolean {
    if (typeof error !== "object" || error === null) return false
    const candidate = error as { status?: unknown; code?: unknown }
    return candidate.status === 422 && candidate.code === LINK_DELIVERY_NOT_CONFIGURED
}

export function reservationsLabel(count: number): string {
    return count === 1 ? "1 reserva" : `${count} reservas`
}
