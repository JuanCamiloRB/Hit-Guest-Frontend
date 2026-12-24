import { API_BASE } from "@/lib/config"
import { signalIfListingInactive } from "../lib/listing-inactive-signal"
import {
  CheckinPortalResponse,
  IdentifyPayload,
  IdentifyResponse,
  OCRResult,
  CompleteMainGuestPayload,
  CompleteSecondaryGuestPayload,
  CompleteGuestResponse,
  SignMainGuestPayload,
  SignMainGuestResponse,
  ContractPreview,
  GuaranteeSetupIntent,
  GuaranteeStatusResponse,
  VerifyContactChallengeResponse,
  ResendContactChallengeResponse,
  GuestFormSchemaResponse,
  CheckinUserField,
  CheckinFieldType,
  VerificationResultResponse,
  FormSchema,
} from "../types/checkin"
import {
  mockIdentifyResponse,
  mockPortalResponse,
  mockCompleteResponse,
  mockFormSchemaResponse,
  mockOCRResult,
  mockVerificationResult,
} from "../data/mock-guest-data"
import { getVerificationToken, touchVerificationToken } from "../lib/verification-token"
import { normalizeVerificationResult } from "../lib/verification-result"
import { assertRenderablePortal } from "../lib/portal-payload"
import { readAccessCodes } from "../lib/access-codes"
import { selectReservationDocuments, type ContractDocumentResolution } from "../lib/reservation-documents"
import {
    normalizeFailedFields,
    readUploadVerification,
    uploadTransportError,
    UPLOAD_NETWORK_ERROR,
    UPLOAD_TIMEOUT,
    type CheckinApiError,
} from "../lib/checkin-error"

const USE_MOCK = false;
const POLLING_REQUEST_TIMEOUT_MS = 20_000
/**
 * Subida de fotos detenida (nota de backend 2026-12-01, P0-1): si durante este
 * tiempo no sale ni un byte más, se corta. Sin esto, una red móvil que se
 * cuelga dejaba al huésped en «Analizando documento…» indefinidamente.
 *
 * Se mide SOLO mientras las fotos se envían: mientras el cuerpo no terminó de
 * salir, el backend no recibió la petición y reintentar no puede duplicar una
 * verificación cobrable. Un reloj total (120 s, primera versión) cortaba a una
 * red lenta que sí avanzaba y podía dejar el reintento en paralelo con un OCR
 * todavía en curso.
 */
export const UPLOAD_STALL_TIMEOUT_MS = 30_000

/**
 * Espera de la respuesta, una vez enviadas las fotos. «Enviadas» para el
 * navegador es «entregadas a la red», no «recibidas por el servidor» (medido en
 * Chrome 2026-12-02: con la red limitada, el avance saltó de 48 KB a 900 KB en
 * un evento). Si la conexión muere después, sin este tope el huésped volvía a
 * quedar en «Analizando…» indefinidamente.
 *
 * Es MAYOR que el límite de la función de Vercel (300 s por defecto; el proxy
 * no fija `maxDuration`): normalmente Vercel corta primero con un 504, así que
 * este tope solo actúa cuando la conexión murió, y nunca deja al huésped
 * reintentar mientras el backend todavía puede estar leyendo el documento.
 */
export const UPLOAD_RESPONSE_TIMEOUT_MS = 330_000

interface MultipartResponse {
    status: number
    /** `null` si el cuerpo no es JSON (p. ej. el texto de un 502/504 de Vercel). */
    json: unknown
    headers: Headers
}

function readResponseHeaders(raw: string): Headers {
    const headers = new Headers()
    for (const line of raw.trim().split(/[\r\n]+/)) {
        const at = line.indexOf(":")
        if (at > 0) {
            try { headers.append(line.slice(0, at).trim(), line.slice(at + 1).trim()) } catch { /* cabecera inválida: se ignora */ }
        }
    }
    return headers
}

function parseJsonOrNull(text: string): unknown {
    try {
        return text ? JSON.parse(text) : null
    } catch {
        return null
    }
}

/**
 * POST multipart con `XMLHttpRequest`, porque `fetch` no informa el avance de
 * la subida y sin eso no se distingue «la red se detuvo» de «el backend está
 * leyendo el documento» (ver `UPLOAD_STALL_TIMEOUT_MS` y `UPLOAD_RESPONSE_TIMEOUT_MS`). Sin respuesta, rechaza
 * con un código propio y mensaje en español: el texto del navegador («Failed
 * to fetch», «Load failed») llegaba tal cual, en inglés, al huésped.
 */
function postMultipart(url: string, body: FormData, headers: Record<string, string>): Promise<MultipartResponse> {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        let timedOut = false
        let timer: ReturnType<typeof setTimeout> | null = null
        const disarm = () => {
            if (timer) clearTimeout(timer)
            timer = null
        }
        const arm = (ms: number) => {
            disarm()
            timer = setTimeout(() => {
                timedOut = true
                xhr.abort()
            }, ms)
        }
        const armStall = () => arm(UPLOAD_STALL_TIMEOUT_MS)
        xhr.open("POST", url)
        for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value)
        xhr.upload.onprogress = armStall
        // Cuerpo enviado: desde acá corre la espera de la respuesta.
        xhr.upload.onload = () => arm(UPLOAD_RESPONSE_TIMEOUT_MS)
        xhr.onload = () => {
            disarm()
            resolve({
                status: xhr.status,
                json: parseJsonOrNull(xhr.responseText),
                headers: readResponseHeaders(xhr.getAllResponseHeaders()),
            })
        }
        xhr.onerror = () => {
            disarm()
            reject(uploadTransportError(UPLOAD_NETWORK_ERROR))
        }
        xhr.onabort = () => {
            disarm()
            reject(uploadTransportError(timedOut ? UPLOAD_TIMEOUT : UPLOAD_NETWORK_ERROR))
        }
        armStall()
        xhr.send(body)
    })
}

