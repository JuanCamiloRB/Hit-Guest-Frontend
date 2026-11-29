/**
 * Traduce la máquina de estados `verification` del backend (§A del contrato de
 * endpoints) a la decisión que el front tiene que tomar.
 *
 * Vive acá y no dentro del servicio por la misma razón que
 * `complete-failure.ts`: es una regla de negocio pura —15 estados posibles, con
 * un orden de evaluación que importa— y dentro del servicio HTTP no se podía
 * probar sin simular la red. El servicio se queda con el transporte; esta
 * función, con el significado.
 *
 * El orden replica el de `buildGuestVerificationStatus()` en backend: primero
 * los terminales, después los que exigen una acción distinta a esperar, y solo
 * al final el "seguir sondeando".
 */

import type { VerificationResultResponse } from "../types/checkin"

/** Lo que el backend expone del estado de verificación, tal como llega. */
interface RawVerification {
    status?: string
    currentStep?: string
    sessionType?: "biometric" | "kyc" | null
    session_type?: "biometric" | "kyc" | null
    isStale?: boolean
    is_stale?: boolean
    verificationUrl?: string | null
    verification_url?: string | null
    // Contrato 2026-09-02 (in_review reintentable) — aditivos: un backend
    // anterior no los manda y el reconciliador cae al comportamiento previo.
    canRetry?: boolean
    can_retry?: boolean
    attemptsRemaining?: number
    attempts_remaining?: number
    failureReason?: string | null
    failure_reason?: string | null
    // Contrato 2026-11-26: lo que se le dijo al huésped, ya traducido.
    failureMessages?: unknown
    failure_messages?: unknown
}

/**
 * `failureMessages[].message` sin vacíos ni duplicados. Acepta también una
 * lista de textos sueltos. `undefined` si no queda ninguno: el que llama cae al
 * copy local, nunca a un mensaje vacío.
 */
export function readFailureMessages(raw: unknown): string[] | undefined {
    if (!Array.isArray(raw)) return undefined
    const messages: string[] = []
    for (const item of raw) {
        const text = typeof item === "string"
            ? item
            : item && typeof item === "object" ? (item as { message?: unknown }).message : undefined
        if (typeof text !== "string") continue
        const trimmed = text.trim()
        if (trimmed !== "" && !messages.includes(trimmed)) messages.push(trimmed)
    }
    return messages.length > 0 ? messages : undefined
}

