"use client"

import { useState, useEffect, useRef } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, Camera, Upload, CheckCircle2, XCircle, RotateCcw, FileText, Clock, IdCard } from "lucide-react"
import { Icon } from "@/components/ui/icon"
import { Note } from "@/components/ui/note"
import { toast } from "sonner"
import { normalizeVerificationResult } from "@/features/checkin/lib/verification-result"
import { checkinService } from "@/features/checkin/services/checkin-service"
import { useIdentifySession } from "@/features/checkin/hooks/useIdentifySession"
import { ProgressBar } from "@/features/checkin/components/ProgressBar"
import { DateField } from "@/features/checkin/components/DateField"
import { isValidDateValue, localDateValue } from "@/features/checkin/lib/date-field"
import {
    attemptsRemainingNotice,
    describeVerificationFailure,
    PASSPORT_SUGGESTION_MESSAGE,
    shouldSuggestPassport,
} from "@/features/checkin/components/verification-failure-meta"
import { exceedsProxyLimit, prepareImageForUpload } from "@/lib/image-upload"
import { ReassuranceTicker } from "@/features/checkin/components/ReassuranceTicker"
import { DIDIT_WAIT_SCRIPT } from "@/features/checkin/lib/reassurance"
import { CatalogService } from "@/features/auth/services/catalog-service"
import type { OCRResult, IdentifySessionData } from "@/features/checkin/types/checkin"
import { describeUndetectedSides, readFailedSides, type DocumentSide } from "@/features/checkin/lib/document-capture"
import { buildCompletedCheckinHref } from "@/features/checkin/lib/success-entry"
import {
    asCheckinError,
    UPLOAD_NETWORK_ERROR,
    UPLOAD_TIMEOUT,
    UPLOAD_TRANSPORT_MESSAGES,
} from "@/features/checkin/lib/checkin-error"
import { diditCompletionAction } from "@/features/checkin/lib/didit-completion"
import type { VerificationResult } from "@didit-protocol/sdk-web"
import { guestFormDraftKey } from "@/features/checkin/lib/guest-form-draft"
import { Button } from "@/components/ui/button"
import { BottomBar } from "@/components/ui/bottom-bar"
import { Progress } from "@/components/ui/progress"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { FileInput } from "@/components/ui/file-input"
import { Heading } from "@/components/ui/heading"
import { FeedbackBanner } from "@/components/ui/feedback-banner"
import { Surface } from "@/components/ui/card"
import { LoadingState, Spinner } from "@/components/ui/loading-state"
import { IconBadge } from "@/components/ui/icon-badge"
import { PhotoPreview } from "@/components/ui/photo-preview"
import { FieldHint } from "@/components/ui/form"

interface VerifyScreenProps {
    reservationUuid: string
    guestUuid: string
    basePath: string
    isSecondary?: boolean
    /** Exact local draft owned by the route; avoids sharing main/secondary OCR edits. */
    formStorageKey?: string
    /** True when redirected back from Didit callback URL — checks localStorage for pending KYC */
    fromCallback?: boolean
    /**
     * Terminal Didit status from `?didit_error=` (declined / expired / abandoned…),
     * set by DiditCallbackClient when the session ends badly. Without it the guest
     * landed back here with no idea why the verification stopped.
     */
    diditError?: string
}

/** Terminal Didit session statuses → what the guest is actually told. */
/**
 * Lo que Didit dijo en el redirect, en palabras del huésped. SOLO describe:
 * si se puede reintentar lo dice el backend (`canRetry`) cuando se reconcilia,
 * así que acá no se promete ningún «intenta de nuevo».
 */
const DIDIT_ERROR_MESSAGES: Record<string, string> = {
    declined: "Didit no aprobó la verificación.",
    rejected: "Didit no aprobó la verificación.",
    expired: "La sesión de verificación venció.",
    abandoned: "La verificación quedó sin completar.",
    failed: "La verificación no pudo completarse.",
}

/**
 * `kyc_session_failed`: el biométrico pasó pero abrir la validación de documento
 * falló. Es recuperable y hay que decir exactamente eso — reiniciar NO cuesta
 * repetir el reconocimiento facial. El mensaje se comparte entre las dos vías
 * que detectan el estado (sondeo del portal y consulta a /verify/result) para
 * que no puedan divergir.
 */
const KYC_RESTART_MESSAGE =
    "No pudimos abrir la validación de tu documento. Intenta de nuevo — no necesitas repetir el reconocimiento facial."

/** How the guest can recover from a document/selfie verification error. */
/**
 * - `sides`: solo la foto del documento señalada (`failedFields`); la otra cara
 *   y la selfie se conservan (foto borrosa, nota de backend 2026-12-01).
 * - `documents`: las fotos del documento (las señaladas o, sin señal, las dos) y la selfie.
 */
type RetryScope = "selfie" | "documents" | "sides" | "all" | "none"

/**
 * OCR / face-comparison errorType → recovery UX. `retry` decides which files we
 * keep: face failures only reset the selfie (documents are re-sent from cache);
 * document-quality failures reset the document photos; hard stops offer no retry.
 * `message` is a fallback — the backend's localized message is preferred when present.
 */
const PHOTOS_TOO_LARGE_MESSAGE =
    "Las fotos pesan demasiado para enviarlas. Vuelve a tomarlas con la cámara del teléfono, sin usar el modo de máxima resolución."

/** Los únicos documentos que se validan; se muestra donde se toman las fotos. */
export const ACCEPTED_DOCUMENTS_NOTICE =
    "Solo aceptamos cédula o pasaporte, originales y vigentes. No aceptamos licencia de conducción ni otros documentos."

const DOC_ERROR_UI: Record<string, { retry: RetryScope; message: string }> = {
    FACE_MISMATCH:              { retry: "selfie",    message: "Tu selfie no coincide con el documento. Tómate otra de frente, con buena luz y sin gafas ni gorra." },
    NO_FACE_DETECTED:           { retry: "selfie",    message: "No detectamos un rostro. Asegúrate de tener buena iluminación y que tu cara esté centrada." },
    SERVICE_UNAVAILABLE:        { retry: "all",       message: "Servicio no disponible. Intenta de nuevo en un momento." },
    // Códigos del front: la subida no obtuvo respuesta (red, tiempo, 5xx de Vercel).
    [UPLOAD_TIMEOUT]:           { retry: "all",       message: UPLOAD_TRANSPORT_MESSAGES[UPLOAD_TIMEOUT] },
    [UPLOAD_NETWORK_ERROR]:     { retry: "all",       message: UPLOAD_TRANSPORT_MESSAGES[UPLOAD_NETWORK_ERROR] },
    CRITICAL_FIELD_ERROR:       { retry: "documents", message: "No pudimos leer el documento. Toma una foto más clara." },
    LOW_QUALITY_IMAGE:          { retry: "documents", message: "La imagen del documento es de baja calidad. Toma una foto más clara." },
    DOCUMENT_NUMBER_UNREADABLE: { retry: "documents", message: "No pudimos leer el número del documento. Toma una foto más clara." },
    DUPLICATE_DOCUMENT:         { retry: "none",      message: "Este documento ya está registrado para otro huésped. Contacta al anfitrión." },
    EXPIRED_DOCUMENT:           { retry: "none",      message: "El documento está vencido. No es posible continuar el registro." },
    DOCUMENT_NUMBER_MISMATCH:   { retry: "none",      message: "El número del documento no coincide con el registrado. Contacta al anfitrión." },
    UNSUPPORTED_DOCUMENT_LAYOUT:{ retry: "documents", message: "Este formato de documento no es compatible con la validación automática. Usa tu pasaporte para continuar." },
    // Contrato 2026-09-27 (captura sin verificación). El mensaje real se compone
    // con el lado señalado en `failedFields`; este es el respaldo.
    DOCUMENT_NOT_DETECTED:      { retry: "documents", message: "No detectamos un documento en la foto. Toma otra con el documento completo y bien iluminado." },
    // Nota de backend 2026-12-01: se rechaza ANTES de leerla y no gasta intento.
    // El `message` del backend ya dice qué foto repetir; este es el respaldo.
    DOCUMENT_IMAGE_BLURRY:      { retry: "sides",     message: "La foto de tu documento se ve borrosa. Tómala de nuevo con buena luz, con el documento apoyado en una superficie y el teléfono quieto. Este intento no cuenta." },
    // Contrato 2026-10-03: el tope de intentos también rige la subida OCR. El
    // backend manda el mismo mensaje que /identify; este es el respaldo.
    VERIFICATION_ATTEMPTS_EXHAUSTED: { retry: "none", message: "Ya usaste todos los intentos de verificación. Contacta al anfitrión para continuar." },
    // GUEST_ALREADY_COMPLETED no está acá a propósito: no es un fallo sino la
    // confirmación de que el check-in ya terminó. `handleUploadError` lo
    // intercepta y lleva a la pantalla de éxito, como hace la identificación.
}

