/**
 * Maps a thrown ApiError into inline field errors for the Kunas forms.
 *
 * The backend returns Laravel-style `errors: { field: [msg, ...] }`. Auth
 * failures against KunasPMS come back as 401 with `errors.credentials` (an
 * array), which we distinguish from a session-token 401 (no `errors` body).
 */

import { ApiError } from "@/types/api"
import { dictionaries } from "@/lib/i18n/dictionaries"

export interface IntegrationFieldErrors {
    email?: string
    password?: string
    name?: string
    /** KunasPMS credential rejection (401 with errors.credentials). */
    credentials?: string
    /**
     * 503: no se pudo validar con Kunas por una causa de HIT o de Kunas (ver
     * `kunasUnavailableMessage`). Va en un aviso, nunca sobre un campo.
     */
    unavailable?: string
}

/** Read the first message for a key from a Laravel `errors` map. */
function firstMessage(
    errors: Record<string, string[]> | undefined,
    key: string,
): string | undefined {
    const msgs = errors?.[key]
    return Array.isArray(msgs) && msgs.length > 0 ? msgs[0] : undefined
}

/**
 * Pull inline field errors from an ApiError. Returns an empty object when the
 * error carries no field-level detail (caller should fall back to a toast).
 */
export function extractFieldErrors(error: unknown): IntegrationFieldErrors {
    if (!(error instanceof ApiError)) return {}

    // ApiError.errors may be a map or (rarely) an array; only the map form
    // carries field keys.
    const map =
        error.errors && !Array.isArray(error.errors)
            ? (error.errors as Record<string, string[]>)
            : undefined

    return {
        email: firstMessage(map, "email"),
        password: firstMessage(map, "password"),
        name: firstMessage(map, "name"),
        credentials: firstMessage(map, "credentials"),
        unavailable: kunasUnavailableMessage(error) ?? undefined,
    }
}

/**
 * Textos de un 503 que no redactó el backend de HIT: el de Laravel en
 * mantenimiento y el que pone `apiClient` cuando la respuesta no es JSON (un
 * proxy o una página de error). Esos caen en el «Intenta más tarde» genérico.
 */
const GENERIC_UNAVAILABLE = new Set(
    ["Service Unavailable", ...Object.values(dictionaries).map((d) => d.errors.unparsableResponse)].map(comparable),
)

function comparable(text: string): string {
    return text.trim().replace(/\.$/, "").toLowerCase()
}

/**
 * Nota backend 2026-12-18: `POST /kunas-pms/connect` y
 * `PATCH /kunas-pms/configuration` responden 503 cuando no se pudo validar con
 * Kunas por una causa de HIT o de Kunas, no de las credenciales: Kunas rechazó
 * el token de HIT, limita los inicios de sesión, había otro inicio en curso, o
 * hubo demasiados intentos con el mismo usuario. El `message` ya viene en el
 * idioma del request y se muestra tal cual. La integración no se creó ni se
 * modificó. `null` si no es ese 503.
 */
export function kunasUnavailableMessage(error: unknown): string | null {
    if (!(error instanceof ApiError) || error.status !== 503) return null
    const message = typeof error.message === "string" ? error.message.trim() : ""
    if (!message || GENERIC_UNAVAILABLE.has(comparable(message))) return null
    return message
}

/** True when the error is a KunasPMS credential rejection (not a session 401). */
export function isCredentialError(error: unknown): boolean {
    return (
        error instanceof ApiError &&
        error.status === 401 &&
        !Array.isArray(error.errors) &&
        Boolean((error.errors as Record<string, string[]> | undefined)?.credentials)
    )
}

/** True when the resource doesn't exist (no integration / integration removed). */
export function isNotFound(error: unknown): boolean {
    return error instanceof ApiError && error.status === 404
}

/**
 * True on a 5xx. Nota backend 2026-12-11: sin la configuración del servidor,
 * `connect` responde 500 con `message: "provider not configured"`. Es un
 * problema de HIT (soporte recibe una alerta), no del PM, así que ese texto
 * técnico en inglés no se le muestra: el formulario dice que intente más tarde.
 */
export function isServerError(error: unknown): boolean {
    return error instanceof ApiError && error.status >= 500
}
