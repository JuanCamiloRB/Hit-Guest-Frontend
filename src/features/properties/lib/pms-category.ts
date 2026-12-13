/**
 * La categoría del PMS de un alojamiento (nota backend 2026-12-07 §1).
 *
 * Desde la división de KunasPMS, cada habitación física es su propio
 * alojamiento y la categoría («Suite Junior», que agrupa 303, 304, 305…) queda
 * como dato de SOLO LECTURA en la raíz: `pmsCategory: { externalId, name }`.
 * Es `null` si el alojamiento no es una habitación de un PMS (manual, Calry,
 * iCal) o si todavía no se migró. La API no filtra por categoría: se agrupa en
 * el cliente por `externalId`.
 *
 * No se escribe nunca: `extra.pmsRoomType` se ignora en el backend.
 */

export interface PmsCategory {
    externalId: string
    /** `null` = vino sin nombre: se muestra el id, nunca un nombre inventado. */
    name: string | null
}

function readText(value: unknown): string | null {
    if (typeof value === "number" && Number.isFinite(value)) return String(value)
    return typeof value === "string" && value.trim() !== "" ? value.trim() : null
}

export function readPmsCategory(raw: unknown): PmsCategory | null {
    if (!raw || typeof raw !== "object") return null
    const record = raw as Record<string, unknown>
    const category = record.pmsCategory ?? record.pms_category
    if (!category || typeof category !== "object") return null
    const entry = category as Record<string, unknown>
    const externalId = readText(entry.externalId ?? entry.external_id)
    if (!externalId) return null
    return { externalId, name: readText(entry.name) }
}

/** «Suite Junior», o «Categoría 33017» si vino sin nombre. */
export function pmsCategoryLabel(category: PmsCategory): string {
    return category.name ?? `Categoría ${category.externalId}`
}