export function VerifyScreen({
    reservationUuid,
    guestUuid,
    basePath,
    isSecondary = false,
    formStorageKey = guestFormDraftKey(reservationUuid, guestUuid),
    fromCallback = false,
    diditError,
}: VerifyScreenProps) {
    const router = useRouter()
    const { load, saveRaw, clear } = useIdentifySession(reservationUuid)

    // Defer localStorage read to client-side to avoid SSR/hydration mismatch.
    // Server has no localStorage → renders null; client loads after mount.
    const [session, setSession] = useState<IdentifySessionData | null>(null)
    const [sessionLoaded, setSessionLoaded] = useState(false)

    const [verificationState, setVerificationState] = useState<"idle" | "verifying" | "polling" | "waiting_portal" | "ocr_confirm" | "failed" | "expired" | "stale">("idle")
    /**
     * Del contrato 2026-09-02: `canRetry` decide entre fallo reparable y
     * definitivo, y `attemptsRemaining` avisa cuando el margen aprieta. Default
     * `true`: los caminos de fallo que no pasan por el reconciliador (didit_error
     * en la URL, 404, portal caído) conservan su botón de siempre.
     */
    const [failureRetryable, setFailureRetryable] = useState(true)
    const [failureAttemptsRemaining, setFailureAttemptsRemaining] = useState<number | undefined>(undefined)
    // Contrato 2026-11-29: rechazos por calidad de foto que cuenta el backend en
    // esta reserva (llega en el 422 de la subida OCR). Con `documentSlug` decide
    // si se sugiere el pasaporte. Didit queda fuera: allí el huésped elige el
    // documento dentro del widget.
    const [qualityRejections, setQualityRejections] = useState<number | undefined>(undefined)
    const [progress, setProgress] = useState(0)
    const [frontFile, setFrontFile] = useState<File | null>(null)
    const [backFile, setBackFile] = useState<File | null>(null)
    // Selfie for face comparison (v4.7). Cached alongside the documents so a
    // FACE_MISMATCH retry only re-shoots the selfie, never the document.
    const [selfieFile, setSelfieFile] = useState<File | null>(null)
    // Sub-step within the document_upload flow: capture documents first, selfie last.
    const [captureStep, setCaptureStep] = useState<"documents" | "selfie">("documents")
    // errorType from the last failed upload — drives the retry affordance.
    const [docErrorType, setDocErrorType] = useState<string | null>(null)
    /** Lados que el último rechazo señaló (`failedFields`): su recuadro dice por qué repetirlos. */
    const [retakeSides, setRetakeSides] = useState<DocumentSide[]>([])
    const blurrySide = (side: DocumentSide) => docErrorType === "DOCUMENT_IMAGE_BLURRY" && retakeSides.includes(side)
    const [ocrResult, setOcrResult] = useState<OCRResult | null>(null)
    // Stores the active Didit session step for copy/UX purposes
    const [diditStep, setDiditStep] = useState<"biometric" | "kyc">("biometric")
    /**
     * Lo que Didit dijo en el redirect (`?didit_error=`). Es una PISTA, no el
     * veredicto: el backend decide con el webhook, y `/verify/result` trae
     * `canRetry`, `failureReason` y `attemptsRemaining`. Se muestra mientras
     * se confirma y desaparece con el resultado real.
     */
    const [diditHint, setDiditHint] = useState<string | null>(null)
    // Current portal verification.status — used to display contextual message while polling
    const [portalVerifStatus, setPortalVerifStatus] = useState<string>("")
    // Identification number used in IdentifyScreen, stored via localStorage to drive mock routing
    const [identTrigger, setIdentTrigger] = useState<string>("")
    // Whether the selected document type requires a back image (false = single-sided like passport)
    // Del catálogo de tipos de documento: aplica al flujo OCR. En captura manda
    // la directiva del backend (ver `requiresBackImage` derivado más abajo).
    const [catalogRequiresBackImage, setCatalogRequiresBackImage] = useState<boolean>(true)
    // `slug` del tipo de documento registrado (`cc`, `ti`, `passport`…); `null` = no se sabe.
    const [documentSlug, setDocumentSlug] = useState<string | null>(null)
    // Backend-provided (localized) reason the verification failed — shown on the failed screen.
    const [failureMessage, setFailureMessage] = useState<string | null>(null)

    // Edit state for OCR confirmation (includes expirationDate for identificationExpiryDate)
    const [editOcr, setEditOcr] = useState({
        firstName: "",
        lastName: "",
        documentNumber: "",
        dateOfBirth: "",
        expirationDate: "",
    })

    const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null)
    /** Token de la corrida de sondeo vigente — ver `startPortalPolling`. */
    const pollGenerationRef = useRef<object | null>(null)
    // Last Didit session URL we launched — the reconcile loop never re-opens it
    // (a consumed session returns 403) and uses it to detect when the backend hands
    // back a genuinely new session (e.g. the document step after the biometric).
    const lastLaunchedUrlRef = useRef<string | null>(null)

    const verification = session?.verification ?? null
    // Contrato 2026-09-27: captura de documento SIN verificación. Comparte la
    // subida con el flujo de IA propia (mismo endpoint, mismos archivos) pero no
    // pide selfie, no confirma datos extraídos (llegan vacíos) y su
    // `requiresBackImage` lo manda el backend en la directiva, no el catálogo.
    const isCaptureMode = verification?.type === "document_capture"
    const isDocumentFlow = verification?.type === "document_upload" || isCaptureMode
    const requiresBackImage = verification?.type === "document_capture"
        ? verification.requiresBackImage
        : catalogRequiresBackImage

    // Copy config per Didit step
    const diditCopy = {
        biometric: {
            title: "Verificación Facial",
            description: "Completa un reconocimiento facial rápido. Si ya estás en Didit con documentos válidos, no necesitas subir nada más.",
            button: "Iniciar Verificación Facial",
        },
        // Contrato 2026-10-08: el huésped que Didit nunca verificó entra DIRECTO a
        // KYC (documento + una selfie con liveness, en una sola sesión). Ya no es
        // «el paso adicional» después del facial.
        kyc: {
            title: "Verifica tu Documento",
            description: "Verifica tu identidad en un solo proceso: fotografía tu documento por ambos lados (cuando aplique) y toma una selfie para confirmar que eres el titular.",
            button: "Iniciar Verificación de Documento",
        },
    } as const

    // Load identification type catalog to determine if back image is required.
    // identificationTypeId comes from the saved session; fallback to prefilledData
    // for sessions saved before this change was deployed.
    useEffect(() => {
        const catalogs = new CatalogService()
        catalogs.getIdentificationTypesV2().then(types => {
            if (types.length === 0) return
            const sessionData = load(guestUuid || undefined)
            const typeId =
                sessionData?.identificationTypeId ??
                (sessionData?.formSchema?.prefilledData?.identificationTypeId as number | undefined)
            if (typeId) {
                const match = types.find(t => t.id === Number(typeId))
                if (match) {
                    setCatalogRequiresBackImage(match.requiresBackImage)
                    setDocumentSlug(match.slug ?? null)
                }
            }
        }).catch(() => {
            // Fallback: keep requiresBackImage=true (show both fields by default)
        })
    }, [guestUuid]) // eslint-disable-line react-hooks/exhaustive-deps

    // Load session from localStorage after mount (avoids SSR hydration mismatch).
    // Also: if this is a Didit callback redirect without guest_uuid in the URL,
    // recover it from the 'checkin-pending-didit' key and self-redirect.
    //
    // El setState síncrono acá es deliberado: localStorage no existe en el
    // servidor, así que leerlo en el render rompería la hidratación.
    useEffect(() => {
        if (fromCallback && !guestUuid) {
            // Didit redirected to /verify?from_didit_callback=1 without guest_uuid.
            // Recover guest context from the pending-didit key set by launchDiditSession.
            try {
                const pending = JSON.parse(localStorage.getItem('checkin-pending-didit') || 'null')
                if (pending?.reservationUuid === reservationUuid && pending?.guestUuid) {
                    router.replace(
                        `${basePath}/verify?from_didit_callback=1&guest_uuid=${pending.guestUuid}`
                    )
                    return // wait for re-render with guestUuid populated
                }
            } catch {}
        }

        // The URL identifies the guest. Loading only by reservation here could
        // hydrate this page with another guest's last provider directive.
        const loadedSession = load(guestUuid || undefined)
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSession(loadedSession)

        setSessionLoaded(true)
    }, [fromCallback, guestUuid, reservationUuid, basePath, router, load])

    // Mismo motivo que el efecto de arriba: lee localStorage y traduce los
    // parámetros de la URL del callback a estado inicial de la pantalla.
    useEffect(() => {
        if (!sessionLoaded) return
        if (!guestUuid) {
            router.replace(`${basePath}/identify`)
        }
        // Load identification trigger for mock routing
        try {
            const triggerKey = `checkin-ident-trigger-${reservationUuid}-${guestUuid}`
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setIdentTrigger(localStorage.getItem(triggerKey) || '')
        } catch {}
        // La etapa la decide el backend; una sesión reanudada puede ser KYC.
        if (verification && verification.type === 'session') {
            setDiditStep(verification.sessionType)
        }
        // A callback remount and a direct reopen both lose the in-memory ref. The
        // persisted marker is proof that THIS browser already launched a Didit
        // session for this reservation+guest, so both entries must reconcile with
        // `/verify/result` instead of rendering the stale directive from /identify.
        let shouldResumePolling = fromCallback
        try {
            const pending = JSON.parse(localStorage.getItem("checkin-pending-didit") || "null")
            if (
                pending?.reservationUuid === reservationUuid
                && pending?.guestUuid === guestUuid
                && typeof pending?.launchedUrl === "string"
            ) {
                lastLaunchedUrlRef.current = pending.launchedUrl
                if (pending.step === "biometric" || pending.step === "kyc") {
                    setDiditStep(pending.step)
                }
                shouldResumePolling = true
            } else if (fromCallback && verification?.type === "session") {
                // `fromCallback` means this locally persisted session was just
                // consumed. This fallback also protects Safari/private-mode
                // callbacks where persisting the pending key was unavailable.
                lastLaunchedUrlRef.current = verification.url
            }
        } catch {
            if (fromCallback && verification?.type === "session") {
                lastLaunchedUrlRef.current = verification.url
            }
        }
        // Lo que Didit dijo en el redirect (`?didit_error=`) es una PISTA, no el
        // veredicto: el backend decide con el webhook y `/verify/result` trae
        // `canRetry`, `failureReason` y `attemptsRemaining`. Se reconcilia
        // SIEMPRE, también sin sesión ni marcador local (otro navegador, modo
        // privado, contexto vencido): el sondeo solo necesita los ids de la ruta.
        // Antes, en ese caso, se sentenciaba el fallo con un texto fijo.
        if (diditError) {
            setDiditHint(
                DIDIT_ERROR_MESSAGES[diditError.toLowerCase()] ?? "La verificación no pudo completarse.",
            )
            if (!lastLaunchedUrlRef.current && verification?.type === "session") {
                lastLaunchedUrlRef.current = verification.url
            }
            startPortalPolling()
        } else if (shouldResumePolling) {
            // Redirected back from Didit or reopened after launching it — reconcile
            // immediately against the backend-owned verification state.
            startPortalPolling()
        }
        return () => {
            pollGenerationRef.current = null
            if (pollingRef.current) clearTimeout(pollingRef.current)
            import('@didit-protocol/sdk-web').then(({ DiditSdk }) => {
                if (DiditSdk.shared.isPresented) DiditSdk.shared.destroy()
            }).catch(() => {})
        }
        // A propósito no se incluye `startPortalPolling`: se recrea en cada
        // render, así que incluirlo reiniciaría el sondeo continuamente — que es
        // justo lo que este efecto arranca. `diditError`/`fromCallback` vienen de
        // la URL y no cambian sin navegar.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [guestUuid, basePath, router, sessionLoaded])

    // Se declaran como `function` a propósito: `startPortalPolling` y
    // `launchDiditSession` se llaman mutuamente (el sondeo puede abrir la sesión
    // de documento, y el `onComplete` de esa sesión vuelve a sondear). Con `const`,
    // una de las dos referencia siempre a la otra antes de su declaración —
    // funcionaba solo porque ambas se invocan de forma asíncrona. Las
    // declaraciones de función se elevan y quitan esa dependencia del orden.
    // ── Portal Polling (v4.3) ──
    // After Didit completes, /verify/result drives the verification state with
    // exponential backoff. The broad portal read runs independently only to
    // detect reservation availability and provide contextual copy.
    function startPortalPolling() {
        setVerificationState("waiting_portal")
        setProgress(50)
        let currentInterval = 2000
        // Keep feedback responsive after returning from Didit. The backend owns
        // business staleness (`isStale`); this cap only limits how long the guest
        // waits between fresh observations of that state.
        const MAX_INTERVAL = 5000
        if (pollingRef.current) clearTimeout(pollingRef.current)

        /**
         * Marca de generación del sondeo.
         *
         * Limpiar `pollingRef` no alcanza: si el desmontaje (o un relanzamiento)
         * ocurre mientras `poll()` está esperando una respuesta, el timer que se
         * cancela es el VIEJO — la petición en vuelo termina después, llama a
         * `scheduleNext()` y programa uno NUEVO que ya nadie va a limpiar. Ese
         * sondeo zombi sigue pegándole a la API y escribiendo estado sobre una
         * pantalla desmontada. Cada arranque toma su propio token y cualquier
         * continuación comprueba que siga siendo la vigente antes de actuar.
         */
        const generation = {}
        pollGenerationRef.current = generation
        const isCurrent = () => pollGenerationRef.current === generation

        // Portal is a broader fallback projection and may be much slower. Keep at
        // most one request in flight. It only guards reservation availability and
        // supplies status copy; /verify/result is the documented verification
        // state source, so the two projections cannot race to choose navigation.
        let portalReadInFlight = false

        const stopPolling = () => {
            if (isCurrent()) pollGenerationRef.current = null
        }

        /** Applies the same backend state machine regardless of which read saw it first. */
        const applyOutcome = (
            outcome: ReturnType<typeof normalizeVerificationResult>,
        ): boolean => {
            if (!isCurrent()) return true

            if (outcome.status === "kyc_required" && outcome.kycUrl) {
                // The same URL is the consumed/current session, not a new KYC step.
                if (outcome.kycUrl === lastLaunchedUrlRef.current) return false
                toast.info("Necesitamos validar tu documento de identidad.")
                void launchDiditSession(outcome.kycUrl, "kyc")
                return true
            }
            if (outcome.status === "verified") {
                setProgress(100)
                handleVerificationSuccess(outcome.waived === true || outcome.captured === true)
                return true
            }
            if (outcome.status === "restart_required") {
                stopPolling()
                setFailureMessage(KYC_RESTART_MESSAGE)
                setVerificationState("failed")
                return true
            }
            if (outcome.status === "stale") {
                stopPolling()
                setVerificationState("stale")
                return true
            }
            if (outcome.status === "contact_challenge") {
                stopPolling()
                router.replace(`${basePath}/contact-challenge?guest_uuid=${guestUuid}`)
                return true
            }
            if (outcome.status === "failed") {
                stopPolling()
                const retryable = outcome.retryable ?? false
                // Contrato 2026-11-26: el backend dice qué falló en ESTE intento
                // (qué datos no se leyeron, junto a qué etiqueta se buscó el
                // número). Ese texto gana; el copy local por motivo es el respaldo.
                const msg = outcome.failureMessages?.join(" ")
                    || describeVerificationFailure(outcome.failureReason, retryable)
                setFailureMessage(msg)
                setFailureRetryable(retryable)
                setFailureAttemptsRemaining(outcome.attemptsRemaining)
                setVerificationState("failed")
                toast.error(msg)
                return true
            }
            return false
        }

        const observePortal = async () => {
            try {
                const portal = await checkinService.getPortal(reservationUuid)
                if (!isCurrent()) return
                if (portal.portalStatus) {
                    stopPolling()
                    setVerificationState("failed")
                    setFailureMessage(portal.message || "Esta reserva ya no está disponible. Contacta al anfitrión.")
                    return
                }
                const verif = portal.registeredGuests.find(g => g.uuid === guestUuid)?.verification
                if (!verif) return
                setPortalVerifStatus(verif.status)
            } catch {
                // A failed broad projection must not delay or cancel the lightweight read.
            }
        }

        const observeVerificationResult = async () => {
            try {
                const result = await checkinService.checkVerificationResult(
                    reservationUuid, guestUuid, identTrigger,
                )
                if (!isCurrent()) return
                applyOutcome(result)
            } catch (raw: unknown) {
                if (!isCurrent()) return
                const error = asCheckinError(raw)
                // Contract: 404 means the reservation or the guest-reservation
                // link does not exist. It is not a source-specific capability
                // signal and cannot recover by polling the broad projection.
                if (error.status === 404) {
                    stopPolling()
                    setFailureMessage(error.message || "No encontramos esta verificación. Contacta al anfitrión.")
                    setVerificationState("failed")
                }
            }
        }

        const poll = async () => {
            // Start the broad portal observation detached and deduplicated. The
            // lightweight endpoint controls the cadence, so an initial `pending`
            // response is checked again in 2s even if GET /checkin is still slow.
            if (!portalReadInFlight) {
                portalReadInFlight = true
                void observePortal().finally(() => { portalReadInFlight = false })
            }
            await observeVerificationResult()
            if (isCurrent()) scheduleNext()
        }

        const scheduleNext = () => {
            if (!isCurrent()) return
            pollingRef.current = setTimeout(poll, currentInterval)
            currentInterval = Math.min(currentInterval * 1.5, MAX_INTERVAL)
        }

        // The SDK/callback has already told us the biometric session ended. Read
        // backend state now; only subsequent non-terminal observations back off.
        pollingRef.current = setTimeout(poll, 0)
    }

    /** `silent`: exonerado o capturado — avanza igual, sin cartel de «verificada». */
    function handleVerificationSuccess(silent = false) {
        pollGenerationRef.current = null
        if (pollingRef.current) clearTimeout(pollingRef.current)
        try {
            const pending = JSON.parse(localStorage.getItem("checkin-pending-didit") || "null")
            if (pending?.reservationUuid === reservationUuid && pending?.guestUuid === guestUuid) {
                localStorage.removeItem("checkin-pending-didit")
            }
        } catch {}
        // Un exonerado avanza igual, pero sin el cartel: su identidad NO se
        // verificó y afirmarlo mentiría (QA 3 del contrato 2026-09-08). El
        // contrato pide silencio, no un mensaje alternativo.
        if (!silent) toast.success("Identidad verificada exitosamente")
        setTimeout(() => router.push(`${basePath}/guest?guest_uuid=${guestUuid}`), 600)
    }

    async function launchDiditSession(url: string, step: "biometric" | "kyc") {
        pollGenerationRef.current = null
        if (pollingRef.current) clearTimeout(pollingRef.current)
        // Remember the session we're launching so the reconcile loop never re-opens
        // a consumed session (which Didit rejects with 403).
        lastLaunchedUrlRef.current = url
        setDiditStep(step)
        setVerificationState("polling")
        // `/identify` is only the initial directive. When polling advances from
        // biometric to KYC, persist the new backend-provided directive so a cancel
        // or reload never falls back to the old facial-verification copy/URL.
        if (session) {
            const nextSession: IdentifySessionData = {
                ...session,
                verification: { type: "session", sessionType: step, url },
                timestamp: Date.now(),
            }
            setSession(nextSession)
            saveRaw(nextSession)
        }
        // Persist context so the Didit callback page can redirect back correctly
        try {
            localStorage.setItem('checkin-pending-didit', JSON.stringify({
                reservationUuid,
                guestUuid,
                basePath,
                step,
                launchedUrl: url,
                startedAt: Date.now(),
            }))
        } catch {}
        try {
            const { DiditSdk } = await import('@didit-protocol/sdk-web')
            DiditSdk.shared.onComplete = (result: VerificationResult) => {
                // Close the Didit modal as soon as the session finishes. After completion
                // the SDK can navigate its iframe to the return/callback URL — which 404s
                // (backend domain redirect) and would flash a "404 NOT FOUND" inside the
                // modal. Destroying it here shows our own "Procesando..." screen instead.
                try { if (DiditSdk.shared.isPresented) DiditSdk.shared.destroy() } catch {}
                const action = diditCompletionAction(result)
                if (action === "reconcile") {
                    // `completed` is the SDK success signal. Its session.status can still
                    // be `Pending` (the SDK even defaults to it when Didit omits status),
                    // so it must not gate reconciliation. The backend remains the source
                    // of truth and decides verified / KYC required / rejected.
                    startPortalPolling()
                } else if (action === "cancelled") {
                    // The session remains reusable, but it is no longer waiting for
                    // a completed Didit flow. Remove the polling marker; the idle
                    // screen keeps the persisted canonical directive and lets the
                    // guest resume it explicitly.
                    try {
                        const pending = JSON.parse(localStorage.getItem("checkin-pending-didit") || "null")
                        if (pending?.reservationUuid === reservationUuid && pending?.guestUuid === guestUuid) {
                            localStorage.removeItem("checkin-pending-didit")
                        }
                    } catch {}
                    setVerificationState('idle')
                } else if (action === "expired") {
                    setVerificationState('expired')
                } else {
                    setVerificationState("failed")
                    toast.error("La verificación no fue exitosa. Intenta de nuevo.")
                }
            }
            DiditSdk.shared.startVerification({ url })
        } catch {
            toast.error("Error al iniciar la verificación")
            setVerificationState("idle")
        }
    }

    const handleSessionVerification = () => {
        if (!verification || verification.type !== "session") return
        launchDiditSession(verification.url, verification.sessionType)
    }

    const MAX_FILE_SIZE_MB = 10
    const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024

    /** Documents captured — validate their size, then advance (selfie, or send in capture mode). */
    const handleDocumentsContinue = () => {
        if (!frontFile) {
            toast.error("La foto frontal del documento es obligatoria")
            return
        }
        if (requiresBackImage && !backFile) {
            toast.error("La foto del reverso del documento es obligatoria")
            return
        }
        if (frontFile.size > MAX_FILE_SIZE_BYTES) {
            toast.error(`La foto frontal no puede superar ${MAX_FILE_SIZE_MB}MB`)
            return
        }
        if (backFile && backFile.size > MAX_FILE_SIZE_BYTES) {
            toast.error(`La foto del reverso no puede superar ${MAX_FILE_SIZE_MB}MB`)
            return
        }
        setFailureMessage(null)
        setDocErrorType(null)
        setQualityRejections(undefined)
        if (isCaptureMode) {
            void handleDocumentUpload()
            return
        }
        setCaptureStep("selfie")
    }

    /**
     * Routes a failed upload to the right recovery, keyed by errorType. The backend
     * deletes ALL uploaded files on any failure, so a retry always re-sends the
     * cached documents — for face failures the guest only retakes the selfie.
     */
    const handleUploadError = (raw: unknown) => {
        const e = asCheckinError(raw)
        // `errorType` is the OCR contract; some validation responses expose the
        // same discriminator as `code`. Accept both while backend versions roll.
        const errorType = e.errorType
            ?? (e.code && (DOC_ERROR_UI[e.code] || e.code === "GUEST_ALREADY_COMPLETED") ? e.code : undefined)
        // Contrato 2026-09-27 §2.2: el huésped ya completó su check-in. Mostrarlo
        // como «verificación no exitosa» contradecía el hecho; es la misma
        // recuperación idempotente que /identify ya hace con `isCheckinCompleted`.
        if (errorType === "GUEST_ALREADY_COMPLETED") {
            toast.info("Este check-in ya estaba completado")
            router.push(buildCompletedCheckinHref(basePath, guestUuid, "completion_already_recorded"))
            return
        }
        // Un 413 lo emite el borde de Vercel antes del proxy y del backend: no
        // trae `errorType`, su cuerpo no tiene `message` y nadie lo loguea. Sin
        // esta rama el huésped veía un «Error en la solicitud» sin salida.
        if (e.status === 413) {
            setDocErrorType(null)
            setQualityRejections(undefined)
            setFailureMessage(PHOTOS_TOO_LARGE_MESSAGE)
            setVerificationState("idle")
            setCaptureStep("documents")
            toast.error(PHOTOS_TOO_LARGE_MESSAGE)
            return
        }
        const ui = errorType ? DOC_ERROR_UI[errorType] : undefined
        // Contrato 2026-09-27: `failedFields` señala el LADO sin documento.
        const failedSides = readFailedSides(e.failedFields)
        setRetakeSides(failedSides.length > 0 ? failedSides : ["front", "back"])
        // This new validation exists specifically to tell the guest to switch to
        // a passport. A generic backend 422 message must not erase that recovery.
        const baseMessage = errorType === "UNSUPPORTED_DOCUMENT_LAYOUT"
            ? ui!.message
            : errorType === "DOCUMENT_NOT_DETECTED"
                ? describeUndetectedSides(failedSides)
                : e.message || ui?.message || "No pudimos verificar tu identidad. Intenta de nuevo con fotos más claras."
        // Contrato 2026-10-03: cada 422 de la subida OCR dice si queda reintento.
        // `canRetry: false` es definitivo aunque el motivo sea reparable (la
        // última foto borrosa agota el tope): ofrecer otra toma solo llevaría a
        // VERIFICATION_ATTEMPTS_EXHAUSTED. La captura no es verificación ni tiene
        // tope, así que ahí ese bloque no decide nada.
        const uploadVerification = isCaptureMode ? undefined : e.verification
        const retryClosed = uploadVerification?.canRetry === false
        // Un motivo reparable con el reintento cerrado solo puede ser el tope.
        // Uno ya definitivo (duplicado, vencido) no se atribuye a los intentos.
        const closedByCap = retryClosed && ui?.retry !== "none"
        const message = closedByCap
            ? `${baseMessage} Ya no quedan intentos de verificación; contacta al anfitrión para continuar.`
            : baseMessage
        setDocErrorType(errorType ?? null)
        setFailureMessage(message)
        setQualityRejections(uploadVerification?.qualityRejections)

        // §17 (2026-10-03): «el frontend decide entre reintentar y soporte con
        // `verification.canRetry`». Manda en los DOS sentidos: un motivo que
        // la tabla local da por definitivo (duplicado, vencido, número
        // distinto) se reintenta con otras fotos si el backend lo permite. Sin
        // el bloque (backend anterior) decide la tabla local.
        const scope: RetryScope = retryClosed
            ? "none"
            : uploadVerification?.canRetry === true && ui?.retry === "none"
                ? "documents"
                : ui?.retry ?? "all"
        if (scope === "none") {
            if (retryClosed) setFailureRetryable(false)
            // Hard stop — no retry; the failed screen shows a contact-support message.
            setVerificationState("failed")
            return
        }
        // Retryable: stay in the capture view (idle) so cached files survive.
        // En captura no existe el paso de selfie: toda recuperación vuelve a las fotos.
        if (scope === "selfie" && !isCaptureMode) {
            setSelfieFile(null)
            setCaptureStep("selfie")
        } else if (scope === "documents" || scope === "sides") {
            // Solo el lado señalado; sin señal (contrato OCR), los dos.
            if (failedSides.length === 0 || failedSides.includes("front")) setFrontFile(null)
            if (failedSides.length === 0 || failedSides.includes("back")) setBackFile(null)
            // Una foto borrosa no invalida la selfie: se conserva para no repetirla.
            if (scope === "documents") setSelfieFile(null)
            setCaptureStep("documents")
        } else {
            // "all" (e.g. SERVICE_UNAVAILABLE) — keep every file, let them resubmit.
            setCaptureStep(isCaptureMode ? "documents" : "selfie")
        }
        setVerificationState("idle")
        const attemptsNotice = attemptsRemainingNotice(uploadVerification?.attemptsRemaining)
        toast.error(message, attemptsNotice ? { description: attemptsNotice } : undefined)
    }

    const handleDocumentUpload = async () => {
        if (!frontFile) {
            toast.error("La foto frontal del documento es obligatoria")
            return
        }
        // Defensa adicional por si el catálogo termina de cargar o el estado se
        // restaura mientras el huésped ya está en el paso de la selfie. El
        // backend exige back_image para todo documento que no sea de una cara.
        if (requiresBackImage && !backFile) {
            toast.error("La foto del reverso del documento es obligatoria")
            setCaptureStep("documents")
            return
        }
        if (!isCaptureMode && !selfieFile) {
            toast.error("La selfie es obligatoria")
            return
        }
        if (frontFile.size > MAX_FILE_SIZE_BYTES) {
            toast.error(`La foto frontal no puede superar ${MAX_FILE_SIZE_MB}MB`)
            return
        }
        if (backFile && backFile.size > MAX_FILE_SIZE_BYTES) {
            toast.error(`La foto del reverso no puede superar ${MAX_FILE_SIZE_MB}MB`)
            return
        }
        if (selfieFile && selfieFile.size > MAX_FILE_SIZE_BYTES) {
            toast.error(`La selfie no puede superar ${MAX_FILE_SIZE_MB}MB`)
            return
        }
        setFailureMessage(null)
        setDocErrorType(null)
        setQualityRejections(undefined)
        setVerificationState("verifying")
        try {
            // Las fotos se recomprimen acá: el proxy corta la petición cerca de 4 MB
            // (tope propio: 3,5 MB) y
            // tres fotos de teléfono lo superan sin que ningún log lo registre
            // (ver `src/lib/image-upload.ts`). Las originales se conservan en
            // memoria por si hay que reintentar.
            const [front, back, selfie] = await Promise.all([
                prepareImageForUpload(frontFile),
                backFile ? prepareImageForUpload(backFile) : null,
                !isCaptureMode && selfieFile ? prepareImageForUpload(selfieFile) : null,
            ])
            if (exceedsProxyLimit([front, back, selfie])) {
                // El navegador no pudo reducirlas (formato que no decodifica, foto
                // enorme): nada sale hacia el backend. Antes solo había un toast que
                // se iba y el huésped no sabía qué hacer; el aviso queda a la vista.
                setDocErrorType(null)
                setQualityRejections(undefined)
                setFailureMessage(PHOTOS_TOO_LARGE_MESSAGE)
                setVerificationState("idle")
                // Si los documentos solos caben, la que sobra es la selfie: se
                // vuelve a ese paso sin ella, para que el huésped no reenvíe la misma.
                if (selfie && !exceedsProxyLimit([front, back])) {
                    setSelfieFile(null)
                    setCaptureStep("selfie")
                } else {
                    setCaptureStep("documents")
                }
                toast.error(PHOTOS_TOO_LARGE_MESSAGE)
                return
            }

            const formData = new FormData()
            formData.append("front_image", front) // snake_case — multipart has no auto-conversion
            if (back) formData.append("back_image", back) // snake_case — multipart has no auto-conversion
            // Captura (2026-09-27): sin selfie — si llegara, el backend la ignora.
            if (selfie) formData.append("selfie_image", selfie) // v4.7: face comparison vs. document photo

            const ocr = await checkinService.uploadDocumentImages(reservationUuid, guestUuid, formData)

            if (isCaptureMode) {
                // §2.2: nada leyó el documento (`extractedData` vacío), así que no
                // hay datos que confirmar y la pantalla de OCR mentiría (y bloquea
                // sin fecha de nacimiento). Se guarda lo que el huésped ya declaró
                // como base del formulario —sin pisar un borrador suyo— y se avanza.
                try {
                    if (!localStorage.getItem(formStorageKey)) {
                        localStorage.setItem(formStorageKey, JSON.stringify(ocr.formSchema?.prefilledData ?? {}))
                    }
                } catch {}
                // La directiva de la sesión sigue diciendo `document_capture`: se
                // anota que el backend ya aceptó las fotos (ver `acceptedUploadFallback`).
                if (session) saveRaw({ ...session, uploadOutcome: "captured" })
                toast.success("Fotos del documento recibidas")
                router.push(`${basePath}/guest?guest_uuid=${guestUuid}`)
                return
            }

            // El 200 ya es la aprobación persistida (ver abajo); se anota para el
            // formulario por si después no responde ninguna fuente del backend.
            if (session) saveRaw({ ...session, uploadOutcome: "verified" })
            setOcrResult(ocr)
            // Backend may split data across extractedData and formSchema.prefilledData
            // Aunque el contrato declara `extractedData`, una respuesta 2xx sin
            // ese bloque no debe convertir una aprobación ya persistida en un
            // error de JavaScript. `prefilledData` sigue siendo una fuente válida
            // y el formulario permite confirmar los datos extraídos.
            const d = ocr.extractedData ?? {}
            const p = (ocr.formSchema?.prefilledData ?? {}) as Record<string, unknown>
            setEditOcr({
                firstName: d.name || d.firstName || String(p.name || ""),
                lastName: d.lastname || d.lastName || String(p.lastname || ""),
                documentNumber: d.identificationNumber || d.documentNumber || String(p.identificationNumber || ""),
                dateOfBirth: d.dateOfBirth || String(p.dateOfBirth || ""),
                expirationDate: d.expirationDate || String(p.expirationDate || ""),
            })

            // Contrato síncrono de Textract: un 200 significa que la identidad ya
            // quedó aprobada y persistida. No hay webhook posterior que esperar.
            // Consultar el portal acá añadía una carrera: el primer intento podía
            // verse como pendiente/error aunque el backend ya lo hubiera aprobado,
            // y el segundo pasaba porque para entonces el portal sí lo reflejaba.
            setVerificationState("ocr_confirm")
            toast.success("Documento analizado correctamente")
        } catch (e: unknown) {
            handleUploadError(e)
        }
    }

    const handleOcrConfirm = () => {
        const today = localDateValue()
        const expirationIsValid = !editOcr.expirationDate || isValidDateValue(editOcr.expirationDate)
        if (!isValidDateValue(editOcr.dateOfBirth, today) || !expirationIsValid) return
        // Overwrite guest form in localStorage with fresh OCR + prefilledData.
        // We intentionally do NOT merge with stale stored values so the OCR data wins cleanly.
        const prefilledExtras = (ocrResult?.formSchema?.prefilledData ?? {}) as Record<string, unknown>

        const merged = {
            ...prefilledExtras,
            // User-confirmed (possibly edited) OCR fields always override prefilledData
            name: editOcr.firstName,
            lastname: editOcr.lastName,
            identificationNumber: editOcr.documentNumber,
            dateOfBirth: editOcr.dateOfBirth,
            ...(editOcr.expirationDate ? { identificationExpiryDate: editOcr.expirationDate } : {}),
        }
        localStorage.setItem(formStorageKey, JSON.stringify(merged))
        try {
            const ocrDataKey = `checkin-ocr-data-${reservationUuid}-${guestUuid}`
            localStorage.setItem(ocrDataKey, JSON.stringify(editOcr))
        } catch {}

        router.push(`${basePath}/guest?guest_uuid=${guestUuid}`)
    }

    const handleRetry = () => {
        setVerificationState("idle")
        setFailureRetryable(true)
        setFailureAttemptsRemaining(undefined)
        setProgress(0)
        setFrontFile(null)
        setBackFile(null)
        setSelfieFile(null)
        setOcrResult(null)
        setDocErrorType(null)
        setQualityRejections(undefined)
        setFailureMessage(null)
        setCaptureStep("documents")
    }

    /**
     * Breaks the expired-Didit-session loop: wipes the stored identify session
     * (which holds the stale Didit URL) and any pending-didit context, then sends
     * the guest back to /identify to request a fresh verification session.
     */
    const handleResetVerification = () => {
        setFailureRetryable(true)
        setFailureAttemptsRemaining(undefined)
        pollGenerationRef.current = null
        if (pollingRef.current) clearTimeout(pollingRef.current)
        lastLaunchedUrlRef.current = null
        try {
            clear(guestUuid || undefined)
            localStorage.removeItem('checkin-pending-didit')
        } catch {}
        toast.info("Reiniciando tu verificación...")
        router.replace(`${basePath}/identify`)
    }

    const portalStatusMessages: Record<string, string> = {
        not_started: "Iniciando verificación...",
        in_progress: "Verificando tu identidad...",
        in_review: "Tu verificación está siendo revisada por nuestro equipo",
    }

    // ── Session not yet loaded from localStorage (initial server/client sync) ──
    if (!sessionLoaded) {
        return (
            <LoadingState variant="spinner" page />
        )
    }

    // ── Loading states (verifying, polling, waiting_portal) ──
    if (verificationState === "verifying" || verificationState === "polling" || verificationState === "waiting_portal") {
        const loadingTitle =
            verificationState === "verifying" ? (isCaptureMode ? "Guardando tus fotos..." : "Analizando documento...") :
            verificationState === "waiting_portal" ? "Procesando verificación..." :
            diditStep === "biometric" ? "Procesando verificación facial..." : "Procesando verificación de documento..."
        const loadingSubtitle =
            verificationState === "verifying" ? (isCaptureMode ? "Recortando el documento para guardarlo con tu reserva..." : "Extrayendo datos con Inteligencia Artificial...") :
            verificationState === "waiting_portal" && portalVerifStatus !== "pending" ? (portalStatusMessages[portalVerifStatus] || "El servidor está confirmando tu identidad con Didit...") :
            diditStep === "biometric" ? "Completando reconocimiento facial con Didit..." : "Completando verificación de documento con Didit..."
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] gap-6 animate-in fade-in zoom-in-95 duration-500 pb-24 text-center px-4">
                <div className="w-full max-w-sm">
                    <ProgressBar currentStep={2} totalSteps={isSecondary ? 3 : 5} />
                </div>
                <div className="relative mt-8">
                    <div className="absolute inset-0 bg-primary blur-3xl opacity-20 rounded-full" />
                    <IconBadge tone={progress >= 100 ? "success" : "primary"} size="xl" className="relative z-10">
                        {progress >= 100 ? <Icon icon={CheckCircle2} size="3xl" /> : <Spinner size="3xl" />}
                    </IconBadge>
                </div>
                <div className="space-y-3 w-full max-w-xs">
                    <Heading level={2} size="page">{loadingTitle}</Heading>
                    {verificationState === "waiting_portal" && portalVerifStatus === "pending" ? (
                        /* Sin señal del portal todavía: la frase avanza con el tiempo
                           para que la espera no parezca un loop (Didier, 2026-09-06).
                           Cuando el portal reporta una etapa real, esa manda (abajo). */
                        <>
                            <ReassuranceTicker script={DIDIT_WAIT_SCRIPT} className="text-ink-3 text-sm" />
                            <p className="text-xs text-ink-3">Mantén esta pantalla abierta.</p>
                        </>
                    ) : (
                        <p className="text-ink-3 text-sm">{loadingSubtitle}</p>
                    )}
                    {(verificationState === "polling" || verificationState === "waiting_portal") && diditHint && (
                        <p className="mt-4 rounded-lg bg-warning-sunk px-3 py-2 text-xs text-warning" role="status">
                            Didit reportó: {diditHint} Estamos confirmando el resultado con el servidor.
                        </p>
                    )}
                    {verificationState === "polling" && (
                        <>
                            <Progress size="md" value={progress} label="Verificando documento" className="mt-6" />
                            <p className="text-xs text-ink-3 font-medium text-right mt-1">{progress}%</p>
                        </>
                    )}
                </div>
            </div>
        )
    }

    // ── OCR Confirm State ──
    if (verificationState === "ocr_confirm") {
        return (
            <div className="flex flex-col gap-6 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-24">
                <ProgressBar currentStep={2} totalSteps={isSecondary ? 3 : 5} />

                <div className="space-y-2">
                    <Heading level={1}>
                        Confirma tus datos
                    </Heading>
                    <p className="text-ink-3 text-sm">
                        Hemos extraído esta información de tu documento. Corrige cualquier error si es necesario.
                    </p>
                </div>

                <Surface className="p-5 space-y-4">
                    <div className="flex items-center gap-2 border-b border-rule pb-3">
                        <Icon icon={FileText} size="lg" className="text-primary" />
                        <Heading level={2} size="section">Datos Extraídos</Heading>
                    </div>
                    
                    <div className="space-y-4">
                        <div className="space-y-1.5">
                            <Label variant="plain" className="text-sm font-semibold text-ink-2">Nombres</Label>
                            <Input type="text" value={editOcr.firstName} onChange={e => setEditOcr({...editOcr, firstName: e.target.value})} className="w-full px-4 py-3 text-ink" />
                        </div>
                        <div className="space-y-1.5">
                            <Label variant="plain" className="text-sm font-semibold text-ink-2">Apellidos</Label>
                            <Input type="text" value={editOcr.lastName} onChange={e => setEditOcr({...editOcr, lastName: e.target.value})} className="w-full px-4 py-3 text-ink" />
                        </div>
                        <div className="space-y-1.5">
                            <Label variant="plain" className="text-sm font-semibold text-ink-2">Número de Documento</Label>
                            <Input type="text" value={editOcr.documentNumber} onChange={e => setEditOcr({...editOcr, documentNumber: e.target.value})} className="w-full px-4 py-3 text-ink" />
                        </div>
                        {/* Segmentadas (DD/MM/AAAA): son fechas que el huésped está
                            LEYENDO del documento — se teclean, no se navegan por un
                            calendario. El valor sigue siendo el mismo YYYY-MM-DD. */}
                        <DateField
                            label="Fecha de Nacimiento"
                            value={editOcr.dateOfBirth}
                            onChange={(v) => setEditOcr({ ...editOcr, dateOfBirth: v })}
                            max={localDateValue()}
                            autoCompleteKind="bday"
                        />
                        {editOcr.expirationDate !== undefined && (
                            <DateField
                                label="Vencimiento del Documento"
                                value={editOcr.expirationDate}
                                onChange={(v) => setEditOcr({ ...editOcr, expirationDate: v })}
                            />
                        )}
                    </div>
                </Surface>

                <BottomBar className="flex gap-3">
                    <Button type="button" variant="outline" size="xl" onClick={handleRetry} className="flex-1">
                        Reintentar
                    </Button>
                    <Button type="button" size="xl"
                        onClick={handleOcrConfirm}
                        disabled={
                            !isValidDateValue(editOcr.dateOfBirth, localDateValue())
                            || (!!editOcr.expirationDate && !isValidDateValue(editOcr.expirationDate))
                        }
                        className="flex-[2] flex items-center justify-center"
                    >
                        <Icon icon={CheckCircle2} size="lg" /> Continuar
                    </Button>
                </BottomBar>
            </div>
        )
    }

    // ── Espera huérfana según el backend ──
    if (verificationState === "stale") {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] gap-6 pb-24 text-center px-4 animate-in fade-in duration-500">
                <IconBadge icon={Clock} tone="warning" size="xl" />
                <div className="space-y-2">
                    <Heading level={2}>No pudimos confirmar tu identidad</Heading>
                    {/* En este estado el backend no reporta la causa (`isStale` llega
                        sin motivo), así que el copy dice «puede deberse a» — nombra la
                        causa más frecuente sin afirmarla (pedido de producto,
                        2026-09-04, anexo al caso del escaneo con el lente sucio). */}
                    <p className="text-ink-3 text-sm max-w-xs">
                        Puede deberse a una captura del documento poco nítida, con poca luz
                        o con sombras. Puedes continuar la verificación donde quedó —
                        cuida la nitidez y la luz de la imagen. Si sigue sin funcionar,
                        contacta al anfitrión.
                    </p>
                </div>
                <Button size="xl"
                    type="button"
                    onClick={handleResetVerification}
                    className="flex items-center"
                >
                    <Icon icon={RotateCcw} size="lg" />
                    Continuar verificación
                </Button>
                <Button asChild variant="outline" size="xl">
                    <Link
                        href={basePath}
                        onClick={() => {
                            // Sin esto, "Volver al inicio" era un loop: el marcador
                            // `checkin-pending-didit` sobrevive a la navegación, la
                            // reentrada al paso de verificación reanuda el sondeo, y el
                            // huésped cae otra vez en la misma espera → mismo stale
                            // (reportado por Didier el 2026-09-02). Limpiarlo hace que
                            // la reentrada muestre la tarjeta de Didit —con su salida de
                            // "Reinicia tu verificación"— en vez de la espera automática.
                            // Solo se borra el marcador local: la decisión sobre la
                            // sesión en sí sigue siendo del backend.
                            try { localStorage.removeItem("checkin-pending-didit") } catch {}
                        }}
                    >
                        <Icon icon={ArrowLeft} size="lg" />
                        Volver al inicio
                    </Link>
                </Button>
            </div>
        )
    }

    // ── Expired session state ──
    // The Didit session backing the URL expired (the link lasts 24 h; the backend
    // reports `expiresAt` at creation + 23 h). Resetting re-runs /identify so the
    // backend can hand back a fresh session URL.
    if (verificationState === "expired") {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] gap-6 pb-24 text-center px-4 animate-in fade-in duration-500">
                <IconBadge icon={RotateCcw} tone="warning" size="xl" />
                <div className="space-y-2">
                    <Heading level={2}>Tu sesión de verificación expiró</Heading>
                    <p className="text-ink-3 text-sm max-w-xs">
                        La verificación caduca después de un tiempo. Reiníciala para obtener una nueva.
                        Si el problema persiste, contacta al anfitrión.
                    </p>
                </div>
                <Button type="button" size="xl"
                    onClick={handleResetVerification}
                    className="flex items-center"
                >
                    <Icon icon={RotateCcw} size="lg" />
                    Reiniciar verificación
                </Button>
            </div>
        )
    }

    // ── Failed state ──
    if (verificationState === "failed") {
        // Non-retryable OCR/face errors (expired, duplicate, number mismatch): no
        // retry button — the guest can't self-recover, so point them to the host.
        // `failureRetryable` es la misma decisión venida del backend (contrato
        // 2026-09-02, canRetry): un fallo definitivo no puede ofrecer reintento.
        const isHardStop =
            (docErrorType != null && DOC_ERROR_UI[docErrorType]?.retry === "none") || !failureRetryable
        const attemptsNotice = attemptsRemainingNotice(failureAttemptsRemaining)
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] gap-6 pb-24 text-center px-4 animate-in fade-in duration-500">
                <IconBadge icon={XCircle} tone="danger" size="xl" />
                <div className="space-y-2">
                    <Heading level={2}>Verificación no exitosa</Heading>
                    <p className="text-ink-3 text-sm max-w-xs">
                        {failureMessage || "No pudimos verificar tu identidad. Por favor intenta de nuevo con fotos más claras."}
                    </p>
                    {!isHardStop && attemptsNotice && (
                        <p className="text-xs font-semibold text-warning">{attemptsNotice}</p>
                    )}
                </div>
                {isHardStop ? (
                    <Button asChild variant="outline" size="xl">
                        <Link
                            href={basePath}
                        >
                            <Icon icon={ArrowLeft} size="lg" />
                            Volver al inicio
                        </Link>
                    </Button>
                ) : (
                    <Button type="button" size="xl"
                        // Sesión Didit: SIEMPRE via reset → /identify, que emite la
                        // sesión nueva. La `verificationUrl` de un rechazo apunta a
                        // la sesión ya resuelta — reabrirla no hace nada (trampa §4
                        // del contrato 2026-09-02).
                        // Sin sesión local (retorno desde otro navegador) tampoco hay
                        // directiva que repetir acá: /identify la vuelve a emitir.
                        onClick={verification?.type === "session" || !verification ? handleResetVerification : handleRetry}
                        className="flex items-center"
                    >
                        <Icon icon={RotateCcw} size="lg" />
                        Repetir verificación
                    </Button>
                )}
            </div>
        )
    }

    // ── No session data fallback ──
    if (!verification) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 text-center px-4">
                <p className="text-ink-3 text-sm">Sesión expirada. Vuelve a identificarte.</p>
                <Button asChild variant="link" size="inline">
                    <Link href={`${basePath}/identify`}>Volver al inicio</Link>
                </Button>
            </div>
        )
    }

    // ── Idle: render based on verification.type from backend (G3) ──
    return (
        <div className="flex flex-col gap-6 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-24">
            <ProgressBar currentStep={2} totalSteps={isSecondary ? 3 : 5} />

            <div className="flex items-center justify-between">
                {/* Back goes to the welcome hub, not /identify — re-identifying an existing
                    guest hits "document already registered" and lands on an empty form. */}
                <Button variant="ghost" size="icon" asChild className="-ml-2">
                    <Link href={basePath} aria-label="Volver">
                        <Icon icon={ArrowLeft} size="lg" />
                    </Link>
                </Button>
                <div className="text-sm font-bold text-ink-3">
                    {isSecondary ? "Paso 2 de 4" : "Paso 3 de 6"}
                </div>
            </div>

            <div className="space-y-2">
                <Heading level={1}>
                    {isCaptureMode ? "Sube tu documento" : "Verifica tu Identidad"}
                </Heading>
                <p className="text-ink-3 text-sm">
                    {verification.type === "session"
                        ? (verification.sessionType === "kyc"
                            ? "Completa la verificación con Didit en un solo proceso: tu documento y una selfie."
                            : "Completa la verificación de identidad directamente aquí con Didit. Solo toma un minuto.")
                        : isCaptureMode
                            ? (requiresBackImage
                                ? "Toma una foto del frente y del reverso de tu documento. Queda guardado con tu reserva."
                                : "Toma una foto del frente de tu documento. Queda guardado con tu reserva.")
                            : "Sube una foto de tu documento y una selfie para verificar tu identidad."}
                </p>
                {/* Un huésped intentó con su licencia de conducción (2026-12-04): se
                    dice aquí, donde toma las fotos, sin otro paso ni otro clic. */}
                <Note icon={IdCard} tone="accent">
                    {ACCEPTED_DOCUMENTS_NOTICE}
                </Note>
            </div>

            {/* Pedido de producto (Didier, 2026-09-02): avisar ANTES de lanzar la
                cámara. Un escaneo con el lente sucio o poca luz no falla con un
                error — se queda a medias y deja al huésped esperando. Prevenirlo
                es más barato que recuperarlo. Aplica a los dos flujos con cámara. */}
            {(verification.type === "session" || isDocumentFlow) && (
                <FeedbackBanner tone="warning" icon={Camera}>
                    Antes de empezar, <span className="font-semibold">limpia el lente de tu cámara</span>{" "}
                    y ubícate en un lugar <span className="font-semibold">con buena luz</span>.
                    {/* Pedido de Ricardo (2026-10-21): las gafas son un motivo común de
                        rechazo del face match. Solo donde hay selfie: la captura de
                        documento no toma ninguna. */}
                    {/* Guía del contrato 2026-11-26: la mitad de los huéspedes no
                        pasa al primer intento, casi siempre por la foto. Solo donde
                        el huésped toma la foto del documento (en Didit, la guía es suya). */}
                    {isDocumentFlow && (
                        <> Apoya el documento <span className="font-semibold">sobre una superficie plana y oscura</span>,
                            sin flash, completo y derecho, y sin dedos encima.</>
                    )}
                    {!isCaptureMode && (
                        <> Para la selfie, <span className="font-semibold">quítate las gafas y la gorra</span>.</>
                    )}{" "}
                    Así evitas que la verificación falle.
                </FeedbackBanner>
            )}

            {/* session: Didit — copy based on the backend's canonical sessionType */}
            {verification.type === "session" && (() => {
                const copy = diditCopy[verification.sessionType]
                return (
                    <Surface className="p-6 text-center space-y-6">
                        <div className="bg-sunk/50 w-20 h-20 rounded-xl flex items-center justify-center mx-auto border border-rule shadow-inner">
                            <span className="text-2xl font-bold text-ink tracking-tighter">Didit.</span>
                        </div>
                        <div className="space-y-2">
                            <Heading level={3}>{copy.title}</Heading>
                            <p className="text-sm text-ink-3">{copy.description}</p>
                        </div>
                        <p className="text-xs text-ink-3">
                            El resultado se detecta automáticamente al completar la verificación.
                        </p>
                        <Button variant="link" size="inline"
                            type="button"
                            onClick={handleResetVerification}
                        >
                            ¿La ventana aparece como &quot;sesión expirada&quot;? Reinicia tu verificación
                        </Button>
                    </Surface>
                )
            })()}

            {/* document_upload: two steps — documents first, selfie last (G3 + v4.7 face).
                document_capture: solo el primero; el botón envía directo. */}
            {isDocumentFlow && (
                <div className="space-y-4">
                    {/* A retryable error keeps us in the capture view; show why inline. */}
                    {failureMessage && (
                        <FeedbackBanner tone="danger" icon={XCircle}>
                            {failureMessage}
                            {docErrorType === "UNSUPPORTED_DOCUMENT_LAYOUT" ? (
                                <Button asChild variant="link" size="inline" className="mt-2 flex w-fit">
                                    <Link href={`${basePath}/identify`}>Cambiar el tipo de documento a pasaporte</Link>
                                </Button>
                            ) : shouldSuggestPassport({ documentSlug, qualityRejections, canRetry: true }) && (
                                <PassportSuggestion href={`${basePath}/identify`} />
                            )}
                        </FeedbackBanner>
                    )}

                    {captureStep === "documents" ? (
                        <Surface className="p-5 space-y-4">
                            {/* Front photo */}
                            <div className="space-y-2">
                                <Label variant="plain" className="text-sm font-semibold text-ink-2">
                                    Foto Frontal<span className="text-danger ml-0.5">*</span>
                                </Label>
                                {frontFile ? (
                                    <PhotoPreview file={frontFile} alt="Foto del frente del documento" capture="environment" onReplace={setFrontFile} />
                                ) : (
                                    <Label variant="plain" className="w-full h-32 border-2 border-dashed border-rule rounded-xl flex flex-col items-center justify-center gap-2 hover:border-primary/50 hover:bg-primary/5 transition-all text-ink-3 cursor-pointer group">
                                        <IconBadge icon={Camera} interactive />
                                        <span className="text-sm font-medium">Tomar foto o seleccionar</span>
                                        <FileInput

                                            accept="image/*"
                                            capture="environment"
                                            className="sr-only"
                                            onChange={e => setFrontFile(e.target.files?.[0] ?? null)}
                                        />
                                    </Label>
                                )}
                                {!frontFile && blurrySide("front") && <FieldHint compact invalid>Esta foto salió borrosa. Tómala de nuevo.</FieldHint>}
                            </div>

                            {/* Back photo — hidden for single-sided documents (passport, etc.) */}
                            {requiresBackImage ? (
                                <div className="space-y-2">
                                    <Label variant="plain" className="text-sm font-semibold text-ink-2">
                                        Foto Reverso<span className="text-danger ml-0.5">*</span>
                                    </Label>
                                    {backFile ? (
                                        <PhotoPreview file={backFile} alt="Foto del reverso del documento" capture="environment" onReplace={setBackFile} />
                                    ) : (
                                        <Label variant="plain" className="w-full h-32 border-2 border-dashed border-rule rounded-xl flex flex-col items-center justify-center gap-2 hover:border-primary/50 hover:bg-primary/5 transition-all text-ink-3 cursor-pointer group">
                                            <IconBadge icon={Upload} interactive />
                                            <span className="text-sm font-medium">Subir reverso</span>
                                            <FileInput

                                                accept="image/*"
                                                capture="environment"
                                                className="sr-only"
                                                onChange={e => setBackFile(e.target.files?.[0] ?? null)}
                                            />
                                        </Label>
                                    )}
                                    {!backFile && blurrySide("back") && <FieldHint compact invalid>Esta foto salió borrosa. Tómala de nuevo.</FieldHint>}
                                </div>
                            ) : (
                                <Note className="text-center">
                                    Este documento solo requiere la imagen frontal.
                                </Note>
                            )}
                        </Surface>
                    ) : (
                        <Surface className="p-5 space-y-4">
                            <div className="flex items-center justify-between">
                                <Label variant="plain" className="text-sm font-semibold text-ink-2">
                                    Selfie<span className="text-danger ml-0.5">*</span>
                                </Label>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => { setFailureMessage(null); setDocErrorType(null); setQualityRejections(undefined); setCaptureStep("documents") }}
                                >
                                    ← Documentos
                                </Button>
                            </div>
                            <p className="text-xs text-ink-3 -mt-1">
                                Tómate una selfie de frente, con buena luz y sin gafas ni gorra, para confirmar que eres la persona del documento.
                            </p>

                            {selfieFile ? (
                                <PhotoPreview file={selfieFile} alt="Tu selfie" capture="user" onReplace={setSelfieFile} />
                            ) : (
                                <Label variant="plain" className="w-full h-32 border-2 border-dashed border-rule rounded-xl flex flex-col items-center justify-center gap-2 hover:border-primary/50 hover:bg-primary/5 transition-all text-ink-3 cursor-pointer group">
                                    <IconBadge icon={Camera} interactive />
                                    <span className="text-sm font-medium">Tomar selfie</span>
                                    {/* capture="user" opens the front camera on mobile; desktop falls back to a file picker */}
                                    <FileInput

                                        accept="image/*"
                                        capture="user"
                                        className="sr-only"
                                        onChange={e => setSelfieFile(e.target.files?.[0] ?? null)}
                                    />
                                </Label>
                            )}

                            <Note as="ul" className="space-y-1.5">
                                <li>· Mira directamente a la cámara</li>
                                <li>· Asegúrate de tener buena iluminación, sin sombras</li>
                                <li>· Sin lentes de sol ni gorras</li>
                                <li>· Tu rostro debe estar centrado y visible completo</li>
                            </Note>
                        </Surface>
                    )}
                </div>
            )}

            <BottomBar>
                {verification.type === "session" ? (
                    <Button type="button" size="xl"
                        onClick={handleSessionVerification}
                        className="w-full flex items-center justify-center"
                    >
                        {diditCopy[verification.sessionType].button}
                    </Button>
                ) : captureStep === "documents" ? (
                    <Button type="button" size="xl"
                        onClick={handleDocumentsContinue}
                        disabled={!frontFile || (requiresBackImage && !backFile)}
                        className="w-full flex items-center justify-center"
                    >
                        {isCaptureMode ? "Enviar fotos" : "Continuar"}
                    </Button>
                ) : (
                    <Button type="button" size="xl"
                        onClick={handleDocumentUpload}
                        disabled={!selfieFile}
                        className="w-full flex items-center justify-center"
                    >
                        Analizar Documento
                    </Button>
                )}
            </BottomBar>
        </div>
    )
}

/**
 * Sugerencia del pasaporte tras 2 rechazos por calidad de una cédula o tarjeta
 * de identidad (contrato 2026-11-29 §4.1). Lleva al mismo cambio de tipo que
 * `UNSUPPORTED_DOCUMENT_LAYOUT`.
 */
function PassportSuggestion({ href }: { href: string }) {
    return (
        <div className="mt-2 flex flex-col gap-1">
            <p>{PASSPORT_SUGGESTION_MESSAGE}</p>
            <Button asChild variant="link" size="inline" className="w-fit">
                <Link href={href}>Cambiar el tipo de documento a pasaporte</Link>
            </Button>
        </div>
    )
}
