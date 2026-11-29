import { ApiError, ApiErrorResponse } from "@/types/api"
import { useAuthStore } from "@/lib/store/auth-store"
import { useLanguageStore } from "@/store/useLanguageStore"
import { DEFAULT_LANGUAGE, dictionaries } from "@/lib/i18n/dictionaries"
import { noteRateLimited } from "@/lib/rate-limit"
import { loginHref } from "@/lib/return-to"

/**
 * Handle a session-expiry 401: clear the session and bounce to /login, but only
 * if the user actually had a session (a 401 on a public/app-token call must not
 * log out). Exported so non-apiClient callers (e.g. multipart uploads that use a
 * raw fetch) can reuse the exact same behavior.
 */
export function handleSessionExpired() {
    const state = useAuthStore.getState()
    // En modo soporte, un 401 es el token DE SOPORTE (venció por inactividad,
    // se reemplazó o se revocó al agente), no la sesión del agente: se vuelve a
    // la consola sin el logout global (contrato §5b). La ruta es la de
    // `SUPPORT_ENDED_URL`; no se importa para no acoplar el cliente HTTP a la UI.
    if (state.actor) {
        state.endSupportSession()
        if (typeof window !== "undefined") {
            window.location.href = "/dashboard/support?session=ended"
        }
        return
    }
    const hadSession = !!state.user?.token
    state.clearSession()

    if (hadSession && typeof window !== "undefined") {
        // Avoid redirect loops if we're already on the login page.
        if (!window.location.pathname.startsWith("/login")) {
            // Con el destino: tras el código, el PM vuelve a la pantalla donde
            // estaba (p. ej. el enlace del correo de credenciales rechazadas).
            window.location.href = loginHref(`${window.location.pathname}${window.location.search}`)
        }
    }
}

/**
 * Idioma de la interfaz para el backend (mensajes de error, nombres de
 * catálogo). Lo usan también los `fetch` directos de listas paginadas, que no
 * pasan por `request`: sin esto sus errores llegaban en otro idioma.
 */
export function localeHeaders(): Record<string, string> {
    const locale = useLanguageStore.getState().language || "es"
    return { "Accept-Language": locale, "X-Locale": locale, "X-App-Locale": locale }
}

interface RequestOptions extends RequestInit {
    skipAuth?: boolean
    /**
     * When true, a 202 is thrown as `ApiError(202)` instead of resolved. A 202
     * means «accepted, not ready» — for a GET whose body must be the data, it is
     * NOT a success. Observed on GET /reservations in production (2026-10-08):
     * resolving it turned a non-array body into an empty list and wiped the table.
     */
    rejectNotReady?: boolean
    /** When true, a 401 response will NOT clear the session / redirect to login. */
    suppressUnauthorizedRedirect?: boolean
    /**
     * When true, leave Authorization empty so the same-origin BFF authenticates
     * the allowlisted pre-login/app-level endpoint with its server-only token.
     *
     * For everything else (properties, reservations, listings, documents…) leave
     * this false: those requests must be scoped to the logged-in account via the
     * SESSION token only. Falling back to the shared app token there would make
     * every user see the app-token account's data — the cross-account data leak
     * this flag exists to prevent.
     */
    appAuth?: boolean
    /**
     * `false` devuelve el cuerpo ENTERO (`{data, meta, …}`). Por omisión se
     * desenvuelve `data`, y con eso se pierde `meta`: el endpoint de intentos de
     * verificación (contrato 2026-11-26) trae ahí los intentos usados, el máximo
     * y los días de retención.
     */
    unwrapData?: boolean
}

export async function request<T>(
    url: string,
    options?: RequestOptions
): Promise<T> {
    const state = useAuthStore.getState()
    const sessionToken = state.user?.token
    
    // Handle headers safely
    const customHeaders = options?.headers 
        ? Object.fromEntries(new Headers(options.headers).entries())
        : {}

    // Reflect the PM's selected UI language so the backend returns error
    // messages in the same locale (es | en | pt). Falls back to "es".
    const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        ...localeHeaders(),
        ...customHeaders,
    }

    // Attach the auth token unless this is a fully public (skipAuth) endpoint.
    //
    // Token selection is EXPLICIT — no silent "session || app" fallback:
    //   • appAuth  → no browser credential; the same-origin BFF supplies the
    //                server-only app token for allowlisted public endpoints
    //   • default  → the user's SESSION token, and ONLY that. If it's missing we
    //     send no Authorization header so the backend answers 401 (→ login),
    //     rather than leaking another account's data via the shared app token.
    if (!options?.skipAuth) {
        const finalToken = options?.appAuth ? null : sessionToken
        if (finalToken) {
            headers["Authorization"] = `Bearer ${finalToken}`
        } else if (!options?.appAuth) {
            console.warn(
                "[apiClient] No session token for a user-scoped request — sending unauthenticated:",
                url,
            )
        }
    }

    const response = await fetch(url, {
        ...options,
        headers,
    })

    let data: unknown
    try {
        data = await response.json()
    } catch {
        data = { message: dictionaries[useLanguageStore.getState().language ?? DEFAULT_LANGUAGE].errors.unparsableResponse }
    }

    if (!response.ok) {
        if (response.status === 401 && !options?.suppressUnauthorizedRedirect) {
            handleSessionExpired()
        }
        // Un 429 frena las cargas en cola (ver lib/rate-limit): seguir pidiendo
        // solo alarga el bloqueo. `Retry-After` dice cuánto; sin ella, un minuto.
        if (response.status === 429) {
            const retryAfter = Number(response.headers.get("retry-after"))
            noteRateLimited(Number.isFinite(retryAfter) ? retryAfter : null)
        }
        throw new ApiError(response.status, data as ApiErrorResponse)
    }
    if (response.status === 202 && options?.rejectNotReady) {
        const body = (data && typeof data === "object" ? data : {}) as Partial<ApiErrorResponse>
        throw new ApiError(202, { ...body, message: body.message ?? "Respuesta aceptada pero sin datos todavía" })
    }

    // Support both { data: T } and direct T responses
    if (options?.unwrapData !== false && data && typeof data === "object" && "data" in data) {
        const nested = (data as { data?: unknown }).data
        if (nested !== undefined) return nested as T
    }
    return data as T
}

export const apiClient = {
    get: <T>(url: string, options?: RequestOptions) => 
        request<T>(url, { ...options, method: "GET" }),
    
    post: <T>(url: string, body?: unknown, options?: RequestOptions) =>
        request<T>(url, {
            ...options,
            method: "POST",
            body: body ? JSON.stringify(body) : undefined,
        }),
    
    put: <T>(url: string, body?: unknown, options?: RequestOptions) =>
        request<T>(url, {
            ...options,
            method: "PUT",
            body: body ? JSON.stringify(body) : undefined,
        }),

    patch: <T>(url: string, body?: unknown, options?: RequestOptions) =>
        request<T>(url, {
            ...options,
            method: "PATCH",
            body: body ? JSON.stringify(body) : undefined,
        }),
    
    delete: <T>(url: string, options?: RequestOptions) =>
        request<T>(url, { ...options, method: "DELETE" }),
}

export const publicClient = {
    get: <T>(url: string) =>
        request<T>(url, { method: "GET", skipAuth: true }),

    post: <T>(url: string, body?: unknown) =>
        request<T>(url, {
            method: "POST",
            skipAuth: true,
            body: body ? JSON.stringify(body) : undefined,
        }),
}
