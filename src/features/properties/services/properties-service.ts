// Properties Service - Connects to real Kunas API
import {
    PropertyApiPayload,
    PropertyApiResponse,
    PropertyFormData,
    formDataToApiPayload,
} from "../types"
import { apiClient, handleSessionExpired } from "@/lib/api-client"
import { API_BASE } from "@/lib/config"
import { PROXY_REQUEST_BODY_LIMIT_BYTES, PROXY_REQUEST_BODY_LIMIT_LABEL, prepareImageForUpload, splitIntoRequestBatches } from "@/lib/image-upload"
import { useAuthStore } from "@/lib/store/auth-store"
import { ApiError } from "@/types/api"

/** Image upload limits (mirrored by the backend, which is the final authority). */
export const PROPERTY_IMAGE_LIMITS = {
    maxPerUpload: 10,
    maxBytes: 5 * 1024 * 1024, // 5 MB
} as const

/**
 * Reads the gallery URLs from a PropertyResource, tolerating both the camelCase
 * (`picturesUrl`, per the API contract) and legacy snake_case (`pictures_url`)
 * shapes the backend may return. Always returns an array.
 */
export function extractPicturesUrl(property: PropertyApiResponse): string[] {
    return property.extra?.picturesUrl ?? property.extra?.pictures_url ?? []
}

/** Tope de páginas de `GET /properties` que lee `list()` (seguridad ante un `meta` roto). */
const LIST_MAX_PAGES = 50

/** Payload exacto del alta manual; exportado para fijar que no elige automations. */
export function buildPropertyCreatePayload(data: PropertyFormData): PropertyApiPayload {
    return formDataToApiPayload(data)
}

class PropertiesService {
    
    // ── CREATE ──
    async create(data: PropertyFormData): Promise<PropertyApiResponse> {
        // `automations` es opcional. Omitirlo es la única alta neutral: el backend
        // crea sus dos slots estructurales de identidad sin proveedor y el PM elige
        // después Didit o Textract, de forma independiente para principal y
        // secundarios. Enviar Didit acá elegía por el PM sin que el formulario se
        // lo preguntara.
        const payload = buildPropertyCreatePayload(data)
        const url = `${API_BASE}/properties`

        try {
            const response = await apiClient.post<any>(url, payload)
            return response?.data ?? response
        } catch (error: any) {
            console.error("[PropertiesService] Create error:", error)
            throw error
        }
    }

    // ── LIST ──
    /**
     * TODAS las propiedades de la cuenta. `GET /properties` pagina en el servidor
     * (`{data, meta: {last_page}}`), así que se recorren las páginas. Antes se leía
     * solo la primera: con más propiedades de las que caben en ella, «Editar
     * reserva» abría con «Propiedad» vacía y «Nueva reserva» no ofrecía las
     * demás (observado 2026-12-14 con 51 propiedades).
     *
     * Si una página falla, falla todo: una lista parcial dejaría una reserva sin
     * su propiedad sin decir por qué. `MAX_PAGES` es solo un tope de seguridad.
     */
    async list(): Promise<PropertyApiResponse[]> {
        const url = `${API_BASE}/properties`
        const all: PropertyApiResponse[] = []

        try {
            for (let page = 1; page <= LIST_MAX_PAGES; page++) {
                const response = await apiClient.get<unknown>(`${url}?page=${page}`, { unwrapData: false })
                // Respuesta sin envoltorio (un arreglo suelto): no hay más páginas.
                if (Array.isArray(response)) return [...all, ...(response as PropertyApiResponse[])]
                const body = response && typeof response === "object" ? response as { data?: unknown; meta?: { last_page?: unknown } } : {}
                if (Array.isArray(body.data)) all.push(...(body.data as PropertyApiResponse[]))
                const lastPage = Number(body.meta?.last_page ?? 1)
                if (!Number.isFinite(lastPage) || page >= lastPage) break
            }
            return all
        } catch (error: unknown) {
            console.error("[PropertiesService] List error:", error)
            throw error
        }
    }

    // ── GET BY UUID ──
    async getByUuid(uuid: string): Promise<PropertyApiResponse> {
        const url = `${API_BASE}/properties/${uuid}`

        try {
            const response = await apiClient.get<any>(url)

            // El volcado crudo de la respuesta se eliminó a propósito. Cuando una
            // automatización viene con su provider cargado, el backend serializa el
            // modelo `Provider` COMPLETO —incluidos sus `parameters`, donde TuFirma
            // y Stripe Card On File guardan tokens y llaves— y esto los escribía en
            // la consola del navegador. El backend lo tiene priorizado de su lado;
            // mientras tanto, acá no se loguea ni se cachea el provider entero.

            // Handle different response structures
            if (response?.data) {
                return response.data
            } else if (response?.uuid) {
                return response
            } else {
                throw new Error("Invalid response structure from API")
            }
        } catch (error: any) {
            console.error("[PropertiesService] Get error:", error)
            throw error
        }
    }

    // ── UPDATE (full form) ──
    async update(uuid: string, data: PropertyFormData): Promise<PropertyApiResponse> {
        const payload = formDataToApiPayload({ ...data, uuid } as any)
        const url = `${API_BASE}/properties/${uuid}`

        try {
            const response = await apiClient.put<any>(url, payload)
            return response?.data ?? response
        } catch (error: any) {
            console.error("[PropertiesService] Update error:", error)
            throw error
        }
    }