/**
 * Business staleness is decided by the backend (`isStale`), but a single HTTP
 * request can still hang before the backend answers. Bound read requests so the
 * polling state machine gets another turn; this does not declare verification
 * failed and does not replace the backend's timeout.
 */
/**
 * `requiresBackImage` de la directiva `document_capture` (contrato 2026-09-27).
 * El contrato lo declara siempre presente; si faltara, se piden las dos caras
 * (fail-closed hacia un expediente completo) y se deja rastro en consola: es
 * una violación de contrato, no una decisión del huésped.
 */
function readRequiresBackImage(raw: { requiresBackImage?: unknown; requires_back_image?: unknown }): boolean {
    const value = raw.requiresBackImage ?? raw.requires_back_image
    if (typeof value === "boolean") return value
    console.warn("[checkinService] document_capture sin requiresBackImage; se piden ambas caras.", raw)
    return true
}

const CONTRACT_TYPES = new Set<ContractPreview["contractType"]>(["agreement_only", "guarantee_only", "agreement_and_guarantee"])

/**
 * `contract/preview`, campo por campo. Con la firma nativa con garantía (nota
 * 2026-12-23) «sin contrato» es un `agreement: null` real, y decide si
 * `/main/sign` lleva `documentUuid`. Un texto mal formado queda en `null`, no
 * pasa como si fuera válido. Exportada para probarla.
 */
export function readContractPreview(raw: unknown): ContractPreview {
    const preview = raw && typeof raw === "object" ? raw as Record<string, unknown> : {}
    const rendered = (value: unknown): string | null => typeof value === "string" ? value : null
    const agreementRaw = preview.agreement && typeof preview.agreement === "object" ? preview.agreement as Record<string, unknown> : null
    const guaranteeRaw = preview.guarantee && typeof preview.guarantee === "object" ? preview.guarantee as Record<string, unknown> : null
    const agreementUuid = typeof agreementRaw?.uuid === "string" && agreementRaw.uuid.trim() !== "" ? agreementRaw.uuid : null
    const agreementText = rendered(agreementRaw?.rendered)
    const guaranteeText = rendered(guaranteeRaw?.rendered)
    const agreement = agreementUuid && agreementText !== null ? { uuid: agreementUuid, rendered: agreementText } : null
    const guarantee = guaranteeText !== null ? { rendered: guaranteeText } : null
    const declared = preview.contractType ?? preview.contract_type
    const contractType = CONTRACT_TYPES.has(declared as ContractPreview["contractType"])
        ? declared as ContractPreview["contractType"]
        : agreement && guarantee ? "agreement_and_guarantee" : guarantee ? "guarantee_only" : "agreement_only"
    // El slug se conserva tal cual: uno desconocido no debe leerse como «sin
    // firma» (`null` dejaría completar sin contrato).
    const slug = preview.providerSlug ?? preview.provider_slug
    return {
        contractType,
        providerSlug: (typeof slug === "string" ? slug : "") as ContractPreview["providerSlug"],
        agreement,
        guarantee,
    }
}

async function fetchPollingRead(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), POLLING_REQUEST_TIMEOUT_MS)
    try {
        return await fetch(url, { ...init, signal: controller.signal })
    } finally {
        clearTimeout(timer)
    }
}

/**
 * Converts a single snake_case string to camelCase.
 * e.g. "country_of_origin_id" → "countryOfOriginId"
 */
function snakeToCamel(s: string): string {
    return s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())
}

/**
 * Normalizes a FormSchema from the backend's snake_case response to frontend camelCase.
 * Backend sends: { required_fields: ["country_of_origin_id"], optional_fields: [...], prefilledData: {...} }
 * Frontend uses: { requiredFields: ["countryOfOriginId"], optionalFields: [...], prefilledData: {...} }
 * IMPORTANT: field names inside the arrays are also converted (snake_case values → camelCase values).
 */
/**
 * Maps the backend document type name to its Spanish label for guest display.
 * Falls back to the raw type if unknown.
 */
function localizeDocumentType(type: string): string {
    const map: Record<string, string> = {
        Agreement: "Contrato",
        Rules: "Reglamento",
        Instructions: "Instrucciones",
        "Privacy Policy": "Política de privacidad",
    }
    return map[type] ?? type ?? "Documento"
}

// La traducción de la máquina de estados `verification` (§A) vive en
// `lib/verification-result.ts`: es una regla de negocio pura y acá adentro no se
// podía probar sin simular la red.

/**
 * Parses provider-declared dynamic fields (v4.6) from `user_fields`.
 * Auto-resolved fields (type "auto") are stripped server-side, but we defensively
 * skip them here too. Legacy plain-string entries are coerced to a text field.
 * The `key` is preserved verbatim (snake_case) because it's the exact `extra` key.
 */
/**
 * Payload sin validar del backend. Se escribe así, y no `any`, porque estas
 * funciones existen justamente para lidiar con un shape del que no se puede
 * asumir nada: `unknown` obliga a comprobar cada campo antes de leerlo, que es
 * lo que ya hacen; `any` dejaba que un typo compilara sin queja.
 */
