import type { CheckinUserField } from "../types/checkin"

/**
 * Ciudad de residencia para TRA (nota backend 2026-12-17).
 *
 * El backend la pide como campo dinámico (`user_fields` con clave
 * `city_of_residence`) y la pre-llena en `prefilledData.cityOfResidence`, que
 * es la clave del campo FIJO del formulario (`form.cityOfResidence`, enviado
 * como `profile.cityOfResidence`). Si llegan las dos, gana `profile`.
 *
 * Sin esto el huésped recurrente veía el campo vacío (el pre-llenado iba al
 * campo fijo, oculto) y, si lo corregía, `profile` mandaba la ciudad VIEJA al
 * Ministerio. Por eso hay UN valor escrito en los dos sitios: lo que el
 * huésped ve y edita es exactamente lo que viaja en `profile` y en `extra`.
 */
const CITY_OF_RESIDENCE_KEYS = new Set(["city_of_residence", "cityOfResidence"])

export function isCityOfResidenceKey(key: string): boolean {
    return CITY_OF_RESIDENCE_KEYS.has(key)
}

/** El campo dinámico de ciudad de residencia, si el schema lo declara. */
export function findCityOfResidenceField(
    fields: readonly CheckinUserField[] | undefined,
): CheckinUserField | undefined {
    return fields?.find((f) => isCityOfResidenceKey(f.key))
}

interface CityOfResidenceSlots {
    cityOfResidence?: string
    dynamicExtra?: Record<string, string | number>
}

/**
 * Deja los dos lugares con el mismo valor. Lo que el huésped ya escribió en el
 * campo dinámico manda (p. ej. al volver a montar la pantalla); si está vacío,
 * se toma el pre-llenado del campo fijo. Sin campo dinámico no cambia nada.
 */
export function syncCityOfResidence<T extends CityOfResidenceSlots>(
    form: T,
    fields: readonly CheckinUserField[] | undefined,
): T {
    const field = findCityOfResidenceField(fields)
    if (!field) return form
    const typed = form.dynamicExtra?.[field.key]
    const typedText = typed == null ? "" : String(typed)
    const value = typedText.trim() !== "" ? typedText : (form.cityOfResidence ?? "")
    // Nada que copiar: no se agrega un `extra.city_of_residence` vacío.
    if (value.trim() === "") return form
    return {
        ...form,
        cityOfResidence: value,
        dynamicExtra: { ...(form.dynamicExtra ?? {}), [field.key]: value },
    }
}
