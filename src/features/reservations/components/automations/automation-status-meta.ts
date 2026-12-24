import type { StatusTone } from "@/components/ui/status-pill"
import { AUTOMATION_DEFINITIONS } from "@/features/properties/data/automation-definitions"
import { PROVIDER_LABELS_BY_SLUG } from "@/features/properties/lib/provider-labels"
import type {
    AutomationGuestLiveStatus,
    AutomationLiveStatus,
    AutomationStatusItem,
    AutomationErrorDetail,
} from "@/features/properties/types/automation"

interface StatusMeta {
    label: string
    /** Tone from the shared `StatusPill` scale — never a per-component hex. */
    tone: StatusTone
    /** Set on states that are actively changing, so the dot pulses. */
    pulse?: boolean
}

export const STATUS_META: Record<AutomationLiveStatus, StatusMeta> = {
    completed: { label: "Completado", tone: "success" },
    failed: { label: "Fallido", tone: "danger" },
    pending: { label: "Procesando", tone: "warning", pulse: true },
    not_started: { label: "No iniciado", tone: "idle" },
    // Nota backend 2026-12-24: ya debía salir y algo la frena. Rojo: el PM tiene
    // que enterarse, aunque no haya fallado ningún envío.
    blocked: { label: "Bloqueada", tone: "danger" },
}

/**
 * Estado de UN huésped en una automatización por huésped (contrato 2026-10-27
 * §2.5). `skipped` = no le aplica (p. ej. SIRE con un huésped nacional): no es
 * un error ni algo pendiente.
 */
export const GUEST_STATUS_META: Record<AutomationGuestLiveStatus, StatusMeta> = {
    ...STATUS_META,
    skipped: { label: "No aplica", tone: "idle" },
}

/**
 * Distinct look for `failed` when the automation had succeeded before: a
 * "degraded" warning, not a hard failure. Matches the spec's `failed` +
 * `wasSuccessful`.
 */
export const FAILED_AFTER_SUCCESS_META: StatusMeta = {
    label: "Falló tras éxito",
    tone: "warning",
}

/**
 * For a secondary-guest automation (e.g. "Identity Verification - Secondary
 * Guest") on a reservation with only 1 total guest: there is no secondary
 * guest to run it for, so "No iniciado" reads as "this will run eventually",
 * which is wrong — it never will.
 *
 * Uses `tone="none"`, which renders a bare dash instead of a pill: absence is
 * not a state, and a grey "No aplica" chip competed for attention with the
 * rows that actually need the operator to do something.
 */
/**
 * En espera porque el proveedor rechazó las credenciales (nota backend
 * 2026-11-11). Manda sobre el `status` que traiga la fila: el backend no dijo
 * si una ejecución en pausa llega como `pending` o `failed`, y ninguno de los
 * dos es cierto para el PM (no se está procesando y no hay nada que reintentar).
 */
export const CREDENTIALS_PAUSED_META: StatusMeta = {
    label: "En pausa",
    tone: "warning",
}

export const NOT_APPLICABLE_META: StatusMeta = {
    label: "No aplica",
    tone: "none",
}

/**
 * `AutomationStatusItem` has no structured `guestType` field (unlike the
 * property-automation config types) — the live-status endpoint only returns a
 * free-text `automationName`, so this is the only signal available to tell a
 * secondary-guest automation apart from the main-guest one.
 */
export function isSecondaryGuestAutomation(automationName: string): boolean {
    return /second|secundari/i.test(automationName)
}

/** Status meta for an item, using the orange variant for a post-success failure. */
export function getStatusMeta(
    item: Pick<AutomationStatusItem, "status" | "wasSuccessful" | "lastError">,
): StatusMeta {
    if (item.status === "failed" && isAbandonedTimeout(item.lastError)) return ABANDONED_META
    if (item.status === "failed" && item.wasSuccessful) return FAILED_AFTER_SUCCESS_META
    return STATUS_META[item.status]
}