type RawPayload = Record<string, unknown> | null | undefined

/** Lee una propiedad de un payload sin validar, sin asumir que es un objeto. */
function pick(raw: RawPayload, key: string): unknown {
    return raw && typeof raw === "object" ? raw[key] : undefined
}

function normalizeUserFields(raw: RawPayload): CheckinUserField[] {
    const arr = pick(raw, "user_fields") ?? pick(raw, "userFields")
    if (!Array.isArray(arr)) return []
    const out: CheckinUserField[] = []
    for (const entry of arr) {
        if (typeof entry === "string") {
            out.push({ key: entry, type: "text", required: false })
            continue
        }
        if (!entry || typeof entry !== "object") continue
        const f = entry as Record<string, unknown>
        if (!f.key) continue
        if (f.type === "auto") continue // auto fields are backend-only
        const fieldType: CheckinFieldType = f.type === "number" || f.type === "select" ? f.type : "text"
        const categoryId = f.catalog_category_id ?? f.catalogCategoryId
        const label = f.label ?? f.name
        // `max` limita el largo de un campo de texto (city_of_residence: 100,
        // nota backend 2026-12-17). Sin él, el exceso se rechazaba recién al
        // completar el check-in.
        const max = fieldType === "text" && typeof f.max === "number" && f.max > 0 ? f.max : undefined
        out.push({
            key: String(f.key),
            type: fieldType,
            required: !!(f.required ?? f.is_required),
            catalogCategoryId: typeof categoryId === "number" ? categoryId : undefined,
            label: typeof label === "string" ? label : undefined,
            ...(max !== undefined ? { maxLength: max } : {}),
        })
    }
    return out
}

function normalizeFormSchema(raw: RawPayload): FormSchema {
    const toStringArray = (v: unknown): string[] =>
        Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []
    const prefilled = pick(raw, "prefilledData") ?? pick(raw, "prefilled_data")
    return {
        requiredFields: toStringArray(pick(raw, "required_fields") ?? pick(raw, "requiredFields")).map(snakeToCamel),
        optionalFields: toStringArray(pick(raw, "optional_fields") ?? pick(raw, "optionalFields")).map(snakeToCamel),
        prefilledData: (prefilled && typeof prefilled === "object" ? prefilled : {}) as Record<string, unknown>,
        userFields: normalizeUserFields(raw),
    }
}

export class CheckinService {

    // ═══════════════════════════════════════════════════════
    // NEW API v4.0 — Aligned with real backend endpoints
    // ═══════════════════════════════════════════════════════

    /**
     * GET /api/v1/checkin/{reservationUuid}
     * Portal response with reservation, progress, and registeredGuests[].
     */
    async getPortal(reservationUuid: string): Promise<CheckinPortalResponse> {
        if (USE_MOCK) {
            await new Promise(res => setTimeout(res, 500));
            return mockPortalResponse();
        }
        const url = `${API_BASE}/checkin/${reservationUuid}`
        const headers: Record<string, string> = {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "Accept-Language": "es",
            "X-Locale": "es",
        }
        const response = await fetchPollingRead(url, { headers, cache: "no-store" })
        if (!response.ok) {
            const err = await response.json().catch(() => ({}))
            // Mismo error enriquecido que el resto del servicio: varios llamadores
            // deciden con `e.status` (404 → dejar de sondear /verify/result, 401 →
            // rebotar al OTP) y con un `Error` pelado esa rama nunca se cumplía.
            throw this.buildHttpError(response.status, err, response.headers)
        }
        const json = await response.json()
        const portal = json.data || json

        // Un 200 sin el shape renderizable se lanza como si fuera un fallo de
        // red: todos los llamadores (post-complete, sondeos, wrappers) ya tienen
        // catch para eso, y dejarlo pasar es lo que reventaba el render de
        // /success (incidente 2026-08-20, contratos §3).
        return assertRenderablePortal({
            ...portal,
            accessCodes: readAccessCodes(portal),
        } as CheckinPortalResponse)
    }