export function normalizeVerificationResult(raw: unknown): VerificationResultResponse {
    const body = (raw ?? {}) as Record<string, unknown>

    // Forma plana legacy — se respeta tal cual, con los mensajes normalizados.
    if (body.status === "verified" || body.status === "kyc_required" || body.status === "failed") {
        const legacy = { ...body } as unknown as VerificationResultResponse
        const legacyMessages = readFailureMessages(body.failureMessages ?? body.failure_messages)
        if (legacyMessages) legacy.failureMessages = legacyMessages
        else delete legacy.failureMessages
        return legacy
    }

    const v = ((body.verification as RawVerification | undefined) ?? body) as RawVerification
    // Didit usa `Approved`; el portal suele usar `approved`. La capitalización
    // no puede decidir si una identidad ya aprobada se muestra como error/espera.
    const status = v.status?.trim().toLowerCase()
    const currentStep = v.currentStep?.trim().toLowerCase()
    const sessionType = v.sessionType ?? v.session_type
    const verificationUrl = v.verificationUrl ?? v.verification_url
    const isStale = v.isStale ?? v.is_stale ?? false
    const canRetry = v.canRetry ?? v.can_retry
    const attemptsRemaining = v.attemptsRemaining ?? v.attempts_remaining
    const backendFailureReason = v.failureReason ?? v.failure_reason ?? undefined
    const failureMessages = readFailureMessages(v.failureMessages ?? v.failure_messages)
    // Solo se agrega si vino: las pruebas y los consumidores comparan la forma.
    const withMessages = failureMessages ? { failureMessages } : {}

    // El check-in ya terminado gana sobre todo lo demás, igual que en backend
    // (`is_checkin_completed` es la primera rama de `buildGuestVerificationStatus`).
    if (status === "completed" || currentStep === "completed") {
        return { status: "verified" }
    }

    // El OTP de posesión pendiente se evalúa ANTES que "aprobado", en el mismo
    // orden que el backend y por el mismo motivo que él documenta: no reportar
    // 'approved'/'form' prematuramente mientras el huésped no probó que sigue
    // teniendo acceso al correo. Al revés, una respuesta que trajera ambas cosas
    // mandaría al formulario a alguien cuya posesión no está probada — y los
    // endpoints que siguen la exigen igual, con un 401.
    if (status === "contact_challenge_pending" || currentStep === "contact_challenge") {
        return { status: "contact_challenge" }
    }

    // Exoneración del PM (contrato 2026-09-08): avanza como verificado — misma
    // directiva, mismo destino — pero con la marca que les permite a las
    // pantallas callar el cartel de éxito. Va ANTES del chequeo de `form`
    // porque `waived` llega justamente con `currentStep: "form"` y esa rama lo
    // convertía en un «verificado» que el backend nunca afirmó.
    if (status === "waived") {
        return { status: "verified", waived: true }
    }

    // Captura sin verificación (contrato 2026-09-27): llega con `currentStep:
    // "form"` y `verifiedAt: null`. Mismo destino que un verificado, con la
    // marca que deja a las pantallas callar cualquier «verificado». Va antes
    // del chequeo de `form` por la misma razón que `waived`.
    if (status === "document_captured") {
        return { status: "verified", captured: true }
    }

    if (currentStep === "form" || status === "approved" || status === "verified") {
        return { status: "verified" }
    }

    // El rechazo de OCR es reintentable de inmediato con mejores fotos; el de
    // Didit no. Ambos llegan con currentStep "rejected", así que sin mirar el
    // `status` se mandaba al huésped de OCR a contactar al anfitrión cuando solo
    // necesitaba repetir la foto.
    if (status === "ocr_rejected") {
        return {
            status: "failed",
            retryable: canRetry ?? true,
            failureReason: backendFailureReason ?? "ocr_rejected",
            attemptsRemaining,
            ...withMessages,
        }
    }
    if (currentStep === "rejected" || status === "rejected" || status === "fail" || status === "expired") {
        // Contrato 2026-09-02: `in_review` y `abandoned` llegan acá con
        // `currentStep: "rejected"` y `canRetry: true` — dejaron de ser espera y
        // rechazo permanente respectivamente. `canRetry` decide entre reparable y
        // definitivo; ausente (backend anterior), se conserva el comportamiento
        // previo: estos estados eran terminales sin reintento.
        const legacyReason = status === "fail" || status === "expired" || status === "rejected"
            ? status
            : "rejected"
        return {
            status: "failed",
            retryable: canRetry ?? false,
            failureReason: backendFailureReason ?? legacyReason,
            attemptsRemaining,
            ...withMessages,
        }
    }

    // La creación de la sesión KYC falló. La `verificationUrl` que pueda venir
    // acá es la del biométrico YA CONSUMIDO — relanzarla da 403 en Didit. La
    // única salida es volver a /identify, donde el backend la reintenta sin
    // pedirle al huésped repetir el reconocimiento facial.
    if (status === "kyc_session_failed") {
        return { status: "restart_required" }
    }

    // El backend decide cuándo una espera quedó huérfana. No se replica acá su
    // ventana (10 minutos por defecto): `isStale` es la única señal para dejar
    // de bloquear al huésped y enviarlo a soporte.
    if (isStale) {
        return { status: "stale" }
    }

    // La escalada a documento no se deduce de `pass`: tras aprobar biometría el
    // backend vuelve a `pending` y cambia la etapa a `sessionType:"kyc"`, con
    // una URL nueva. La URL sola tampoco alcanza porque puede ser la sesión
    // biométrica en curso o ya consumida.
    if (sessionType === "kyc" && verificationUrl) {
        return { status: "kyc_required", kycUrl: verificationUrl }
    }

    return { status: "pending" }
}