/**
 * Automations that support MANUAL dispatch/redispatch from the panel — per product
 * (Ricardo, jul 2026): only TRA, SIRE (in/out) and the Guest Report PDF. Everything
 * else (identity verification, digital signature, TTLock codes, access instructions)
 * runs automatically and must NOT show a "Disparar"/"Reintentar" button, even if the
 * backend sends canDispatch/canRedispatch for them.
 */
export const MANUALLY_DISPATCHABLE_SLUGS: ReadonlySet<string> = new Set([
    "tra_colombia",
    "sire_colombia",
    "pdf_report",
])

/**
 * Etiquetas que el PM ya eligió al configurar la propiedad, indexadas por
 * providerSlug. Se derivan de `AUTOMATION_DEFINITIONS` en vez de repetirse
 * aquí: si alguien renombra una opción en Propiedades, Operaciones la sigue
 * sola en lugar de quedarse con el nombre viejo.
 *
 * Esto cubre sobre todo las de identidad, donde el PM elige entre
 * "Verificación avanzada" y "Verificación esencial" — mostrarle "Didit" o
 * "AWS Textract" en Operaciones le hablaba de un proveedor que él nunca vio,
 * con un vocabulario distinto al de la pantalla donde lo configuró.
 */
// La derivación vive en `properties/lib/provider-labels.ts`: la comparten estas
// filas, las insignias de propiedad y la ficha de documentos del huésped.
const PROVIDER_LABELS_FROM_DEFINITIONS = PROVIDER_LABELS_BY_SLUG

/**
 * El SUBTÍTULO de una fila. Debe decir algo que el título no diga ya: la
 * etiqueta anterior de `pdf_report` era "Reporte PDF de huéspedes" y quedaba
 * justo debajo del título "Guest Report PDF".
 *
 * Las entradas de aquí son overrides sobre las derivadas arriba, para los
 * proveedores donde nombrar al organismo SÍ aporta (SIRE, TRA).
 */
const PROVIDER_LABEL_OVERRIDES: Record<string, string> = {
    sire_colombia: "Migración Colombia · SIRE",
    tra_colombia: "MinCIT · TRA",
    ttlock: "TTLock",
    tufirma: "TuFirma",
    hitguest_signature: "HIT Guest",
    pdf_report: "HIT Guest",
}

export const PROVIDER_LABELS: Record<string, string> = {
    ...PROVIDER_LABELS_FROM_DEFINITIONS,
    ...PROVIDER_LABEL_OVERRIDES,
}

/**
 * El texto en español NO se escribe acá: sale del `title` de la definición, que
 * es el que el PM lee al configurar la propiedad. Tener una segunda lista de
 * títulos a mano fue lo que hizo que Operaciones y Propiedades nombraran la
 * misma automatización de dos formas distintas.
 */
const TITLE_BY_DEFINITION_ID: Record<string, string> = Object.fromEntries(
    AUTOMATION_DEFINITIONS.map((definition) => [definition.id, definition.title]),
)

/**
 * Une el `automationName` en inglés que manda `/automation-status` con la
 * definición canónica de Propiedades. El nombre es la ÚNICA llave disponible:
 * el payload de estado no trae `executionOrder`, y el providerSlug no alcanza
 * porque en una respuesta real las dos filas de identidad llegaron con
 * proveedores distintos (`didit` titular, `textract` acompañantes).
 *
 * Cubre las 8 automatizaciones posibles, pero `/automation-status` solo
 * devuelve las que la propiedad tiene configuradas (una respuesta real trajo 6,
 * sin Smart Lock ni TRA) — no asumir que llegan todas.
 */
const DEFINITION_ID_BY_AUTOMATION_NAME: Record<string, string> = {
    "identity verification - main guest": "identity-verification-main",
    "identity verification - secondary guest": "identity-verification-secondary",
    "identity verification - secondary guests": "identity-verification-secondary",
    "digital contract": "digital-contract",
    "smart lock codes": "smart-lock-codes",
    "guest report pdf": "guest-report-pdf",
    "tra colombia": "tra-colombia",
    "sire colombia - check-in": "sire-colombia-checkin",
    "sire colombia - check-out": "sire-colombia-checkout",
}