    /**
     * POST /api/v1/checkin/{reservationUuid}/identify
     * Identifies if guest exists, returns verification strategy + form schema.
     * This is the CORE endpoint that drives the entire flow.
     *
     * Backend returns formSchema with snake_case keys (required_fields, optional_fields).
     * This method normalizes them to camelCase for frontend consumption.
     */
    async identify(reservationUuid: string, payload: IdentifyPayload): Promise<IdentifyResponse> {
        if (USE_MOCK) {
            await new Promise(res => setTimeout(res, 800));
            return mockIdentifyResponse(payload);
        }
        
        // Duplicate fields to snake_case to prevent backend mapping issues.
        // NOTE: we intentionally DO NOT send return_url. The Didit redirect/callback
        // is configured at the workflow level in Didit (pointing to the frontend's
        // /checkin/didit/callback on Vercel). Sending a per-session return_url here was
        // overriding that workflow callback, so the front no longer sends one.
        const apiPayload = {
            ...payload,
            nationality_id: payload.nationalityId,
            identification_type_id: payload.identificationTypeId,
            identification_number: payload.identificationNumber,
            is_main_guest: payload.isMainGuest,
            ...(payload.totalGuests !== undefined ? { total_guests: payload.totalGuests } : {}),
            ...(payload.totalPrice !== undefined ? { total_price: payload.totalPrice } : {}),
        };

        // Solo `formSchema` se normaliza; el resto del cuerpo ya viene con la
        // forma del contrato (§7), así que se tipa la respuesta cruda como el
        // contrato menos ese campo, en vez de anular el chequeo con `any`.
        const raw = await this.postWithAppToken<
            Omit<IdentifyResponse, "formSchema" | "verification"> & {
                verification: IdentifyResponse["verification"] | {
                    type: "session"
                    url: string
                    sessionType?: "biometric" | "kyc"
                    session_type?: "biometric" | "kyc"
                    subtype?: "biometric" | "kyc"
                } | {
                    type: "document_capture"
                    requiresBackImage?: boolean
                    requires_back_image?: boolean
                }
                formSchema?: RawPayload
            }
        >(`${API_BASE}/checkin/${reservationUuid}/identify`, apiPayload);
        const verification = raw.verification.type === "session"
            ? {
                type: "session" as const,
                url: raw.verification.url,
                // `sessionType` es canónico. Los otros nombres solo mantienen
                // interoperabilidad durante el despliegue coordinado.
                sessionType: raw.verification.sessionType
                    ?? raw.verification.session_type
                    ?? raw.verification.subtype
                    ?? "biometric",
            }
            : raw.verification.type === "document_capture"
                ? {
                    type: "document_capture" as const,
                    requiresBackImage: readRequiresBackImage(raw.verification),
                }
                : raw.verification
        return {
            guest: raw.guest,
            reservationGuest: raw.reservationGuest,
            verification,
            formSchema: normalizeFormSchema(raw.formSchema),
        };
    }

    /**
     * GET /api/v1/checkin/{reservationUuid}/form/{guestUuid} (G-NEW-4)
     * Returns the dynamic form schema for this guest.
     *
     * Backend response is wrapped: { formSchema: { required_fields, optional_fields, prefilledData } }
     * This method unwraps and normalizes to camelCase GuestFormSchemaResponse.
     * Catalogs are NOT included — frontend must load them separately via CatalogService.
     */
    async getGuestFormSchema(
        reservationUuid: string,
        guestUuid: string
    ): Promise<GuestFormSchemaResponse> {
        if (USE_MOCK) {
            await new Promise(res => setTimeout(res, 400));
            return mockFormSchemaResponse();
        }
        const raw = await this.getWithAppToken<Record<string, unknown>>(
            `${API_BASE}/checkin/${reservationUuid}/form/${guestUuid}`,
            this.withVerificationToken(reservationUuid, guestUuid),
        );
        const schema = (pick(raw, "formSchema") ?? raw) as RawPayload;
        const normalized = normalizeFormSchema(schema) as GuestFormSchemaResponse;
        // `user_fields` may live at the top level (sibling of `formSchema`) instead
        // of nested inside it. If the nested lookup found none, try the top level so
        // provider-declared fields (TRA/SIRE) aren't lost to a wrapping difference.
        if (!normalized.userFields || normalized.userFields.length === 0) {
            const topLevel = normalizeUserFields(raw);
            if (topLevel.length > 0) normalized.userFields = topLevel;
        }
        return normalized;
    }

    /**
     * GET /api/v1/checkin/{reservationUuid}/contract/preview
     * The authoritative contract for this reservation's channel — replaces
     * picking a document out of `documents[]` (see ContractPreview jsdoc).
     * 422 when the property's routing isn't configured for this channel; the
     * caller surfaces that as "contact support", not something the guest can fix.
     */
    async getContractPreview(reservationUuid: string): Promise<ContractPreview> {
        return readContractPreview(await this.getWithAppToken<unknown>(`${API_BASE}/checkin/${reservationUuid}/contract/preview`))
    }

    /**
     * POST /api/v1/checkin/{reservationUuid}/main/guarantee/setup-intent
     * (card-on-file plan 20260731). Only call when contract/preview.guarantee
     * is present — the backend 422s otherwise (errors.checkin.guarantee_not_required).
     * Creates a NEW Stripe SetupIntent every call; safe to retry after the
     * guest abandons or a previous attempt failed, no cleanup needed.
     */
    async createGuaranteeSetupIntent(
        reservationUuid: string,
        guestUuid: string,
    ): Promise<GuaranteeSetupIntent> {
        return this.postWithAppToken(
            `${API_BASE}/checkin/${reservationUuid}/main/guarantee/setup-intent`,
            { guestUuid },
            this.withVerificationToken(reservationUuid, guestUuid),
        )
    }

    /**
     * GET /api/v1/checkin/{reservationUuid}/main/guarantee/status?guest_uuid={uuid}
     * Polled after stripe.confirmCardSetup() resolves — its result is NOT the
     * source of truth, the backend only knows once its Stripe webhook lands
     * (same "don't trust the client, poll the backend" shape as Didit
     * verification). `guest_uuid` is snake_case in the query string, same as
     * checkVerificationResult below — POST bodies are camelCase, GET query
     * strings are not.
     */
    async getGuaranteeStatus(
        reservationUuid: string,
        guestUuid: string,
    ): Promise<GuaranteeStatusResponse> {
        const params = new URLSearchParams({ guest_uuid: guestUuid })
        return this.getWithAppToken(
            `${API_BASE}/checkin/${reservationUuid}/main/guarantee/status?${params.toString()}`,
        )
    }

