/**
 * Cerraduras de TTLock en `parameters.locks` (nota backend 2026-12-07 §3).
 *
 * Cada cerradura es `{ lock_id, name, type }`, y el backend ahora la valida en
 * `PATCH /property-automations/{uuid}/configure` y en los overrides: `lock_id`
 * es un ENTERO ≥ 1. El formulario la escribe en un `<input type="text">`, así
 * que llegaba como `"123456"`. Se convierte aquí, en el borde del servicio, una
 * sola vez para la propiedad y para el override.
 *
 * Solo se convierte un texto de dígitos. Cualquier otra cosa («12a», «-3», «»)
 * viaja tal cual y el 422 del backend dice qué está mal: el front no corrige
 * en silencio un dato que el PM escribió.
 */
export function withIntegerLockIds<T extends { parameters?: Record<string, unknown> | null }>(payload: T): T {
    const locks = payload.parameters?.locks
    if (!Array.isArray(locks)) return payload
    return {
        ...payload,
        parameters: {
            ...payload.parameters,
            locks: locks.map((lock) => {
                if (!lock || typeof lock !== "object") return lock
                const id = (lock as Record<string, unknown>).lock_id
                // Solo si `Number` lo representa exacto: un id de más de 15 dígitos se
                // redondearía y viajaría OTRO id. Ese viaja como texto y el 422 lo dice.
                return typeof id === "string" && /^\s*\d+\s*$/.test(id) && Number.isSafeInteger(Number(id.trim()))
                    ? { ...lock, lock_id: Number(id.trim()) }
                    : lock
            }),
        },
    }
}

/**
 * Las cerraduras de un override SE SUMAN a las de la propiedad (antes las
 * reemplazaban y el huésped se quedaba sin la puerta del edificio). Las de la
 * propiedad son las puertas comunes; las del override, las de la habitación.
 */
export const OVERRIDE_LOCKS_LABEL = "Cerraduras adicionales de este alojamiento"
export const OVERRIDE_LOCKS_HINT = "Se suman a las cerraduras comunes de la propiedad (edificio y zonas comunes). Aquí van las de esta habitación."