/**
 * Los proveedores de firma se resuelven por slug y no por nombre: la fila de
 * firma es la única que puede llegar con dos proveedores distintos (`tufirma`
 * legacy o `hitguest_signature`) para la misma automatización, y el nombre que
 * manda el backend para ellas no siempre es "Digital Contract".
 *
 * El texto también sale de la definición canónica, no escrito a mano.
 */
export const AUTOMATION_TITLE_OVERRIDES: Record<string, string> = {
    tufirma: TITLE_BY_DEFINITION_ID["digital-contract"],
    hitguest_signature: TITLE_BY_DEFINITION_ID["digital-contract"],
}

/**
 * Resolves the title shown for an automation row: slug override first (product
 * naming), then the canonical definition title, then the raw backend name.
 */
export function automationTitle(providerSlug: string, automationName: string): string {
    const override = AUTOMATION_TITLE_OVERRIDES[providerSlug]
    if (override) return override
    // Solo el separador (guion CON espacios alrededor) se normaliza. Con `\s*`
    // el guion interno de "Check-in" también entraba y la clave salía
    // "sire colombia - check - in", que no cruzaba con el mapa.
    const key = automationName.trim().toLowerCase().replace(/\s+[–—-]\s+/g, " - ")
    const definitionId = DEFINITION_ID_BY_AUTOMATION_NAME[key]
    if (!definitionId) return automationName
    return TITLE_BY_DEFINITION_ID[definitionId] ?? automationName
}

/**
 * Formats a backend timestamp into "d MMM, HH:mm" for display.
 * Backend serializes in America/Bogota (UTC-5, no DST) as "Y-m-d H:i:s", so we
 * parse with the fixed -05:00 offset and render in Bogota time regardless of the
 * viewer's browser timezone (this is a Colombia-first product).
 */
export function formatRunDate(ts: string | null): string {
    if (!ts) return "—"
    const normalized = ts.includes("T") ? ts : ts.replace(" ", "T") + "-05:00"
    const d = new Date(normalized)
    if (Number.isNaN(d.getTime())) return "—"
    return d.toLocaleString("es-CO", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "America/Bogota",
    })
}

/** Formats seconds as "m:ss". */
export function formatCooldown(seconds: number): string {
    const m = Math.floor(seconds / 60)
    const s = seconds % 60
    return `${m}:${String(s).padStart(2, "0")}`
}

/** Human-friendly labels for a record's `triggeredBy` origin. */
export const TRIGGERED_BY_LABELS: Record<string, string> = {
    on_checkin_completed: "Check-in completado",
    on_main_guest_checkin_completed: "Check-in del titular",
    on_guest_checkin_completed: "Check-in de un huésped",
    at_time_of_day: "Horario programado",
    on_physical_checkout: "Check-out físico",
    after_automation: "Tras otra automatización",
    on_main_guest_form_submitted: "Formulario del titular enviado",
    manual_dispatch: "Ejecución manual",
    manual_redispatch: "Reintento manual",
    manual_resend: "Reenvío manual",
}

/**
 * Known backend error CODES that arrive untranslated in `lastError.message`
 * (e.g. billing failures raised inside async jobs) → friendly Spanish.
 */
const ABANDONED_TIMEOUT = "abandoned_timeout"

/** El código de `lastError` (string o `{message}`), recortado; `null` si no hay. */
function errorCode(err: string | AutomationErrorDetail | null | undefined): string | null {
    const raw = typeof err === "string" ? err : err?.message ?? null
    return raw ? raw.trim() : null
}

/**
 * Cerrada por la limpieza nocturna tras 48 h sin resultado (`abandoned_timeout`,
 * nota backend 2026-12-08). El backend pide NO mostrarla como un fallo: nunca
 * significa que un proveedor rechazó algo.
 */
export function isAbandonedTimeout(err: string | AutomationErrorDetail | null | undefined): boolean {
    return errorCode(err) === ABANDONED_TIMEOUT
}