    // ── PATCH (partial update, e.g. status toggle) ──
    async patch(uuid: string, fields: Record<string, any>): Promise<PropertyApiResponse> {
        const url = `${API_BASE}/properties/${uuid}`

        try {
            return await apiClient.patch<PropertyApiResponse>(url, fields)
        } catch (error: any) {
            console.error("[PropertiesService] Patch error:", error)
            throw error
        }
    }

    // ── LINKS DE CHECK-IN PENDIENTES (contrato 2026-11-28) ──

    /**
     * GET /properties/{uuid}/pending-checkin-links → `{data: {pending, reachable,
     * unreachable, linkDeliveryConfigured}}`. 422 `PROPERTY_INACTIVE` con la
     * propiedad apagada; 403 al staff. Se devuelve crudo: lo lee
     * `readPendingCheckinLinks`.
     */
    async getPendingCheckinLinks(uuid: string, signal?: AbortSignal): Promise<unknown> {
        const url = `${API_BASE}/properties/${encodeURIComponent(uuid)}/pending-checkin-links`
        return apiClient.get<unknown>(url, { signal, unwrapData: false })
    }

    /**
     * POST /properties/{uuid}/send-pending-checkin-links → 202 `{message, data:
     * {dispatched, unreachable}}`. Idempotente: solo alcanza reservas que siguen
     * sin link. Cuerpo entero (`unwrapData: false`) para conservar `message`.
     * 422 `PROPERTY_INACTIVE` / `LINK_DELIVERY_NOT_CONFIGURED`; 403 al staff.
     * Como el reenvío de una reserva, un 401 de este POST no cierra la sesión.
     */
    async sendPendingCheckinLinks(uuid: string): Promise<unknown> {
        const url = `${API_BASE}/properties/${encodeURIComponent(uuid)}/send-pending-checkin-links`
        return apiClient.post<unknown>(url, {}, { unwrapData: false, suppressUnauthorizedRedirect: true })
    }

    // ── DELETE ──
    async delete(uuid: string): Promise<void> {
        const url = `${API_BASE}/properties/${uuid}`

        try {
            await apiClient.delete<void>(url)
        } catch (error: any) {
            console.error("[PropertiesService] Delete error:", error)
            throw error
        }
    }

    // ── RESTORE ──
    async restore(uuid: string): Promise<PropertyApiResponse> {
        const url = `${API_BASE}/properties/${uuid}/restore`

        try {
            const response = await apiClient.post<any>(url, {})
            return response?.data ?? response
        } catch (error: any) {
            console.error("[PropertiesService] Restore error:", error)
            throw error
        }
    }

    // ── IMAGES (gallery) ──
    /**
     * Upload one or more images to a property's gallery (multipart).
     * Returns the updated PropertyApiResponse (read the new `extra.picturesUrl`).
     *
     * apiClient forces JSON, so we issue a raw fetch here: FormData must set its
     * own multipart boundary (no Content-Type header), and we attach the PM's
     * session token like every other account-scoped call.
     */
    async uploadImages(uuid: string, files: File[]): Promise<PropertyApiResponse> {
        // El proxy corta cada petición cerca de 4 MB (`src/lib/image-upload.ts`):
        // diez fotos de 3 MB en un solo multipart recibían un 413 del borde de
        // Vercel sin pasar por el backend. Se recomprimen para la galería y se
        // mandan en lotes que quepan; cada respuesta trae la galería completa,
        // así que vale la última.
        const prepared = await Promise.all(
            files.map((file) => prepareImageForUpload(file, { maxDimension: 2000 })),
        )
        const tooLarge = prepared.filter((file) => file.size > PROXY_REQUEST_BODY_LIMIT_BYTES)
        if (tooLarge.length > 0) {
            throw new ApiError(413, {
                message: `No se pudo reducir ${tooLarge.map((f) => f.name).join(", ")} por debajo de ${PROXY_REQUEST_BODY_LIMIT_LABEL}. Usa una foto más liviana.`,
            })
        }

        let last: PropertyApiResponse | null = null
        for (const batch of splitIntoRequestBatches(prepared)) {
            last = await this.postImagesBatch(uuid, batch)
        }
        if (!last) throw new ApiError(422, { message: "No hay fotos para subir." })
        return last
    }

    private async postImagesBatch(uuid: string, files: File[]): Promise<PropertyApiResponse> {
        const url = `${API_BASE}/properties/${uuid}/images`
        const formData = new FormData()
        files.forEach((file) => formData.append("images[]", file))

        const token = useAuthStore.getState().user?.token
        const res = await fetch(url, {
            method: "POST",
            headers: {
                Accept: "application/json",
                "Accept-Language": "es",
                "X-Locale": "es",
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: formData,
        })

        const json = await res.json().catch(() => ({}))
        if (!res.ok) {
            console.error("[PropertiesService] uploadImages error:", res.status, json)
            // Mirror apiClient: a session-expiry 401 clears the session and
            // redirects to /login (this raw fetch bypasses apiClient's handling).
            if (res.status === 401) handleSessionExpired()
            throw new ApiError(res.status, json)
        }
        return json?.data ?? json
    }

    /**
     * Remove a single image from a property's gallery. Send the URL exactly as it
     * appears in `extra.picturesUrl`. Returns the updated PropertyApiResponse.
     */
    async deleteImage(uuid: string, imageUrl: string): Promise<PropertyApiResponse> {
        const url = `${API_BASE}/properties/${uuid}/images`
        try {
            const response = await apiClient.delete<any>(url, {
                body: JSON.stringify({ url: imageUrl }),
            })
            return response?.data ?? response
        } catch (error: any) {
            console.error("[PropertiesService] deleteImage error:", error)
            throw error
        }
    }
}

export const propertiesService = new PropertiesService()