    /**
     * POST /api/v1/checkin/{reservationUuid}/contact-challenges/{challengeId}/verify
     * (OTP plan 20260731). Confirms the 6-digit code sent to the recurring
     * guest's historical email. On success, the caller must persist
     * `verificationToken` (localStorage, via verification-token.ts) — it's
     * required as `X-Checkin-Verification-Token` on /form, /sign,
     * /guarantee/setup-intent and both /complete endpoints from this point on.
     * Rate limit: 10 req/min per challengeId (backend-enforced, surfaces as 429).
     */
    async verifyContactChallenge(
        reservationUuid: string,
        challengeId: string,
        code: string,
    ): Promise<VerifyContactChallengeResponse> {
        return this.postWithAppToken(
            `${API_BASE}/checkin/${reservationUuid}/contact-challenges/${challengeId}/verify`,
            { code },
        )
    }

    /**
     * POST /api/v1/checkin/{reservationUuid}/contact-challenges/{challengeId}/resend
     * (OTP plan 20260731). Invalidates the given challengeId — the caller MUST
     * replace its stored challengeId with the one in this response before the
     * next /verify call. v1 only supports "email" (no WhatsApp/SMS in backend
     * yet), so the channel is sent explicitly rather than left to a UI selector.
     */
    async resendContactChallenge(
        reservationUuid: string,
        challengeId: string,
    ): Promise<ResendContactChallengeResponse> {
        return this.postWithAppToken(
            `${API_BASE}/checkin/${reservationUuid}/contact-challenges/${challengeId}/resend`,
            { channel: "email" },
        )
    }

    /**
     * POST /api/v1/checkin/{reservationUuid}/main/sign (v4.4)
     * Saves the native HIT Guest signature for the main guest BEFORE /main/complete.
     * Only used when the property's contract provider is "hitguest".
     * Re-calling overwrites the current signature (adds an attempt to the history).
     */
    async signMainGuest(
        reservationUuid: string,
        payload: SignMainGuestPayload
    ): Promise<SignMainGuestResponse> {
        return this.postWithAppToken(
            `${API_BASE}/checkin/${reservationUuid}/main/sign`,
            payload,
            this.withVerificationToken(reservationUuid, payload.guestUuid),
        )
    }

    /**
     * POST /api/v1/checkin/{reservationUuid}/main/complete (G-NEW-1)
     * Submits the main guest data: profile + extra. The signature is sent
     * separately via signMainGuest() (v4.4) — it is NOT part of this payload.
     * NOTE: This is called from ContractScreen, NOT GuestFormScreen.
     * GuestFormScreen only saves profile/extra to localStorage and navigates to /contract.
     */
    async completeMainGuest(
        reservationUuid: string,
        payload: CompleteMainGuestPayload
    ): Promise<CompleteGuestResponse> {
        if (USE_MOCK) {
            await new Promise(res => setTimeout(res, 1000));
            return mockCompleteResponse(true);
        }
        return this.postWithAppToken(
            `${API_BASE}/checkin/${reservationUuid}/main/complete`,
            payload,
            this.withVerificationToken(reservationUuid, payload.guestUuid),
        );
    }

    /**
     * POST /api/v1/checkin/{reservationUuid}/secondary/{guestUuid}/complete (G-NEW-2)
     * Submits secondary guest form data.
     */
    async completeSecondaryGuest(
        reservationUuid: string,
        guestUuid: string,
        payload: CompleteSecondaryGuestPayload
    ): Promise<CompleteGuestResponse> {
        if (USE_MOCK) {
            await new Promise(res => setTimeout(res, 1000));
            return mockCompleteResponse(false);
        }
        return this.postWithAppToken(
            `${API_BASE}/checkin/${reservationUuid}/secondary/${guestUuid}/complete`,
            payload,
            this.withVerificationToken(reservationUuid, guestUuid),
        );
    }

    /**
     * POST /api/v1/checkin/{reservationUuid}/secondary/{guestUuid}/documents (G-NEW-3)
     * Same endpoint for two modes (also for the MAIN guest — the route name is historical):
     *  - document_upload  (OCR + face match): "front_image", "back_image" (conditional),
     *    "selfie_image" (required).
     *  - document_capture (contrato 2026-09-27, sin verificación): "front_image",
     *    "back_image" (if `requiresBackImage`); "selfie_image" is ignored by the backend.
     * Keys are snake_case, since multipart/form-data has no auto-conversion.
     */
    async uploadDocumentImages(
        reservationUuid: string,
        guestUuid: string,
        payload: FormData
    ): Promise<OCRResult> {
        if (USE_MOCK) {
            await new Promise(res => setTimeout(res, 1500));
            return mockOCRResult();
        }
        // X-Locale makes the backend return OCR error messages in Spanish. We do NOT
        // set Content-Type here — the browser must set the multipart boundary itself.
        const uploadHeaders: Record<string, string> = {
            "Accept": "application/json",
            "Accept-Language": "es",
            "X-Locale": "es",
        }
        const res = await postMultipart(
            `${API_BASE}/checkin/${reservationUuid}/secondary/${guestUuid}/documents`,
            payload,
            uploadHeaders,
        )
        const ok = res.status >= 200 && res.status < 300
        if (!ok) {
            // Un 5xx sin JSON no lo escribió el backend (que siempre responde
            // JSON) sino Vercel (502/504, p. ej. FUNCTION_INVOCATION_TIMEOUT).
            // El 413 del borde sigue su propia rama en la pantalla.
            if (res.json === null && res.status >= 500) {
                throw uploadTransportError(UPLOAD_NETWORK_ERROR, res.status)
            }
            // Preserve the backend's localized message + structured OCR failure detail
            // so the UI can show exactly why verification failed.
            throw this.buildHttpError(res.status, res.json ?? {}, res.headers)
        }
        // Un 2xx sin JSON no es una respuesta del backend: antes reventaba con
        // el «Unexpected token…» del navegador.
        if (res.json === null || typeof res.json !== "object") {
            throw uploadTransportError(UPLOAD_NETWORK_ERROR, res.status)
        }
        const uploadJson = res.json as { data?: OCRResult } & OCRResult
        return uploadJson.data ?? uploadJson
    }