export const ABANDONED_META: StatusMeta = {
    label: "Sin completar",
    tone: "idle",
}

const ERROR_CODE_LABELS: Record<string, string> = {
    insufficient_balance: "Saldo insuficiente. Recarga tu saldo para ejecutar esta automatización.",
    // Airbnb iCal (2026-09-04): el feed no trae el valor de la reserva y TRA se
    // bloquea a propósito — reportar $0 al Ministerio sería información falsa.
    price_unconfirmed:
        "Falta registrar el valor de la reserva para reportar a TRA. Regístralo con «Editar reserva» y reintenta.",
    // Contrato 2026-09-15 (§4.5): la fila de identidad cierra en failed cuando el
    // proveedor NO verificó al huésped (antes mentía con "completed"). No hay
    // redespacho: la verificación la dispara el huésped desde el portal, y el
    // estado por huésped vive en «Documentos de huéspedes».
    identity_not_verified:
        "La verificación de identidad no fue aprobada. Revisa el estado por huésped en «Documentos de huéspedes».",
    // TRA/SIRE con credenciales por alojamiento (contrato 2026-11-10): a este
    // alojamiento le faltan las suyas, así que no se reportó ni se cobró. Llega
    // como string en automation-status y como {message} en automation-records.
    credentials_missing:
        "Faltan las credenciales de este alojamiento. Cárgalas en la propiedad y vuelve a ejecutar la automatización.",
    // Nota backend 2026-11-11: la configuración está en pausa hasta volver a
    // guardar las credenciales. Llega como string en automation-status y como
    // {message} en automation-records.
    credentials_rejected:
        "En espera: el proveedor rechazó las credenciales. Se reanuda sola al guardar las credenciales.",
    // Nota backend 2026-12-08: la limpieza nocturna cierra en `failed` un registro
    // que quedó esperando 48 h. No es un rechazo del proveedor: el huésped no
    // terminó. Llega como string en automation-status y como {message} en
    // automation-records.
    [ABANDONED_TIMEOUT]: "El huésped no completó la verificación.",
    // Nota backend 2026-12-24: una programada que ya debía salir y está frenada
    // (`status: "blocked"`). Sale sola cuando se completa lo que falta. Respaldo
    // de `lastErrorMessage`, que es el que manda.
    checkin_not_completed:
        "Ya debía enviarse, pero no todos los huéspedes completaron el check-in. Se envía sola cuando lo completen.",
    main_guest_checkin_not_completed:
        "Ya debía enviarse, pero el huésped principal no completó su check-in. Se envía sola cuando lo complete.",
    listing_inactive:
        "Ya debía enviarse, pero el alojamiento está inactivo. Se envía sola cuando se active.",
    property_inactive:
        "Ya debía enviarse, pero la propiedad está inactiva. Se envía sola cuando se active.",
    // Notas backend 2026-12-17 y 2026-12-18: Kunas rechazó el link por el chat
    // de la OTA. El ajuste es por propiedad, o el usuario de HIT en Kunas no
    // tiene permiso para ese chat en ella. No se reintenta ni se cobra, y el link
    // sale por correo si la reserva tiene uno. Llega como {message} en
    // automation-records. Respaldo de registros sin `displayMessage`.
    ota_chat_not_enabled:
        "Kunas no dejó enviar el link por el chat de la OTA: esta propiedad no tiene ese chat habilitado en Kunas, "
        + "o el usuario con el que HIT se conecta no tiene permiso para usarlo en ella. "
        + "Si la reserva tiene correo, se envió por correo. Corrígelo en Kunas y reenvía el link.",
    // Nota backend 2026-12-18: Kunas rechazó el token de HIT (403). Es de HIT,
    // no del cliente: soporte ya recibió la alerta. No se reintenta ni se cobra.
    // Respaldo de registros sin `displayMessage`.
    kunas_token_rejected:
        "Kunas rechazó la conexión de HIT, así que el link no salió por el chat de la OTA. "
        + "Si la reserva tiene correo, se envió por correo. No tienes que hacer nada: soporte de HIT ya está avisado.",
    // Nota backend 2026-12-17 (TRA): un huésped por reportar no tiene ciudad de
    // residencia ni de procedencia. TRA no se ejecutó ni se cobró. El panel no
    // tiene edición de huésped, así que el texto no promete un botón.
    guest_residence_missing:
        "Un huésped no tiene ciudad de residencia ni ciudad de procedencia, así que no se reportó a TRA ni se cobró. "
        + "Hay que registrar la ciudad de residencia del huésped y volver a ejecutar la automatización.",
    // Nota backend 2026-12-17 (TRA): el Ministerio rechazó los datos (400). No se
    // reintenta y se reembolsó. Su mensaje se agrega aparte en el historial
    // (`responsePayload.ministry_message`).
    tra_data_rejected:
        "El Ministerio rechazó los datos enviados a TRA y el cobro se reembolsó. "
        + "Corrige el dato que indica el Ministerio y vuelve a ejecutar la automatización.",
}

