import type { ExternalPmsId } from "../types"
import { parseAmountText } from "@/lib/amount-text"
import type { ListingApiPayload } from "../services/listings-service"
import { toExternalPmsIdsPayload } from "./external-pms-ids"

export interface ListingDraft {
    name?: string | null
    internalName?: string | null
    roomTypeId?: string | number | null
    description?: string | null
    thumbnailUrl?: string | null
    contactName?: string | null
    contactEmail?: string | null
    contactPhone?: string | null
    isActive?: boolean
    price?: string | number | null
    externalPmsIds?: ExternalPmsId[]
    extra?: Record<string, unknown> & {
        inheritWifi?: boolean
        inheritSchedule?: boolean
        inheritPolicies?: boolean
        inheritAmenities?: boolean
        amenities?: unknown
        wifiDetails?: unknown
        checkIn?: unknown
        checkOut?: unknown
        cancellationPolicy?: unknown
        lockId?: unknown
        lockName?: unknown
    }
}

/**
 * La cerradura de la habitación (`extra.lockId` + `extra.lockName`, nota
 * backend 2026-12-07 §2). `lockId` es el id numérico de TTLock (entero ≥ 1) y
 * `lockName` es opcional (sin él, el backend usa el nombre del alojamiento).
 *
 * - Clave ausente o `null` (lo que trae el GET sin cerradura) = no viaja nada:
 *   un guardado que no toca la cerradura no la menciona.
 * - Texto vacío = el PM vació el campo: viaja `null`. ⚠️ Sin verificar
 *   si el PUT mezcla o reemplaza `extra`; con `null` el borrado vale en los dos
 *   casos, y si el backend no aceptara `null` respondería un 422 visible en vez
 *   de dejar la cerradura vieja en silencio.
 * - Un texto que no es un entero viaja tal cual: la validación del formulario
 *   lo frena antes y, si no, el 422 del backend lo dice.
 */
/** Un entero de dígitos que `Number` representa sin redondear (un id de más de 15 dígitos cambiaría). */
export function isSafeLockId(text: string): boolean {
    return /^\d+$/.test(text) && Number.isSafeInteger(Number(text))
}

function applyRoomLock(extra: Record<string, unknown>): void {
    const raw = extra.lockId
    if (raw === undefined || raw === null) {
        delete extra.lockId
        delete extra.lockName
        return
    }
    const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : ""
    if (!text) {
        extra.lockId = null
        extra.lockName = null
        return
    }
    extra.lockId = isSafeLockId(text) ? Number(text) : text
    if ("lockName" in extra) {
        const name = typeof extra.lockName === "string" ? extra.lockName.trim() : ""
        extra.lockName = name || null
    }
}

/**
 * `extra.amenities` se ESCRIBE con ids (`[46, 47]`) pero el GET las devuelve
 * enriquecidas (`[{id: 46, name: "WiFi"}]`) — round-trip asimétrico (reporte de
 * backend, 2026-09-06: re-enviar lo leído mandaba los objetos). Esta frontera
 * acepta las tres formas que circulan y siempre emite ids numéricos.
 */
export function toAmenityIds(raw: unknown): number[] {
    if (!Array.isArray(raw)) return []
    const ids: number[] = []
    for (const item of raw) {
        const candidate =
            typeof item === "object" && item !== null
                ? Number((item as { id?: unknown }).id)
                : Number(item)
        if (Number.isInteger(candidate) && candidate > 0 && !ids.includes(candidate)) {
            ids.push(candidate)
        }
    }
    return ids
}

const optionalText = (value: string | null | undefined): string | undefined => {
    const normalized = String(value ?? "").trim()
    return normalized || undefined
}

/**
 * Converts the UI draft into the canonical camelCase `/listings` payload.
 * Compatibility aliases stay inside `listingsService`; components should not
 * each reimplement inheritance, trimming and price placement.
 */
export function toListingPayload(propertyUuid: string, draft: ListingDraft): ListingApiPayload {
    const {
        inheritWifi = true,
        inheritSchedule = true,
        inheritPolicies = true,
        inheritAmenities = true,
        amenities,
        wifiDetails,
        checkIn,
        checkOut,
        cancellationPolicy,
        ...persistedExtra
    } = draft.extra ?? {}

    if (!inheritWifi) persistedExtra.wifiDetails = wifiDetails
    if (!inheritSchedule) {
        persistedExtra.checkIn = checkIn
        persistedExtra.checkOut = checkOut
    }
    if (!inheritPolicies) persistedExtra.cancellationPolicy = cancellationPolicy
    // Siempre ids al escribir, venga lo que venga del GET o del formulario.
    if (!inheritAmenities) persistedExtra.amenities = toAmenityIds(amenities)

    // Texto del formulario («650.000») o número ya guardado: mismo criterio de
    // separadores que la reserva (`lib/amount-text`); lo ilegible sigue siendo 0.
    const price = typeof draft.price === "number" ? draft.price : parseAmountText(String(draft.price ?? ""))
    persistedExtra.startPrice = price !== null && Number.isFinite(price) ? price : 0
    applyRoomLock(persistedExtra)

    return {
        propertyUuid,
        name: String(draft.name ?? "").trim(),
        internalName: optionalText(draft.internalName),
        roomTypeId: Number(draft.roomTypeId),
        description: optionalText(draft.description),
        thumbnailUrl: optionalText(draft.thumbnailUrl),
        contactName: optionalText(draft.contactName),
        contactEmail: optionalText(draft.contactEmail),
        contactPhone: optionalText(draft.contactPhone),
        statusRecordId: draft.isActive === false ? 7 : 6,
        extra: persistedExtra,
        // Contrato 2026-08-23: `[]` borra todas las filas; la clave omitida no
        // toca nada. El caller decide si la sección se editó (dirty-gating) y lo
        // expresa dejando `externalPmsIds` en `undefined` para omitirla.
        ...(draft.externalPmsIds !== undefined
            ? { externalPmsIds: toExternalPmsIdsPayload(draft.externalPmsIds) }
            : {}),
    }
}