    /**
     * GET /api/v1/checkin/{reservationUuid}/verify/result?guest_uuid={guestUuid}
     * Called after a Didit biometric session completes (via SDK onComplete or Didit callback redirect).
     * Backend evaluates the Didit webhook result and returns:
     *   - "verified"    : guest existed in Didit with valid docs → go to form
     *   - "kyc_required": guest is new to Didit → frontend must launch KYC session with kycUrl
     *   - "failed"      : biometric failed → show error
     *
     * identificationNumberTrigger is ONLY used for mock routing (111 → verified, 112 → kyc_required).
     */
    /**
     * GET /api/v1/checkin/didit/session/{sessionId}/context
     *
     * Recupera a qué reserva y huésped pertenece una sesión de Didit. Es la única
     * salida cuando el huésped vuelve del callback sin contexto: en navegadores
     * embebidos (WhatsApp/Instagram → Safari) y en modo privado el localStorage no
     * se comparte, y si el backend no anexó la reserva a la URL no queda nada
     * local que leer. El `verificationSessionId` del callback sí sobrevive siempre.
     *
     * Devuelve las claves en snake_case — es el único endpoint del portal así, y
     * por eso se normalizan acá y no en el componente.
     *
     * Los dos 404 posibles (`SESSION_NOT_FOUND` y `SESSION_RESERVATION_NOT_FOUND`)
     * significan lo mismo para el huésped: no hay a dónde llevarlo. Se devuelve
     * `null` en vez de propagar, porque el llamador ya tiene una pantalla para eso.
     */
    async resolveDiditSessionContext(
        verificationSessionId: string,
    ): Promise<{ reservationUuid: string; guestUuid: string } | null> {
        try {
            const raw = await this.getWithAppToken<Partial<{
                reservation_uuid: string
                guest_uuid: string
                // Tolerado por si el backend alguna vez alinea este endpoint con
                // el camelCase del resto del portal.
                reservationUuid: string
                guestUuid: string
            }>>(`${API_BASE}/checkin/didit/session/${verificationSessionId}/context`)
            const reservationUuid = raw?.reservation_uuid ?? raw?.reservationUuid
            const guestUuid = raw?.guest_uuid ?? raw?.guestUuid
            if (!reservationUuid || !guestUuid) return null
            return { reservationUuid, guestUuid }
        } catch (e) {
            console.error("[checkinService] no se pudo resolver el contexto de la sesión Didit", e)
            return null
        }
    }

    async checkVerificationResult(
        reservationUuid: string,
        guestUuid: string,
        identificationNumberTrigger?: string
    ): Promise<VerificationResultResponse> {
        if (USE_MOCK) {
            await new Promise(res => setTimeout(res, 1000))
            return mockVerificationResult(identificationNumberTrigger || '111')
        }
        const params = new URLSearchParams({ guest_uuid: guestUuid })
        const raw = await this.getWithAppToken<unknown>(
            `${API_BASE}/checkin/${reservationUuid}/verify/result?${params.toString()}`
        )
        return normalizeVerificationResult(raw)
    }

    /**
     * Returns the property documents for a reservation, each rendered to HTML.
     *
     * The portal response (GET /checkin/{uuid}) already includes the active
     * documents array with checkin-scoped render/pdf URLs, so there's no need
     * to resolve property → documents ourselves. We just render each one.
     *
     * @param portal Optional pre-fetched portal to avoid a duplicate request.
     */
    async getReservationDocuments(
        reservationUuid: string,
        portal?: CheckinPortalResponse
    ): Promise<Array<{
        uuid: string
        typeName: string
        renderedHtml: string
    }>> {
        const resolved = portal ?? await this.getPortal(reservationUuid)
        const all = resolved.documents ?? []
        if (all.length === 0) return []
        // `documents[]` trae documentos de la PROPIEDAD: se deja solo el contrato
        // que el backend eligió para esta reserva (ver `selectReservationDocuments`).
        // Se filtra ANTES de renderizar, para no pedir el HTML de los demás.
        const signedContractAvailable = !!resolved.contract?.signedContractUrl
        const docList = selectReservationDocuments(
            all,
            // Con el contrato firmado disponible no se lista ninguna copia sin
            // firma: no hace falta preguntar cuál es.
            signedContractAvailable ? { kind: "none" } : await this.resolveContractDocument(reservationUuid, resolved),
            { signedContractAvailable },
        )

        const rendered = await Promise.allSettled(
            docList.map(async (doc) => {
                const html = await this.renderDocument(reservationUuid, doc.uuid)
                return { uuid: doc.uuid, typeName: localizeDocumentType(doc.type), renderedHtml: html }
            })
        )

        return rendered
            .filter((r): r is PromiseFulfilledResult<{ uuid: string; typeName: string; renderedHtml: string }> =>
                r.status === "fulfilled"
            )
            .map(r => r.value)
    }