/**
 * Códigos que llegan ENVUELTOS en un mensaje más largo, no como el string
 * completo — p. ej. el 402 del proveedor de firmas llega como
 * `HTTP request returned status code 402: {"message":"SIGNATURES.ERRORS.INSUFFICIENT_SIGNATURES",…}`
 * (observado en producción el 2026-09-04). Se busca el código DENTRO del texto
 * y se muestra la instrucción, no el JSON crudo con el path truncado.
 */
const ERROR_CODE_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
    {
        pattern: /INSUFFICIENT_SIGNATURES/,
        label:
            "El servicio de firmas se quedó sin cupo de firmas disponibles. "
            + "Repórtalo a soporte de HIT Guest para reponerlo; el contrato se podrá reintentar después.",
    },
]

/** Reads a human message from a record's `lastError` (string or {message} object). */
export function errorMessage(
    err: string | AutomationErrorDetail | null | undefined,
): string | null {
    if (!err) return null
    const raw = typeof err === "string" ? err : err.message ?? null
    if (!raw) return null
    const exact = ERROR_CODE_LABELS[raw.trim()]
    if (exact) return exact
    return ERROR_CODE_PATTERNS.find(({ pattern }) => pattern.test(raw))?.label ?? raw
}

/**
 * El fallo de un registro del historial en palabras. Manda el `displayMessage`
 * que redacta el backend (nota 2026-12-18), tal cual; la traducción local de
 * `lastError` queda para los registros anteriores a la nota.
 */
export function recordFailureText(record: {
    lastError: string | AutomationErrorDetail | null
    displayMessage?: string | null
}): string | null {
    return record.displayMessage || errorMessage(record.lastError)
}

/**
 * Why a `not_started` automation can't be dispatched yet (checkin gate). Returns
 * null when there's no active gate blocking it.
 */
export function getCheckinBlockedMessage(item: AutomationStatusItem): string | null {
    if (!item.canManualDispatch) return null
    if (item.status !== "not_started" || item.canDispatch) return null
    if (item.requiresCheckin === "reservation" && !item.reservationCheckinCompleted) {
        return "Todos los huéspedes deben completar el check-in antes de ejecutar esta automatización."
    }
    if (item.requiresCheckin === "main_guest" && !item.mainGuestCheckinCompleted) {
        return "El huésped principal debe completar su check-in antes de ejecutar esta automatización."
    }
    return null
}

/** Why a failed automation can't be re-dispatched yet (checkin gate). */
export function getRedispatchBlockedMessage(item: AutomationStatusItem): string | null {
    if (!item.canManualDispatch) return null
    if (item.status !== "failed" || item.canRedispatch) return null
    const gate = item.requiresCheckin ?? item.redispatchRequiresCheckin
    if (gate === "reservation" && !item.reservationCheckinCompleted) {
        return "Requiere el check-in completo de la reserva para reintentar."
    }
    if (gate === "main_guest" && !item.mainGuestCheckinCompleted) {
        return "El huésped principal debe completar su check-in para poder reintentar."
    }
    return null
}
