"use client"

import { useEffect, useMemo, useState } from "react"
import { ImageOff } from "lucide-react"
import { Icon } from "@/components/ui/icon"
import { useAuthStore } from "@/lib/store/auth-store"
import { CONFIG } from "@/lib/config"
import { localeHeaders } from "@/lib/api-client"
import { describeImageError } from "./identity-document-meta"
import { Spinner } from "@/components/ui/loading-state"

interface AuthenticatedImageProps {
    /** Image URL. If it requires Bearer auth, it is fetched as a blob. */
    src: string
    alt: string
    className?: string
    /**
     * Solo descarga si la URL es del origen de la API; si no, no hace ninguna
     * petición y muestra «No disponible». Para la evidencia de verificación
     * (contrato 2026-11-26), que SIEMPRE pide el Bearer del PM: una URL de
     * otro origen no se descarga anónima.
     */
    requireApiOrigin?: boolean
}

const OFF_ORIGIN_STATUS = 0

/** El `message` de un error JSON, solo si la respuesta lo trae como texto. */
async function readErrorMessage(res: Response): Promise<string | null> {
    if (!res.headers?.get?.("content-type")?.includes("application/json")) return null
    try {
        const body: unknown = await res.json()
        const message = body && typeof body === "object" ? (body as { message?: unknown }).message : null
        return typeof message === "string" && message.trim() !== "" ? message.trim() : null
    } catch {
        return null
    }
}

/**
 * Renders an image whose URL is behind Bearer authentication. The backend's
 * identity-document endpoints require the Authorization header, which a plain
 * <img src> cannot send — so we fetch the bytes as a blob with the token and
 * render an object URL instead. Public/legacy URLs work the same way.
 *
 * Verificado contra producción el 2026-08-18: la URL del documento responde
 * **401 sin token** y 200 image/jpeg con Bearer, y el CORS del backend permite
 * el header `authorization` desde otro origen.
 *
 * ## Dos decisiones que parecen omisiones y no lo son
 *
 * **Un 401 acá NO cierra la sesión.** Se muestra el aviso, pero no se llama a
 * `handleSessionExpired()`: una miniatura que falle echaría al PM a `/login` en
 * medio de la reserva que está revisando. Si la sesión de verdad expiró, la
 * siguiente llamada de `apiClient` lo resuelve. Es el mismo criterio que ya se
 * tomó en `sendCheckinLink` con `suppressUnauthorizedRedirect`.
 *
 * **No se reintenta.** El efecto depende de `[imageRequest, src]`, y
 * `imageRequest` es un `useMemo` sobre `[src]`: un re-render con la misma URL no
 * vuelve a pedir. Un 404 significa que el fichero no está, así que reintentar
 * solo gastaría requests.
 */
export function AuthenticatedImage({ src, alt, className, requireApiOrigin = false }: AuthenticatedImageProps) {
    const imageRequest = useMemo(() => {
        try {
            const apiOrigin = new URL(CONFIG.API_URL_GUEST).origin
            return {
                apiOrigin,
                resolvedUrl: new URL(src, apiOrigin),
            }
        } catch {
            return null
        }
    }, [src])

    const [result, setResult] = useState<{
        src: string
        objectUrl: string | null
        status: "loaded" | "error"
        /** Indefinido = falló la red, no el servidor. `0` = otro origen, no se pidió. */
        httpStatus?: number
        /** El `message` del backend en un error (p. ej. «la evidencia se eliminó»). */
        message?: string | null
    } | null>(null)

    useEffect(() => {
        let revoked: string | null = null
        let mounted = true
        const controller = new AbortController()

        const token = useAuthStore.getState().user?.token
        if (!imageRequest) return
        const sameOrigin = imageRequest.resolvedUrl.origin === imageRequest.apiOrigin
        // Idioma del PM solo hacia la API (el `message` de un 404 llega en su
        // idioma). A otro host no: son encabezados no simples y obligarían a una
        // verificación de CORS que un S3 o un CDN puede rechazar.
        const headers: Record<string, string> = { Accept: "image/*", ...(sameOrigin ? localeHeaders() : {}) }

        if (requireApiOrigin && !sameOrigin) {
            // Sin petición: el resultado se fija fuera del cuerpo síncrono del efecto.
            queueMicrotask(() => {
                if (mounted) setResult({ src, objectUrl: null, status: "error", httpStatus: OFF_ORIGIN_STATUS })
            })
            return () => { mounted = false }
        }

        // Identity documents are account-scoped. Never fall back to the shared app
        // token, and never leak a PM bearer token to an external image host.
        if (token && sameOrigin) {
            headers["Authorization"] = `Bearer ${token}`
        }

        fetch(imageRequest.resolvedUrl.toString(), { headers, cache: "no-store", signal: controller.signal })
            .then(async (res) => {
                if (!res.ok) {
                    // El status viaja al estado (no se lanza y se pierde) porque cada
                    // causa se le explica distinto al PM: un 404 es "esta cara del
                    // documento no está", no "algo salió mal".
                    //
                    // El `message` del backend SOLO para la evidencia (`requireApiOrigin`)
                    // y solo en un 404/410: ahí dice «se purgó» o «ese lado no se
                    // guardó». En 401/403/5xx gana el texto local: el backend manda
                    // «Unauthenticated.» en inglés, y un 404 de Laravel puede nombrar
                    // una clase interna (revisión 2026-11-30, comprobado por curl).
                    const message = requireApiOrigin && sameOrigin && (res.status === 404 || res.status === 410)
                        ? await readErrorMessage(res)
                        : null
                    if (mounted) setResult({ src, objectUrl: null, status: "error", httpStatus: res.status, message })
                    return
                }
                const blob = await res.blob()
                if (!mounted) return
                const url = URL.createObjectURL(blob)
                revoked = url
                setResult({ src, objectUrl: url, status: "loaded" })
            })
            .catch(() => {
                if (mounted) setResult({ src, objectUrl: null, status: "error" })
            })

        return () => {
            mounted = false
            // Una foto que ya no se ve no se sigue descargando.
            controller.abort()
            if (revoked) URL.revokeObjectURL(revoked)
        }
    }, [imageRequest, src, requireApiOrigin])

    if (!imageRequest) {
        return (
            <div className={`flex items-center justify-center bg-sunk/50 ${className ?? ""}`}>
                <Icon icon={ImageOff} size="lg" className="text-ink-4" />
            </div>
        )
    }

    if (!result || result.src !== src) {
        return (
            <div className={`flex items-center justify-center bg-sunk/50 ${className ?? ""}`}>
                <Spinner size="lg" tone="muted" />
            </div>
        )
    }

    if (result.status === "error" || !result.objectUrl) {
        const { short, detail } = describeImageError(result.httpStatus)
        return (
            <div
                className={`flex flex-col items-center justify-center gap-1 bg-sunk/50 p-2 text-center ${className ?? ""}`}
                title={result.message ?? detail}
            >
                <Icon icon={ImageOff} size="lg" className="text-ink-4" />
                <span className="line-clamp-3 text-xs leading-tight text-ink-3">{result.message ?? short}</span>
            </div>
        )
    }

    // eslint-disable-next-line @next/next/no-img-element
    return <img src={result.objectUrl} alt={alt} className={className} />
}