    /**
     * El contrato que el backend eligió para esta reserva, en tres resultados
     * que no se mezclan (ver `ContractDocumentResolution`):
     * - el portal lo dice (`contract.documentUuid`) o `contract/preview` (§5)
     *   trae `agreement.uuid` → `selected`;
     * - sin contrato digital (`signingProvider: null`) o `agreement: null`
     *   (`guarantee_only`) → `none`;
     * - `contract/preview` falla (422 en una reserva ya cerrada, red) → `unknown`.
     */
    private async resolveContractDocument(
        reservationUuid: string,
        portal: CheckinPortalResponse,
    ): Promise<ContractDocumentResolution> {
        const contract = portal.contract
        const fromPortal = contract?.documentUuid ?? contract?.document_uuid ?? null
        if (fromPortal) return { kind: "selected", uuid: fromPortal }
        if (!contract?.signingProvider) return { kind: "none" }
        try {
            const preview = await this.getContractPreview(reservationUuid)
            return preview.agreement?.uuid ? { kind: "selected", uuid: preview.agreement.uuid } : { kind: "none" }
        } catch {
            return { kind: "unknown" }
        }
    }

    // ── Property Documents (guest view) ──
    // Checkin-scoped endpoints — work with the app token, no PM session needed.

    /**
     * GET /checkin/{reservationUuid}/documents/{documentUuid}/render
     * Returns the document HTML with shortcodes replaced with reservation data.
     */
    async renderDocument(reservationUuid: string, documentUuid: string): Promise<string> {
        const headers: Record<string, string> = { "Accept": "application/json" }
        const res = await fetch(
            `${API_BASE}/checkin/${reservationUuid}/documents/${documentUuid}/render`,
            { headers, cache: "no-store" }
        )
        if (!res.ok) {
            const err = await res.json().catch(() => ({}))
            throw this.buildHttpError(res.status, err, res.headers)
        }
        const json = await res.json() as RawPayload
        const data = pick(json, "data") as RawPayload
        const rendered = pick(data, "rendered") ?? pick(json, "rendered")
        return typeof rendered === "string" ? rendered : ""
    }

    /**
     * Absolute URL of the SIGNED contract PDF (with signature + legal evidence page).
     * GET /checkin/{reservationUuid}/contract/signed — public, byte stream.
     */
    getSignedContractUrl(reservationUuid: string): string {
        return `${API_BASE}/checkin/${reservationUuid}/contract/signed`
    }

