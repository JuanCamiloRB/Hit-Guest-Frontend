/**
 * `tra_data_rejected` (nota backend 2026-12-17): el Ministerio respondió 400 a
 * los datos de un huésped. El código llega en `response_payload.error` y el
 * texto del Ministerio en
 * `response_payload.job_response.{primary,secondary}_guest_error.http_body`,
 * p. ej. `{"cuidad_residencia":["Este campo no puede ser nulo."]}`.
 *
 * El PM necesita ese texto para saber qué corregir, pero es un cuerpo HTTP
 * ajeno que va a la pantalla. Por eso se aceptan solo dos formas: errores por
 * campo (`{campo: [mensajes]}` → «campo: mensaje») o un texto plano corto.
 * Cualquier otra cosa (HTML, objetos anidados) no se muestra.
 */
export const TRA_DATA_REJECTED = "tra_data_rejected"

const MAX_LENGTH = 300

function asRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === "object" && !Array.isArray(value)
        ? value as Record<string, unknown>
        : null
}

function fieldErrors(body: Record<string, unknown>): string | null {
    const parts: string[] = []
    for (const [field, value] of Object.entries(body)) {
        const messages = (Array.isArray(value) ? value : [value])
            .filter((m): m is string => typeof m === "string" && m.trim() !== "")
            .map((m) => m.trim())
        if (messages.length > 0) parts.push(`${field}: ${messages.join(" ")}`)
    }
    return parts.length > 0 ? parts.join(" · ") : null
}

function readBody(body: unknown): string | null {
    const record = asRecord(body)
    if (record) return fieldErrors(record)
    if (typeof body !== "string") return null
    const text = body.trim()
    if (text === "") return null
    try {
        const parsed: unknown = JSON.parse(text)
        if (typeof parsed === "string") return readBody(parsed)
        const parsedRecord = asRecord(parsed)
        return parsedRecord ? fieldErrors(parsedRecord) : null
    } catch {
        // Texto plano: se acepta solo si no parece marcado.
        return /[<>]/.test(text) ? null : text
    }
}

function bounded(text: string): string {
    return text.length > MAX_LENGTH ? `${text.slice(0, MAX_LENGTH - 1)}…` : text
}

/**
 * El mensaje legible del Ministerio, o `null` si no vino o no tiene una forma
 * segura de mostrar. Si falló un acompañante, se dice.
 */
export function readTraRejectionMessage(jobResponse: unknown): string | null {
    const job = asRecord(jobResponse)
    if (!job) return null
    const primary = readBody(asRecord(job.primary_guest_error)?.http_body)
    const secondary = readBody(asRecord(job.secondary_guest_error)?.http_body)
    const parts = [
        primary,
        secondary ? `Acompañante: ${secondary}` : null,
    ].filter((p): p is string => p !== null)
    return parts.length > 0 ? bounded(parts.join(" · ")) : null
}
