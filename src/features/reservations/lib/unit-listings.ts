/**
 * Las habitaciones de una reserva (nota backend 2026-12-07 §4, plan
 * `20261207_alojamiento-por-habitacion-kunaspms`).
 *
 * `unitListings` siempre viene, con la habitación principal primero (la misma
 * de `listing`). Más de un elemento = reserva de varias habitaciones: se
 * muestran todas en el detalle y, en la lista, la principal y cuántas más.
 * `extra.unitListingIds` y `extra.smartlockUnits` ya no vienen (eran internos).
 */

import type { UnitListing } from "@/types"

export type { UnitListing }

/** `[]` = la respuesta no trajo la lista (backend anterior): se usa solo `listing`. */
export function readUnitListings(raw: unknown): UnitListing[] {
    if (!raw || typeof raw !== "object") return []
    const record = raw as Record<string, unknown>
    const list = record.unitListings ?? record.unit_listings
    if (!Array.isArray(list)) return []
    const seen = new Set<string>()
    return list.flatMap((item): UnitListing[] => {
        if (!item || typeof item !== "object") return []
        const entry = item as Record<string, unknown>
        const uuid = typeof entry.uuid === "string" ? entry.uuid.trim() : ""
        if (!uuid || seen.has(uuid)) return []
        seen.add(uuid)
        const name = typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : "Alojamiento"
        return [{ uuid, name }]
    })
}

/** «+1 habitación» / «+2 habitaciones»; `null` con una sola. */
export function extraRoomsLabel(units: readonly UnitListing[] | undefined): string | null {
    const extra = (units?.length ?? 0) - 1
    if (extra < 1) return null
    return `+${extra} ${extra === 1 ? "habitación" : "habitaciones"}`
}

/** «2 habitaciones»; `null` con una sola. Los nombres van aparte, en un renglón que no se trunca. */
export function roomsCountLabel(units: readonly UnitListing[] | undefined): string | null {
    if (!units || units.length < 2) return null
    return `${units.length} habitaciones`
}