    /**
     * Abre el PDF del contrato FIRMADO en una pestaña nueva.
     *
     * Se descarga con fetch en vez de navegar a la URL porque este endpoint no
     * siempre devuelve un PDF: §4 del contrato lista un 422 ("la configuración
     * del contrato cambió desde que se firmó" — el drift que el backend dejó
     * como gap vigente) y un 404, ambos en JSON. Navegando, el huésped terminaba
     * mirando `{"message":"..."}` crudo en una pestaña en blanco; así el llamador
     * recibe un error con `status` y puede decirle qué pasó.
     */
    async openSignedContract(reservationUuid: string): Promise<void> {
        const res = await fetch(this.getSignedContractUrl(reservationUuid), {
            headers: { Accept: "application/pdf" },
            cache: "no-store",
        })
        if (!res.ok) {
            const err = await res.json().catch(() => ({}))
            throw this.buildHttpError(res.status, err, res.headers)
        }
        const objectUrl = URL.createObjectURL(await res.blob())
        window.open(objectUrl, "_blank")
        setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000)
    }

    /**
     * GET /checkin/{reservationUuid}/documents/{documentUuid}/pdf
     * Fetches the rendered PDF as a Blob and opens it in a new tab.
     */
    async openDocumentPdf(reservationUuid: string, documentUuid: string): Promise<void> {
        const headers: Record<string, string> = { "Accept": "application/pdf" }
        const res = await fetch(
            `${API_BASE}/checkin/${reservationUuid}/documents/${documentUuid}/pdf`,
            { headers, cache: "no-store" }
        )
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const blob = await res.blob()
        const objectUrl = URL.createObjectURL(blob)
        window.open(objectUrl, "_blank")
        setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000)
    }

    // ── Métodos eliminados ──────────────────────────────────────────────────
    // `getFaceMatchResult`, `getActiveAutomations` y `saveSecondaryGuest`
    // apuntaban a rutas que NO existen en el backend (`/guest/{uuid}/facematch`,
    // `/automations`, `/s/{token}/guest`): el grupo `checkin` publica 21
    // endpoints y ninguno es ese. No tenían un solo llamador, pero seguían
    // ofreciéndose como si fueran API vigente. `getReservation`,
    // `getReservationByExternal`, `getSecondaryGateStatus` y
    // `pollGuestVerification` sí existían pero también estaban sin uso, y los dos
    // últimos leían mal el portal (`registeredGuests` sin comprobar
    // `portalStatus`, y `isCompleted` —check-in terminado— como si fuera el
    // estado de verificación). Se borran en vez de arreglarse: lo vigente es
    // `getPortal()` + `checkinServerService.getSecondaryGateStatus()`.

    /**
     * Builds the `X-Checkin-Verification-Token` header when a recurring guest
     * already proved contact possession this session (OTP plan 20260731 §"Endpoints
     * que ahora exigen el token"). Returns {} when no token is stored — the header
     * is simply omitted, which is a no-op for guests who never needed one (new
     * guests, or fresh Didit/OCR verification this same session).
     */
    private withVerificationToken(reservationUuid: string, guestUuid: string): Record<string, string> {
        const token = getVerificationToken(reservationUuid, guestUuid)
        // Enviar el token ES usarlo: el backend renueva su TTL deslizante con
        // cada request que pasa el gate (2026-08-24), y acá se espeja en la
        // copia local. Si la petición termina en 401, la recuperación borra el
        // token igual — extender de más converge siempre al mismo camino.
        if (token) touchVerificationToken(reservationUuid, guestUuid)
        return token ? { "X-Checkin-Verification-Token": token } : {}
    }

    /**
     * Helper for GET requests with app token only.
     * Guest-facing checkin endpoints must use the app token, NOT the session token,
     * because an admin user being logged in would otherwise send their session token → 403.
     */
    private async getWithAppToken<T>(url: string, extraHeaders?: Record<string, string>): Promise<T> {
        const headers: Record<string, string> = {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "Accept-Language": "es",
            "X-Locale": "es",
            ...extraHeaders,
        }
        const response = await fetchPollingRead(url, { headers, cache: "no-store" })
        if (!response.ok) {
            const err = await response.json().catch(() => ({}))
            throw this.buildHttpError(response.status, err, response.headers)
        }
        const json = await response.json()
        return (json.data ?? json) as T
    }

    /**
     * Builds an Error enriched with `status` and `errors` so screens can
     * branch on HTTP status (403/409/422...) and show field-level errors.
     *
     * `headers` es opcional y solo se usa para rescatar `Retry-After`: el 429 del
     * throttle de Laravel (§8/§9 del contrato) NO trae `retryAfter` en el body,
     * a diferencia del 429 lógico del propio challenge. Sin este dato la pantalla
     * del OTP tenía que inventar una espera, y la que inventaba era de 15 minutos
     * para un bloqueo que en realidad dura uno.
     */
    private buildHttpError(status: number, body: unknown, headers?: Headers): CheckinApiError {
        const payload = (body ?? {}) as Record<string, unknown>
        // Some Laravel/BFF versions wrap the OCR error in `data`. Normalize both
        // shapes here so the screen never loses errorType or the actionable
        // validation message merely because an intermediary wrapped the body.
        const nested = payload.data && typeof payload.data === "object"
            ? payload.data as Record<string, unknown>
            : {}
        const details = payload.errors && typeof payload.errors === "object"
            ? payload.errors
            : nested.errors && typeof nested.errors === "object"
                ? nested.errors
                : undefined
        const firstValidationMessage = details
            ? Object.values(details as Record<string, unknown>)
                .flatMap((value) => Array.isArray(value) ? value : [value])
                .find((value): value is string => typeof value === "string" && value.trim().length > 0)
            : undefined
        const explicitMessage = typeof payload.message === "string" && payload.message
            ? payload.message
            : typeof nested.message === "string" && nested.message
                ? nested.message
                : undefined
        const message = explicitMessage ?? firstValidationMessage ?? "Error en la solicitud"
        const error = new Error(message) as CheckinApiError
        error.status = status
        if (details) {
            error.errors = details as Record<string, string[]>
        }
        // OCR / document-verification failures carry a structured shape:
        // { errorType, failedFields:[{field, reason, confidence}], message }
        const errorType = payload.errorType ?? payload.error_type ?? nested.errorType ?? nested.error_type
        if (typeof errorType === "string") error.errorType = errorType
        // Strings (captura 2026-09-27) u objetos (OCR): una sola forma interna.
        const failedFields = normalizeFailedFields(
            payload.failedFields ?? payload.failed_fields ?? nested.failedFields ?? nested.failed_fields,
        )
        if (failedFields.length > 0) error.failedFields = failedFields
        // Contact-challenge OTP errors (backend plan 20260731): { code, message,
        // attemptsRemaining? } (422) or { code, message, retryAfter? } (429).
        if (typeof payload.code === "string") error.code = payload.code
        // Alojamiento o propiedad inactivos (contrato 2026-10-27): una sola
        // señal para todo el portal, en vez de un manejo en cada pantalla.
        signalIfListingInactive(error)
        if (typeof payload.attemptsRemaining === "number") error.attemptsRemaining = payload.attemptsRemaining
        // Subida OCR (§17, 2026-10-03): todo 422 trae el estado de la verificación.
        const verification = readUploadVerification(payload.verification ?? nested.verification)
        if (verification) error.verification = verification
        if (typeof payload.retryAfter === "number") {
            error.retryAfter = payload.retryAfter
        } else {
            const header = Number(headers?.get("Retry-After"))
            if (Number.isFinite(header) && header > 0) error.retryAfter = header
        }
        return error
    }

    /**
     * Helper for POST requests with app token only.
     * Guest-facing checkin endpoints must use the app token, NOT the session token,
     * because an admin user being logged in would otherwise send their session token → 403.
     */
    private async postWithAppToken<T>(url: string, body: unknown, extraHeaders?: Record<string, string>): Promise<T> {
        const headers: Record<string, string> = {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "Accept-Language": "es",
            "X-Locale": "es",
            ...extraHeaders,
        }
        const response = await fetch(url, {
            method: "POST",
            headers,
            body: JSON.stringify(body),
            cache: "no-store",
        })
        if (!response.ok) {
            const err = await response.json().catch(() => ({}))
            throw this.buildHttpError(response.status, err, response.headers)
        }
        const json = await response.json()
        return (json.data ?? json) as T
    }

}

export const checkinService = new CheckinService()
