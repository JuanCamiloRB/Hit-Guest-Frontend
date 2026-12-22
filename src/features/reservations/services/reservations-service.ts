import { apiClient, handleSessionExpired, localeHeaders } from "@/lib/api-client"
import { readUnitListings, type UnitListing } from "../lib/unit-listings"
import type { InactiveResourceCode } from "@/lib/inactive-resource"
import { exceedsProxyLimit, prepareImageForUpload } from "@/lib/image-upload"
import { readSaveCheckinLink, type SaveCheckinLinkOutcome } from "../lib/save-checkin-link"
import {
    readContractSignature,
    readStatusReason,
    type ContractSignature,
    type ReservationStatusReason,
} from "../lib/contract-signature"
import { useAuthStore } from "@/lib/store/auth-store"
import { ApiError, toApiErrorResponse, type ApiErrorResponse } from "@/types/api"
import { API_BASE, CONFIG } from "@/lib/config"
import { normalizeLocale, type CommunicationLocale } from "@/lib/locales"
import { parseCalendarDate } from "@/lib/calendar-date"
import { composeGuestName } from "../lib/guest-name"
import {
    mergeIdentityDocuments,
    readIdentityDocument,
    type GuestIdentityDocument,
} from "../lib/identity-document"
import {
    readGuestNotice,
    readGuestVerificationSignals,
    readIdentityWaiver,
    type GuestNotice,
    type GuestVerificationSignals,
    type IdentityWaiver,
} from "../lib/guest-verification"
import {
    readOverwrittenEdits,
    readReservationOrigin,
    type OverwrittenEdit,
    type ReservationOrigin,
} from "../lib/reservation-origin"
import { readCheckinLinkDelivery, type CheckinLinkDeliveryStatus } from "../lib/checkin-link-delivery-status"
import {
    readAttemptsResponse,
    readLatestRejection,
    type AttemptsMeta,
    type VerificationAttempt,
} from "../lib/verification-attempts"
import { readDigitalContract } from "../lib/digital-contract"
import { readPriceDeclaration, type GuestPriceDeclaration } from "../lib/guest-price-declaration"
import { readCurrencyCode } from "@/lib/money"
import { Reservation } from "@/types"
import { differenceInDays } from "date-fns"
import { listingsService } from "@/features/properties/services/listings-service"
import { propertiesService } from "@/features/properties/services/properties-service"
import { automationService, canonicalSlug } from "@/features/properties/services/automation-service"
import { settleWithConcurrency } from "@/lib/settle-with-concurrency"
import { readReservationChannel } from "@/lib/reservation-channel"
import { UNKNOWN_PROPERTY_LABEL, unitLabel } from "../lib/listing-names"
import { catalogService } from "@/features/auth/services/catalog-service"
import type { AutomationStatusItem } from "@/features/properties/types/automation"
import type { AutomationStatus } from "@/types"

type TrafficLightState = "success" | "pending" | "none"

/**
 * HitGuest-internal reservation statuses (catalog_category_id 7), keyed by catalog id.
 * These are NOT PMS statuses — they drive HitGuest's own processes: only 27 (Confirmada)
 * and 28 (En Progreso) enable the reservation's automations.
 * The catalog's `name` is a translations JSON ({"en":…,"es":…}), so we key off the
 * stable numeric id and only fall back to the name when the id is missing.
 */
const RESERVATION_STATUS_BY_ID: Record<number, Reservation["status"]> = {
    27: "CONFIRMED",
    28: "IN_PROGRESS",
    29: "CANCELLED",
    30: "CLOSED",
    108: "DELETED",
    109: "UNKNOWN",
    // Abandonada e Incompleta NO van por id: cambian por ambiente (contrato
    // 2026-10-27 §7.1). Las resuelve el `slug`, o el nombre como respaldo.
}

/**
 * Clave estable del estado (contrato 2026-10-27 §7.1): `statusReservation.slug`.
 * Es la PRIMERA fuente; el id y el nombre quedan para respuestas sin slug.
 */
const RESERVATION_STATUS_BY_SLUG: Record<string, Reservation["status"]> = {
    confirmed: "CONFIRMED",
    in_progress: "IN_PROGRESS",
    closed: "CLOSED",
    cancelled: "CANCELLED",
    abandoned: "ABANDONED",
    incomplete: "INCOMPLETE",
    deleted: "DELETED",
    unknown: "UNKNOWN",
}

/**
 * `listing.inactiveReason` de la reserva (contrato 2026-10-27 §7.3), sin la
 * clave si el backend no la manda. Un `listing: null` explícito es un
 * alojamiento eliminado: no operable, como uno inactivo.
 */
export function readListingInactiveReason(r: unknown): { listingInactiveReason?: InactiveResourceCode | null } {
    if (!r || typeof r !== "object" || !("listing" in r)) return {}
    const listing = (r as { listing?: unknown }).listing
    if (listing === null) return { listingInactiveReason: "LISTING_INACTIVE" }
    if (typeof listing !== "object" || listing === undefined || !("inactiveReason" in listing)) return {}
    const reason = (listing as { inactiveReason?: unknown }).inactiveReason
    if (reason === null) return { listingInactiveReason: null }
    return reason === "LISTING_INACTIVE" || reason === "PROPERTY_INACTIVE" ? { listingInactiveReason: reason } : {}
}

/** Los estados que corren automatizaciones (contrato 2026-10-27 §4). */
export const AFFECTED_RESERVATION_STATUS_SLUGS = ["confirmed", "in_progress", "incomplete"] as const

/** El `slug` del estado de la reserva, en minúsculas; `null` si no vino. */
export function readReservationStatusSlug(r: unknown): string | null {
    const statusReservation = r && typeof r === "object" ? (r as { statusReservation?: unknown }).statusReservation : undefined
    const slug = statusReservation && typeof statusReservation === "object"
        ? (statusReservation as { slug?: unknown }).slug
        : undefined
    return typeof slug === "string" && slug.trim() !== "" ? slug.trim().toLowerCase() : null
}

/** Reads the English name out of the catalog's translations JSON (string or object). */
function statusNameEn(name: unknown): string {
    if (!name) return ""
    if (typeof name === "object") return String((name as any).en ?? (name as any).es ?? "")
    if (typeof name === "string") {
        try {
            const parsed = JSON.parse(name)
            return String(parsed?.en ?? parsed?.es ?? name)
        } catch {
            return name
        }
    }
    return ""
}

/** Id crudo del estado de la reserva; `null` si no vino un número. */
export function readReservationStatusId(r: unknown): number | null {
    if (!r || typeof r !== "object") return null
    const raw = r as { statusReservation?: { id?: unknown }; statusReservationId?: unknown; status_reservation_id?: unknown }
    const value = raw.statusReservation?.id ?? raw.statusReservationId ?? raw.status_reservation_id
    const id = typeof value === "string" && value.trim() !== "" ? Number(value) : value
    return typeof id === "number" && Number.isInteger(id) ? id : null
}

/**
 * Nombre del estado en español, tal como lo manda el catálogo (objeto de
 * traducciones, JSON serializado o texto). `null` si no vino.
 */
export function readReservationStatusLabel(r: unknown): string | null {
    const statusReservation = r && typeof r === "object"
        ? (r as { statusReservation?: unknown }).statusReservation
        : undefined
    const name: unknown = statusReservation && typeof statusReservation === "object"
        ? (statusReservation as { name?: unknown }).name
        : undefined
    let value: unknown = name
    if (typeof name === "string") {
        try { value = JSON.parse(name) } catch { value = name }
    }
    if (value && typeof value === "object") {
        const v = value as Record<string, unknown>
        const label = typeof v.es === "string" ? v.es : typeof v.en === "string" ? v.en : null
        return label && label.trim() ? label : null
    }
    return typeof value === "string" && value.trim() ? value : null
}

/**
 * Maps a raw reservation to its HitGuest status — by catalog id, name as fallback.
 * Único punto de lectura del estado: el listado tenía su propia copia que hacía
 * `name.toLowerCase()` a secas, y con el `name` como objeto de traducciones una
 * sola reserva tumbaba el listado entero (la recién creada «no aparecía»).
 */
export function mapReservationStatus(r: any): Reservation["status"] {
    const slug = readReservationStatusSlug(r)
    if (slug && RESERVATION_STATUS_BY_SLUG[slug]) return RESERVATION_STATUS_BY_SLUG[slug]

    const id = Number(
        r?.statusReservation?.id ?? r?.statusReservationId ?? r?.status_reservation_id
    )
    if (Number.isFinite(id) && RESERVATION_STATUS_BY_ID[id]) return RESERVATION_STATUS_BY_ID[id]

    const name = statusNameEn(r?.statusReservation?.name).toLowerCase()
    if (name.includes("cancel")) return "CANCELLED"
    if (name.includes("progress") || name.includes("progreso")) return "IN_PROGRESS"
    if (name.includes("closed") || name.includes("finalizada")) return "CLOSED"
    if (name.includes("deleted") || name.includes("eliminada")) return "DELETED"
    if (name.includes("abandon")) return "ABANDONED"
    if (name.includes("incomplet")) return "INCOMPLETE"
    if (name.includes("unknow") || name.includes("desconocido")) return "UNKNOWN"
    if (name.includes("confirm")) return "CONFIRMED"
    return "UNKNOWN"
}

/** Maps a providerSlug from the automation-status API to a traffic light key.
 *  SIRE is intentionally NOT here — both SIRE automations share the slug
 *  `sire_colombia`, so they're split into sireIn/sireOut by name (see sireKind). */
const SLUG_TO_KEY: Record<string, keyof AutomationStatus> = {
    tufirma: "contract",
    // The native signature provider signs the same contract as TuFirma. It was
    // missing here, so a reservation signed with it left the CONTRATO column on
    // "—" forever: the slug matched nothing and, unlike check-in, there was no
    // name-based fallback to catch it.
    hitguest_signature: "contract",
    ttlock: "code",
    tra_colombia: "tra",
}

function liveStatusToLight(s: string): TrafficLightState {
    if (s === "completed") return "success"
    if (s === "pending" || s === "failed") return "pending"
    return "none"
}

/** Matches the Identity Verification automations (orders 1 & 2) by name. */
const CHECKIN_NAME_RE = /identity|verificaci[oó]n|check-?in/i

/**
 * Last-resort match for the signature automation by name, so a signature
 * provider we don't have in SLUG_TO_KEY yet still lights the CONTRATO column
 * instead of silently reading as "not configured". Same defensive shape as
 * CHECKIN_NAME_RE, and evaluated AFTER it so it can't steal a check-in row.
 */
const CONTRACT_NAME_RE = /firma|contrato|signature/i

/**
 * Una reserva por uuid (o id). Con páginas pedidas en paralelo sobre una lista
 * que cambia, un alta o una baja corre filas de una página a otra y la misma
 * reserva puede llegar dos veces.
 */
function dedupeById(items: unknown[]): unknown[] {
    const seen = new Set<string>()
    return items.filter((item) => {
        const raw = item as { uuid?: unknown; id?: unknown } | null
        const key = raw?.uuid ?? raw?.id
        if (key == null) return true
        const id = String(key)
        if (seen.has(id)) return false
        seen.add(id)
        return true
    })
}

/** Páginas de `GET /reservations` en vuelo a la vez, después de la primera. */
const RESERVATION_PAGE_CONCURRENCY = 4

/**
 * Flag real de check-in completo de la fila cruda; el estado global
 * CHECKED_IN solo cuando el backend no lo manda (payloads viejos).
 */
function readCheckinCompleted(raw: any, status: Reservation["status"]): boolean {
    const flag = raw?.isCheckinCompleted ?? raw?.is_checkin_completed
    return flag === undefined || flag === null ? status === "CHECKED_IN" : Boolean(flag)
}

/** SIRE check-out (order 8) vs check-in (order 7), told apart by the name. */
function sireKind(name: string): "sireIn" | "sireOut" {
    return /out|check-?out|salida/i.test(name) ? "sireOut" : "sireIn"
}

/** Exported for testing: pure mapping from live automation rows to the table's lights. */
export function buildTrafficLight(items: AutomationStatusItem[], checkinCompleted: boolean): AutomationStatus {
    const base: AutomationStatus = {
        link: "none",
        checkin: "none",
        contract: "none",
        code: "none",
        tra: "none",
        sireIn: "none",
        sireOut: "none",
    }

    // Collect the check-in (Identity Verification) automations so the light can
    // reflect "in progress" — not just the final completed state.
    const checkinStates: TrafficLightState[] = []

    for (const item of items) {
        const slug = canonicalSlug(item.providerSlug)
        if (slug === "sire_colombia") {
            // Both SIRE automations share this slug; split by name into in/out.
            base[sireKind(item.automationName || "")] = liveStatusToLight(item.status)
            continue
        }
        const key = SLUG_TO_KEY[slug]
        if (key) {
            base[key] = liveStatusToLight(item.status)
        } else if (CHECKIN_NAME_RE.test(item.automationName || "")) {
            checkinStates.push(liveStatusToLight(item.status))
        } else if (CONTRACT_NAME_RE.test(item.automationName || "")) {
            base.contract = liveStatusToLight(item.status)
        } else {
            // El reporte PDF tiene su celda en Operaciones (`lib/automation-cells`);
            // este semáforo viejo no tiene luz para él, pero no es una sobra.
            if (slug === "pdf_report") continue
            // A row that matches no key and no name regex lights NOTHING — the
            // column silently reads as "not configured". That is how the CONTRATO
            // dash survived unnoticed, so make the leftovers visible instead.
            console.warn(
                "[reservations] Automatización sin columna asignada; su estado no se muestra en la tabla.",
                { slug: item.providerSlug, nombre: item.automationName, estado: item.status },
            )
        }
    }

    // Check-in light: success only when every identity automation completed;
    // pending if any has started; none if none has started yet.
    if (checkinStates.length > 0) {
        const allSuccess = checkinStates.every(s => s === "success")
        const anyStarted = checkinStates.some(s => s !== "none")
        base.checkin = allSuccess ? "success" : anyStarted ? "pending" : "none"
    }

    // The reservation's own completion flag always wins as success.
    if (checkinCompleted) base.checkin = "success"

    // If any automation ran, the link was sent
    if (items.length > 0) base.link = "success"
    return base
}

/** Resultado de reiniciar o exonerar: el mensaje del backend y si el huésped fue avisado. */
export interface GuestOverrideResult {
    message: string
    notice: GuestNotice | null
}

/** `message` del cuerpo entero, en la raíz o dentro de `data`. */
function readMessage(body: unknown): string | null {
    if (!body || typeof body !== "object") return null
    const root = body as { message?: unknown; data?: { message?: unknown } | null }
    const message = typeof root.message === "string" ? root.message : root.data?.message
    return typeof message === "string" && message.trim() ? message : null
}

export interface ReservationGuest {
    uuid: string
    name: string
    lastname: string
    identificationNumber?: string
    identificationType?: string
    isMain: boolean
    isCheckinCompleted: boolean
    /** Derivados de `identityDocument`; se conservan porque son el contrato que ya consume la UI. */
    documentImage1?: string | null
    documentImage2?: string | null
    verificationStatus: ReservationGuestVerificationStatus
    /** ISO timestamp supplied by the backend verification record, when available. */
    verifiedAt?: string | null
    /**
     * Siempre presente (`EMPTY_IDENTITY_DOCUMENT` cuando no se pudo leer), para
     * que la tarjeta no tenga que encadenar opcionales en cada acceso.
     */
    identityDocument: GuestIdentityDocument
    /**
     * Exoneración vigente del PM (contrato 2026-09-08/15). `null` = sin
     * exoneración — y también con backend anterior, que no manda el bloque.
     */
    identityWaiver: IdentityWaiver | null
    /**
     * Señales de `verification` del panel (§4.3, mismo shape del portal).
     * `reported: false` con backend anterior: sin ellas no se ofrecen las
     * acciones de reset/exoneración.
     */
    verificationSignals: GuestVerificationSignals
    /**
     * El último intento rechazado de ESTA reserva, con el motivo para el PM y
     * la evidencia retenida (contrato 2026-11-26). `null` salvo con
     * `currentStep: "rejected"`, y también con un backend anterior.
     */
    latestRejection: VerificationAttempt | null
}

/** Rutas legacy relativas a `/storage/`; las nuevas ya son absolutas. */
function storageBase(): string {
    return CONFIG.API_URL_GUEST.replace(/\/api\/v1\/?$/, "") + "/storage/"
}

/**
 * El uuid con el que se cruzan el portal y el endpoint del PM. Una sola función
 * para las dos ramas: si cada una resolviera el uuid a su manera, el merge
 * fallaría en silencio y desaparecerían todas las fotos.
 */
function readGuestUuid(raw: unknown): string | null {
    if (!raw || typeof raw !== "object") return null
    const guest = raw as Record<string, { uuid?: string } | string | undefined>
    const profile = (guest.guestProfile ?? guest.guest_profile) as { uuid?: string } | undefined
    const uuid = profile?.uuid ?? guest.uuid ?? guest.id
    return typeof uuid === "string" && uuid !== "" ? uuid : null
}

export type ReservationGuestVerificationStatus =
    | "not_started"
    | "pending"
    | "in_progress"
    | "in_review"
    | "resubmitted"
    | "approved"
    | "rejected"
    | "ocr_rejected"
    | "abandoned"
    | "fail"
    | "expired"
    | "completed"
    | "verified"
    /** Exonerado por el PM (contrato 2026-09-08). NO cuenta como verificado. */
    | "waived"
    /** Fotos del documento sin verificación (contrato 2026-09-27). NO cuenta como verificado. */
    | "document_captured"

function normalizeGuestVerificationStatus(
    value: unknown,
    isCheckinCompleted: boolean,
    verifiedAt?: unknown,
): ReservationGuestVerificationStatus {
    const normalized = typeof value === "string" ? value.trim().toLowerCase() : ""
    const knownStatuses: ReservationGuestVerificationStatus[] = [
        "not_started",
        "pending",
        "in_progress",
        "in_review",
        "resubmitted",
        "approved",
        "rejected",
        "ocr_rejected",
        "abandoned",
        "fail",
        "expired",
        "completed",
        "verified",
        "waived",
        "document_captured",
    ]

    if (knownStatuses.includes(normalized as ReservationGuestVerificationStatus)) {
        return normalized as ReservationGuestVerificationStatus
    }

    // A completed check-in necessarily passed the identity gate, but identity
    // approval by itself must not be promoted to check-in completion.
    if (isCheckinCompleted) return "completed"
    if (typeof verifiedAt === "string" && verifiedAt.trim()) return "approved"
    return "not_started"
}

/**
 * ¿Este huésped superó la verificación de identidad?
 *
 * Estaba escrito a mano dentro de `GuestDocumentsCard`; vive acá porque ahora
 * también lo necesita el conteo de la lista de reservas, y una segunda copia es
 * exactamente el patrón que ya causó el bug de `identity-document.ts` (la misma
 * lectura duplicada en dos ramas, y solo una se actualizó).
 *
 * **Verificado NO es lo mismo que check-in completo**, y el contrato del portal
 * los publica por separado: `progress.completed` cuenta `isCompleted`, mientras
 * que `verification` es un objeto aparte de cada huésped. El tracker del backend
 * lo advierte explícitamente — «es esperable ver `isCompleted:true` junto a
 * `verification.status` distinto de `completed`». Tratarlos como uno solo es lo
 * que hacía que un huésped ya verificado se mostrara como «0 de 1».
 */
export function isVerifiedGuestStatus(status: ReservationGuestVerificationStatus): boolean {
    return status === "approved" || status === "completed" || status === "verified"
}

/**
 * Lee el estado de UN huésped del portal (`registeredGuests[]`).
 *
 * Una sola lectura del contrato para quien consuma el estado por huésped (hoy,
 * la ficha del detalle vía `getGuests`). La lista ya no muestra verificación:
 * su columna CHECK-IN habla solo de completados (decisión de producto,
 * 2026-08-21) y ese conteo viene en `GET /reservations`.
 *
 * `isCompleted` y `verification` se devuelven por separado porque el contrato
 * los publica por separado y pueden discrepar legítimamente: con
 * `status_reservation_id = 30` el backend fuerza `isCompleted: true` en todos
 * los huéspedes **sin tocar** `verification`.
 */
function readPortalGuestVerification(raw: unknown): {
    status: ReservationGuestVerificationStatus
    verifiedAt: string | null
    isCompleted: boolean
} {
    const guest = (raw ?? {}) as Record<string, unknown>
    const verification = (guest.verification ?? {}) as Record<string, unknown>
    const isCompleted = Boolean(guest.isCompleted ?? guest.is_completed ?? false)
    const rawVerifiedAt = verification.verifiedAt ?? verification.verified_at ?? null
    const verifiedAt = typeof rawVerifiedAt === "string" ? rawVerifiedAt : null
    const status = normalizeGuestVerificationStatus(
        verification.status ?? guest.verificationStatus ?? guest.verification_status,
        isCompleted,
        verifiedAt,
    )
    return { status, verifiedAt, isCompleted }
}

export interface ReservationDetailData {
    uuid: string
    guestName: string
    email?: string
    phone?: string
    propertyName: string
    unitName: string
    /** Las habitaciones de la reserva, la principal primero (`unitListings`); `[]` = no vino. */
    unitListings: UnitListing[]
    checkIn: Date
    checkOut: Date
    nights: number
    status: Reservation["status"]
    /** Nombre del estado según el backend; respaldo para estados que el front no mapea. */
    statusLabel?: string | null
    statusId?: number | null
    /** Canal comercial con su nombre real; `null` si el backend no lo informó. */
    source: string | null
    sourceSlug?: string | null
    totalPrice: number
    /**
     * Reservation currency (ISO 4217). `null` = la respuesta no la trajo: es un
     * incumplimiento de contrato que la ficha muestra, NO un COP implícito.
     */
    currency: string | null
    /** Total guest count — the only guest variable the product manages (no adult/child split). */
    totalGuests: number
    externalId: string
    /** Property's default communication language (from listing.communicationsLocale). */
    communicationsLocale?: CommunicationLocale
    /** Origen técnico (PMS vs manual) — contrato 2026-08-24 §2g. */
    origin: ReservationOrigin
    /**
     * Contrato Airbnb iCal 2026-09-04 (`extra.*`): la reserva llegó sin
     * ocupación (la declara el huésped al iniciar su check-in — informativo) y
     * sin valor (lo registra el PM — accionable: TRA no corre sin él).
     */
    capacityDeclarationRequired: boolean
    priceUnconfirmed: boolean
    /**
     * Contrato 2026-09-27: el valor vigente lo declaró el huésped principal al
     * identificarse (Airbnb iCal). Señal de «revisa esto»; baja a `false` cuando
     * el PM lo corrige. `guestPriceDeclaration` es el historial y se conserva.
     */
    priceDeclaredByGuest: boolean
    guestPriceDeclaration: GuestPriceDeclaration | null
    /** Ediciones manuales que el webhook del PMS pisó (extra.overwrittenEdits). */
    overwrittenEdits: OverwrittenEdit[]
    /**
     * Para resolver por dónde sale el link (automatización de la propiedad +
     * override de la unidad — contrato 2026-09-19 §2). `null` si la respuesta
     * no trae el vínculo.
     */
    propertyUuid: string | null
    listingUuid: string | null
    /**
     * Por qué el alojamiento no es operable (contrato 2026-10-27 §7.3):
     * `null` = operable; `undefined` = backend anterior que no lo informa (manda
     * el 422). Un `listing: null` = alojamiento eliminado, se trata como inactivo.
     */
    listingInactiveReason?: InactiveResourceCode | null
    /** Qué pasó con el link de check-in por canal (`extra.*`, contrato 2026-09-19 §6). */
    checkinLinkDelivery: CheckinLinkDeliveryStatus
    /** Estado de la firma del contrato (nota backend 2026-12-20); `null` = sin contrato. */
    contractSignature: ContractSignature | null
    /** Por qué la reserva está en su estado, p. ej. `signature_pending`; `null` = no vino. */
    statusReason: ReservationStatusReason | null
    automationStatus: {
        link: "success" | "pending" | "none"
        checkin: "success" | "pending" | "none"
        contract: "success" | "pending" | "none"
        code: "success" | "pending" | "none"
        tra: "success" | "pending" | "none"
        sireIn: "success" | "pending" | "none"
        sireOut: "success" | "pending" | "none"
    }
}

/**
 * Lee un conteo no negativo de un campo de la API, o `undefined` si no vino.
 *
 * `undefined` y `0` NO son lo mismo aquí: la columna CHECK-IN muestra "0 de 3
 * completados" solo cuando el backend afirma que van cero, y vuelve a su
 * etiqueta binaria cuando simplemente no reportó el dato. Un `Number(x) || 0`
 * habría colapsado los dos casos y afirmado que no ha llegado nadie.
 */
function readCount(raw: unknown): number | undefined {
    if (raw === null || raw === undefined || raw === "") return undefined
    const n = Number(raw)
    return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : undefined
}


/**
 * `GET /reservations` respondió «todavía no» (202, observado en producción el
 * 2026-10-08 mientras corría una sincronización). No es una lista vacía: la
 * pantalla conserva lo que tenía y vuelve a intentar.
 */
export class ReservationsNotReadyError extends Error {
    /** La página de `GET /reservations?page=N` que respondió 202 (si se sabe). */
    constructor(public readonly body: unknown, public readonly page?: number) {
        super(page === undefined ? "reservations_not_ready" : `reservations_not_ready (page ${page})`)
        this.name = "ReservationsNotReadyError"
    }
}

export class ReservationsService {
    async getById(uuid: string): Promise<ReservationDetailData> {
        const url = `${API_BASE}/reservations/${uuid}`
        const r: any = await apiClient.get(url)

        const checkIn = parseCalendarDate(r.arrivalDate || r.arrival_date)
        const checkOut = parseCalendarDate(r.departureDate || r.departure_date)

        const guestName = composeGuestName(r.extra)
            || r.mainGuest?.name
            || r.emailGuest?.split("@")[0]
            || "Huésped"

        const channel = readReservationChannel(r)

        const listing = r.listing || {}
        const property = listing?.property || {}

        // The reservation API doesn't nest property inside listing — resolve it
        // via the listing detail so the card doesn't show the unit name twice.
        let propertyName: string = property?.name || ""
        let propertyUuid: string | null = property?.uuid || listing?.propertyUuid || listing?.property_uuid || null
        if ((!propertyName || !propertyUuid) && listing?.uuid) {
            try {
                const fullListing = await listingsService.getById(listing.uuid)
                propertyName = propertyName || fullListing?.property?.name || ""
                propertyUuid = propertyUuid
                    || fullListing?.property?.uuid
                    || fullListing?.propertyUuid
                    || fullListing?.property_uuid
                    || null
                if (!propertyName && propertyUuid) {
                    const prop: any = await propertiesService.getByUuid(propertyUuid)
                    propertyName = prop?.name || (prop as any)?.data?.name || ""
                }
            } catch {
                // Non-critical — fall back below
            }
        }

        const status = mapReservationStatus(r)
        const priceDeclaration = readPriceDeclaration(r)

        return {
            uuid: r.uuid || uuid,
            guestName,
            email: r.emailGuest || r.email_guest,
            phone: r.extra?.guestPhone || r.extra?.guest_phone,
            // Nunca el nombre del alojamiento como propiedad.
            propertyName: propertyName || UNKNOWN_PROPERTY_LABEL,
            unitName: listing?.internalName || listing?.internal_name
                ? `${listing?.name ?? "Alojamiento"} (${listing.internalName ?? listing.internal_name})`
                // `listing: null` (alojamiento borrado) igual trae su nombre en `unitListings`.
                : listing?.name || readUnitListings(r)[0]?.name || "Alojamiento",
            unitListings: readUnitListings(r),
            checkIn,
            checkOut,
            nights: differenceInDays(checkOut, checkIn) || 1,
            status,
            statusLabel: readReservationStatusLabel(r),
            statusId: readReservationStatusId(r),
            source: channel?.name ?? null,
            sourceSlug: channel?.slug ?? null,
            totalPrice: Number(r.totalPrice || r.total_price || 0),
            currency: readCurrencyCode(r.currency, r.currency_code),
            // `0` = capacidad sin declarar (Airbnb iCal) y DEBE sobrevivir: con
            // `||` se convertía en 1 y el panel afirmaba una ocupación que el
            // huésped todavía no declaró (P0, auditoría 2026-09-07).
            totalGuests: Number(r.totalGuests ?? r.total_guests ?? 0),
            externalId: r.externalId || r.external_id || "",
            communicationsLocale: normalizeLocale(listing?.communicationsLocale || listing?.communications_locale),
            // Origen técnico + rastro de conflictos con el PMS (contrato 2026-08-24
            // §2g) — antes estas claves llegaban en la respuesta y este mapeo las
            // descartaba en silencio.
            origin: readReservationOrigin(r),
            capacityDeclarationRequired: r.extra?.capacityDeclarationRequired === true
                || r.extra?.capacity_declaration_required === true,
            priceUnconfirmed: r.extra?.priceUnconfirmed === true
                || r.extra?.price_unconfirmed === true,
            priceDeclaredByGuest: priceDeclaration.declaredByGuest,
            guestPriceDeclaration: priceDeclaration.declaration,
            overwrittenEdits: readOverwrittenEdits(r.extra),
            propertyUuid,
            listingUuid: listing?.uuid ?? null,
            ...readListingInactiveReason(r),
            checkinLinkDelivery: readCheckinLinkDelivery(r.extra),
            contractSignature: readContractSignature(r.contractSignature ?? r.contract_signature),
            statusReason: readStatusReason(r.statusReason ?? r.status_reason),
            automationStatus: {
                link: r.listing ? "success" : "pending",
                checkin: r.isCheckinCompleted ? "success" : "pending",
                contract: "none",
                code: "none",
                tra: "none",
                sireIn: "none",
                sireOut: "none",
            }
        }
    }

    async getRawById(uuid: string): Promise<any> {
        const url = `${API_BASE}/reservations/${uuid}`
        return await apiClient.get(url)
    }

    /**
     * PUT /reservations/{uuid}. Se pide el cuerpo COMPLETO: al lado de `data`
     * vienen `checkinLinkSentTo` y `checkinLinkSkipReason` (nota de backend
     * 2026-12-03), que el desenvolvido por omisión descartaba.
     */
    async update(uuid: string, payload: any): Promise<{ reservation: any; checkinLink: SaveCheckinLinkOutcome | null }> {
        const url = `${API_BASE}/reservations/${uuid}`
        const body = await apiClient.put<unknown>(url, payload, { unwrapData: false })
        const record = body && typeof body === "object" ? (body as Record<string, unknown>) : null
        return {
            reservation: record && "data" in record ? record.data : body,
            checkinLink: readSaveCheckinLink(body),
        }
    }

    async delete(uuid: string): Promise<void> {
        const url = `${API_BASE}/reservations/${uuid}`
        await apiClient.delete<void>(url)
    }

    /**
     * POST /reservations/{uuid}/contract/resend — nota backend 2026-12-20.
     *
     * Sin `email`, o con el mismo: recuerda al huésped que firme. Con otro
     * correo: anula el documento en TuFirma y envía uno nuevo a ese correo. Un
     * contrato cancelado o rechazado se envía de nuevo; tras un RECHAZO se
     * cobra como un contrato nuevo. El 200 trae el bloque actualizado. Los 422
     * (`code`: CONTRACT_NOT_PENDING, RESERVATION_NOT_LIVE,
     * CONTRACT_REMIND_COOLDOWN, CONTRACT_NO_SIGNER_EMAIL, CONTRACT_RESEND_FAILED,
     * CONTRACT_INSUFFICIENT_BALANCE, o `errors.email`) se propagan con su
     * `message` listo.
     */
    async resendContract(
        uuid: string,
        email?: string,
    ): Promise<{ message: string | null; contractSignature: ContractSignature | null }> {
        const url = `${API_BASE}/reservations/${encodeURIComponent(uuid)}/contract/resend`
        const res = await apiClient.post<{ message?: unknown; contractSignature?: unknown; contract_signature?: unknown }>(
            url,
            email ? { email } : {},
            { unwrapData: false },
        )
        return {
            message: typeof res?.message === "string" && res.message.trim() ? res.message.trim() : null,
            contractSignature: readContractSignature(res?.contractSignature ?? res?.contract_signature),
        }
    }

    /**
     * Sends (or resends) the guest the check-in link email.
     * - `locale` (optional): when omitted the backend uses the property's default
     *   communication language (extra.communicationsLocale).
     * - `email` (optional): when omitted the backend uses the reservation's main
     *   guest email; pass it to override the recipient for this send.
     * Resolves to the backend's `message`; throws on 422 (invalid state / no email).
     */
    async sendCheckinLink(
        uuid: string,
        opts?: { locale?: CommunicationLocale; email?: string }
    ): Promise<string> {
        const url = `${API_BASE}/reservations/${uuid}/send-checkin-link`
        const body: Record<string, string> = {}
        if (opts?.locale) body.locale = opts.locale
        if (opts?.email) body.email = opts.email
        // suppressUnauthorizedRedirect: a failed resend (e.g. backend policy/guard
        // returning 401) must NOT clear the PM's session and bounce them to /login.
        // Surface it as an error toast instead.
        const r: any = await apiClient.post(url, body, { suppressUnauthorizedRedirect: true })
        return r?.message || r?.data?.message || "Link de check-in enviado"
    }

    /**
     * POST /reservations/{r}/guests/{g}/verification/waiver/documents
     * (contrato 2026-10-15): el PM sube las fotos de un huésped exonerado.
     *
     * `fetch` directo con `FormData` — `apiClient` serializa a JSON. Las fotos se
     * recomprimen antes: el proxy de Vercel corta la PETICIÓN completa en 4,5 MB
     * (oficial) y en la práctica ~4 MB (tope propio: 3,5 MB), aunque el backend acepte 10 MB por foto.
     * Devuelve la fila del huésped que manda el backend, ya normalizada.
     */
    async uploadWaivedGuestDocuments(
        reservationUuid: string,
        guestUuid: string,
        images: { front: File; back: File | null },
    ): Promise<{ guest: ReservationGuest | null; message: string }> {
        const [front, back] = await Promise.all([
            prepareImageForUpload(images.front),
            images.back ? prepareImageForUpload(images.back) : Promise.resolve(null),
        ])
        if (exceedsProxyLimit([front, back])) {
            throw new ApiError(413, {
                message: "Las fotos pesan demasiado incluso comprimidas. Usa fotos más livianas, por ejemplo un pantallazo de cada cara.",
            })
        }
        const formData = new FormData()
        formData.append("front_image", front)
        if (back) formData.append("back_image", back)

        const token = useAuthStore.getState().user?.token
        const url = `${API_BASE}/reservations/${encodeURIComponent(reservationUuid)}/guests/${encodeURIComponent(guestUuid)}/verification/waiver/documents`
        const res = await fetch(url, {
            method: "POST",
            headers: {
                Accept: "application/json",
                ...localeHeaders(),
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: formData,
        })
        const json: unknown = await res.json().catch(() => ({}))
        const body = json && typeof json === "object" ? (json as Record<string, unknown>) : {}
        if (!res.ok) {
            if (res.status === 401) handleSessionExpired()
            // ApiError conserva `errors`, `errorType` y `failedFields` (validados)
            // para `describeWaiverUploadError`.
            throw new ApiError(res.status, toApiErrorResponse(body, `HTTP ${res.status}`))
        }
        const data = body.data && typeof body.data === "object" ? (body.data as Record<string, unknown>) : {}
        const rawGuest = body.guest ?? data.guest
        return {
            guest: rawGuest && typeof rawGuest === "object" ? this.mapPanelGuest(rawGuest) : null,
            message: typeof body.message === "string" ? body.message : "Se guardaron las fotos del documento del huésped.",
        }
    }

    async getGuests(reservationUuid: string): Promise<ReservationGuest[]> {
        // ── Panel del PM primero (contrato 2026-09-15, §4.3). Cuando el bloque
        // `verification` por huésped está presente, este endpoint es
        // autosuficiente —verificación + exoneración + documentos— y la ficha
        // DEJA de consultar el portal: es la misma máquina de estados, calculada
        // por el mismo código del backend, sin dos verdades sobre el huésped.
        const panelRaws = await this.fetchPanelGuestsRaw(reservationUuid)
        const panelHasVerification = !!panelRaws?.some(
            (g) => readGuestVerificationSignals(g).reported,
        )
        if (panelRaws && panelRaws.length > 0 && panelHasVerification) {
            return panelRaws.map((g) => this.mapPanelGuest(g))
        }

        // ── Backend anterior (sin bloque `verification`): el portal sigue siendo
        // la autoridad del estado, enriquecido con los documentos del panel.
        const panelByUuid = new Map<string, unknown>()
        for (const g of panelRaws ?? []) {
            const uuid = readGuestUuid(g)
            if (uuid) panelByUuid.set(uuid, g)
        }
        try {
            const url = `${API_BASE}/checkin/${reservationUuid}`
            const headers: Record<string, string> = {
                "Accept": "application/json",
                "Content-Type": "application/json",
            }
            const response = await fetch(url, { headers, cache: "no-store" })
            if (response.ok) {
                const json: any = await response.json()
                const portal = json.data || json
                const guests = Array.isArray(portal.registeredGuests)
                    ? portal.registeredGuests
                    : (portal.registered_guests ?? [])
                if (guests.length > 0) {
                    // The portal is authoritative for verification status but does NOT
                    // include document images. Merge them from the panel rows by uuid.
                    let matched = 0
                    const mapped = guests.map((g: any): ReservationGuest => {
                        const portalVerification = readPortalGuestVerification(g)
                        const isCompleted = portalVerification.isCompleted
                        const uuid = readGuestUuid(g) ?? ""
                        const panelRaw = panelByUuid.get(uuid)
                        const fromMap = panelRaw
                            ? readIdentityDocument(panelRaw, storageBase())
                            : undefined
                        if (fromMap) matched++
                        // El huésped del portal también se lee: su forma
                        // `documentImage1/2` es el último nivel de precedencia, y así
                        // esas URLs pasan por la misma resolución que el resto.
                        const identityDocument = mergeIdentityDocuments(
                            fromMap,
                            readIdentityDocument(g, storageBase()),
                        )
                        const verifiedAt = portalVerification.verifiedAt
                        return {
                            uuid,
                            name: g.name || "",
                            lastname: g.lastname || g.last_name || "",
                            identificationNumber: g.identificationNumber || g.identification_number || "",
                            identificationType: g.identificationType || g.identification_type || "",
                            isMain: g.isMain ?? g.is_main ?? false,
                            isCheckinCompleted: isCompleted,
                            documentImage1: identityDocument.front,
                            documentImage2: identityDocument.back,
                            identityDocument,
                            verificationStatus: portalVerification.status,
                            verifiedAt,
                            identityWaiver: readIdentityWaiver(panelRaw),
                            verificationSignals: readGuestVerificationSignals(panelRaw),
                            latestRejection: readLatestRejection(panelRaw),
                        }
                    })
                    // Si el endpoint del PM trajo huéspedes y NINGUNO cruzó con el
                    // portal, el merge dejó de funcionar: las fotos desaparecen sin
                    // un solo error. Es exactamente el modo de fallo que ocultó este
                    // bug, así que se grita (mismo criterio que el de una página de reservas que no se puede leer).
                    if (panelByUuid.size > 0 && matched === 0) {
                        console.error(
                            "[ReservationsService] Ningún huésped del portal cruzó con el mapa de documentos "
                            + `(${guests.length} del portal, ${panelByUuid.size} del panel). `
                            + "Los documentos no se mostrarán: los dos endpoints ya no comparten el uuid.",
                        )
                    }
                    return mapped
                }
            } else {
                console.warn(`[GuestDocuments] Portal returned HTTP ${response.status}`)
            }
        } catch (error) {
            console.warn("[ReservationsService] Portal fetch failed, falling back to reservation guests endpoint:", error)
        }
        // ── Fallback final: el panel legacy, ya traído arriba ──
        return (panelRaws ?? []).map((g) => this.mapPanelGuest(g))
    }

    /**
     * GET /reservations/{uuid}/guests crudo. `null` = no se pudo preguntar —
     * distinto de «el backend dice que no hay huéspedes» ([] real).
     */
    private async fetchPanelGuestsRaw(reservationUuid: string): Promise<any[] | null> {
        try {
            const url = `${API_BASE}/reservations/${reservationUuid}/guests`
            const raw: any = await apiClient.get(url)
            return Array.isArray(raw) ? raw : (raw?.data ?? [])
        } catch (error) {
            console.warn("[ReservationsService] fetchPanelGuestsRaw failed:", error)
            return null
        }
    }

    /**
     * Mapea UNA fila del endpoint del panel a `ReservationGuest`. Sirve para las
     * dos épocas del contrato: con el bloque `verification` (2026-09-15) ese
     * bloque manda; sin él, las heurísticas legacy de siempre.
     */
    private mapPanelGuest(g: any): ReservationGuest {
        // pivot = guest_reservation relationship data
        const pivot = g.pivot || {}
        // v4.6: los datos del huésped van anidados en `guestProfile`. Las
        // imágenes NO se leen de `guestProfile.extra`: ahí el backend deja
        // una ruta de almacenamiento interna que no se puede servir. La
        // precedencia real vive en `lib/identity-document.ts`.
        const profile = g.guestProfile || g.guest_profile || {}
        const profileExtra = profile.extra || {}
        const identityDocument = readIdentityDocument(g, storageBase())

        // Check every possible location the backend may put this flag
        const isCompleted =
            g.isCompleted ??               // v4.6: top-level on the guest entry
            g.is_completed ??
            pivot.is_checkin_completed ??
            pivot.isCheckinCompleted ??
            g.isCheckinCompleted ??
            g.is_checkin_completed ??
            // Some backends return it nested under the guest directly
            g.checkinCompleted ??
            g.checkin_completed ??
            false

        // Verification status: explicit field wins; completed guest always = "verified"
        const rawVerificationStatus = g.verification?.status
            || g.verificationStatus
            || g.verification_status
            || pivot.verification_status
            || pivot.verificationStatus
        const verificationStatus = normalizeGuestVerificationStatus(
            rawVerificationStatus,
            isCompleted,
            g.verification?.verifiedAt ?? g.verification?.verified_at,
        )

        return {
            uuid: profile.uuid || g.uuid || g.id,
            name: profile.name || g.name || "",
            lastname: profile.lastname || g.lastname || g.last_name || "",
            identificationNumber: profile.identificationNumber || profileExtra.identificationNumber
                || g.identificationNumber || g.identification_number
                || g.identificationType?.pivot?.value || g.identification_type?.pivot?.value,
            identificationType: g.identificationType?.name || g.identification_type?.name || g.identificationTypeName,
            isMain: g.isMainGuest ?? g.is_main_guest ?? pivot.is_main_guest ?? pivot.isMainGuest ?? g.isMain ?? g.is_main ?? false,
            isCheckinCompleted: isCompleted,
            documentImage1: identityDocument.front,
            documentImage2: identityDocument.back,
            identityDocument,
            verificationStatus,
            verifiedAt:
                g.verification?.verifiedAt
                ?? g.verification?.verified_at
                ?? null,
            identityWaiver: readIdentityWaiver(g),
            verificationSignals: readGuestVerificationSignals(g),
            latestRejection: readLatestRejection(g),
        }
    }

    // ── Override del PM sobre la verificación (contrato 2026-09-08/15) ───────
    //
    // Reinicio y exoneración devuelven además si el huésped fue avisado
    // (`notice`, nota de backend 2026-12-01): el cuerpo se lee entero porque
    // desenvolver `data` perdería `message` y los campos del aviso.
    //
    // Tres endpoints con el token de sesión del PM. Los 422 llegan con `message`
    // localizado (guest_already_completed, waiver_guest_already_verified,
    // waiver_already_active…) y se muestran TAL CUAL (patrón api-error-ux del
    // repo); el 403 de exonerar/revocar es «no es el dueño de la cuenta».

    /**
     * POST /reservations/{r}/guests/{g}/verification/reset — sin cuerpo.
     * Bajo riesgo (la ven PM y staff): desatasca y devuelve los intentos; el
     * huésped repite y TIENE que aprobar de verdad. 422 = ya completó.
     */
    async resetGuestVerification(reservationUuid: string, guestUuid: string): Promise<GuestOverrideResult> {
        const url = `${API_BASE}/reservations/${reservationUuid}/guests/${guestUuid}/verification/reset`
        const body = await apiClient.post<unknown>(url, undefined, { unwrapData: false })
        return {
            message: readMessage(body) || "La verificación se reinició. El huésped puede volver a intentarlo.",
            notice: readGuestNotice(body),
        }
    }

    /**
     * POST /reservations/{r}/guests/{g}/verification/waiver — `reason`
     * OBLIGATORIO (10–1000 chars; `waiverReasonError` lo valida en cliente).
     * SOLO el dueño de la cuenta (403 para el resto). El huésped avanza SIN
     * verificar y aun así se reporta a las autoridades con sus datos declarados.
     */
    async waiveGuestVerification(
        reservationUuid: string,
        guestUuid: string,
        reason: string,
    ): Promise<GuestOverrideResult> {
        const url = `${API_BASE}/reservations/${reservationUuid}/guests/${guestUuid}/verification/waiver`
        const body = await apiClient.post<unknown>(url, { reason: reason.trim() }, { unwrapData: false })
        return {
            message: readMessage(body) || "La verificación quedó exonerada para este huésped.",
            notice: readGuestNotice(body),
        }
    }

    /**
     * DELETE /reservations/{r}/guests/{g}/verification/waiver — solo el dueño.
     * El `reason` del contrato es opcional y esta UI no lo pide. 404 = no hay
     * exoneración activa; 422 = ya completó (la acción debe estar OCULTA ahí:
     * revocar tras completar reescribiría TRA/SIRE y contratos firmados).
     */
    async revokeGuestVerificationWaiver(reservationUuid: string, guestUuid: string): Promise<string> {
        const url = `${API_BASE}/reservations/${reservationUuid}/guests/${guestUuid}/verification/waiver`
        const r = await apiClient.delete<{ message?: string }>(url)
        return r?.message || "La exoneración fue revocada."
    }

    /**
     * GET /reservations/{r}/guests/{g}/verification/attempts (contrato
     * 2026-11-26): todos los intentos del huésped en esta reserva, del más
     * nuevo al más viejo, sin paginar (backend toma los 50 más recientes del
     * huésped y filtra los de esta). Exige `reservation.view`.
     *
     * `unwrapData: false` porque `meta` (usados, máximo, días de retención) se
     * perdería al desenvolver `data`. 404 con `message` si el huésped no es de
     * la reserva: sube como `ApiError`. `signal` la cancela al cerrar el panel.
     */
    async getVerificationAttempts(
        reservationUuid: string,
        guestUuid: string,
        signal?: AbortSignal,
    ): Promise<{ attempts: VerificationAttempt[]; meta: AttemptsMeta }> {
        const url = `${API_BASE}/reservations/${encodeURIComponent(reservationUuid)}/guests/${encodeURIComponent(guestUuid)}/verification/attempts`
        const raw = await apiClient.get<unknown>(url, { signal, unwrapData: false })
        return readAttemptsResponse(raw)
    }

    /**
     * Lists reservations, SIN el semáforo de automatizaciones (ver
     * `loadAutomationStatus`: una petición por reserva, solo para las filas
     * que se ven).
     *
     * La comparte y deduplica `reservationsCache` (useReservations); por eso
     * aquí no hay caché propia. `signal` corta todas las páginas en vuelo.
     */
    async list(signal?: AbortSignal): Promise<Reservation[]> {
        return this.fetchList(signal)
    }

    /**
     * Todas las páginas de `GET /reservations`. `apiClient` desenvuelve `data` y
     * descarta `meta`, así que el antiguo «aviso si viene paginado» nunca podía
     * ver `meta.last_page`: si el backend pagina (Laravel: 15 por página por
     * defecto; en producción se observaron exactamente 15 reservas procesadas,
     * 2026-10-08) el front se quedaba con la primera página sin enterarse, y el
     * Tablero con ella. Mismo patrón que `automationService.listProviders`.
     * Un 202 es «todavía no» (`ReservationsNotReadyError`); un 2xx sin arreglo
     * es un fallo, nunca «cero reservas».
     */
    /**
     * Cuántas reservas se ven afectadas al desactivar un alojamiento o una
     * propiedad (contrato 2026-10-27 §2.6): las que corren automatizaciones, es
     * decir confirmadas, en curso e incompletas. Una sola página: solo
     * interesa `meta.total`. Los ids salen del catálogo por `slug` (§7.1) y van
     * separados por coma (§7.2). Si falta alguno o la respuesta no trae el
     * total, se LANZA: un fallo nunca se presenta como «0 reservas».
     */
    async countAffectedReservations(
        scope: { listingUuid: string } | { propertyUuid: string },
        signal?: AbortSignal,
    ): Promise<number> {
        const idsBySlug = await catalogService.getReservationStatusIdsBySlug()
        const ids = AFFECTED_RESERVATION_STATUS_SLUGS.map((slug) => idsBySlug[slug])
        if (ids.some((id) => id === undefined)) {
            throw new Error("El catálogo de estados de reserva no trae los slugs esperados.")
        }
        const qs = new URLSearchParams()
        if ("listingUuid" in scope) qs.set("listingUuid[eq]", scope.listingUuid)
        else qs.set("propertyUuid[eq]", scope.propertyUuid)
        qs.set("statusReservationId[in]", ids.join(","))
        qs.set("per_page", "1")
        const token = useAuthStore.getState().user?.token
        const res = await fetch(`${API_BASE}/reservations?${qs}`, {
            headers: { Accept: "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
            cache: "no-store",
            signal,
        })
        const json: unknown = await res.json().catch(() => ({}))
        if (!res.ok) {
            if (res.status === 401) handleSessionExpired()
            throw new ApiError(res.status, toApiErrorResponse(json, `HTTP ${res.status}`))
        }
        const meta = json && typeof json === "object" ? (json as { meta?: Record<string, unknown> }).meta : undefined
        const total = Number(meta?.total)
        if (res.status !== 200 || !Number.isInteger(total) || total < 0) {
            throw new Error("GET /reservations no devolvió `meta.total`.")
        }
        return total
    }

    private async fetchReservationsPage(page: number, signal?: AbortSignal): Promise<{ items: unknown[]; lastPage: number }> {
        // Cancelada antes de salir (p. ej. entre la página 1 y las demás): no se pide.
        signal?.throwIfAborted()
        const token = useAuthStore.getState().user?.token
        const res = await fetch(`${API_BASE}/reservations?page=${page}`, {
            headers: {
                Accept: "application/json",
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            cache: "no-store",
            signal,
        })
        const json: unknown = await res.json().catch(() => ({}))
        // Cancelada mientras se leía el cuerpo: es una cancelación, no «sin arreglo».
        signal?.throwIfAborted()
        if (res.status === 202) throw new ReservationsNotReadyError(json, page)
        if (!res.ok) {
            if (res.status === 401) handleSessionExpired()
            throw new ApiError(res.status, (json ?? { message: `HTTP ${res.status}` }) as ApiErrorResponse)
        }
        const body = (json && typeof json === "object" ? json : {}) as { data?: unknown; meta?: Record<string, unknown> }
        const items = Array.isArray(body.data) ? body.data : Array.isArray(json) ? json : null
        if (!items) {
            throw new Error(
                `GET /reservations respondió ${res.status} sin arreglo de reservas (claves: ${Object.keys(body).join(", ") || typeof json})`,
            )
        }
        // Sin `meta` = una sola página. Con `meta`, `last_page` tiene que ser un
        // entero ≥ 1: un valor raro (`NaN`, 0, texto) no se interpreta como
        // «sigue pidiendo hasta el tope».
        const rawLast = body.meta?.last_page ?? body.meta?.lastPage
        const lastPage = rawLast === undefined ? 1 : Number(rawLast)
        if (!Number.isInteger(lastPage) || lastPage < 1) {
            throw new Error(`GET /reservations: meta.last_page inválido (${String(rawLast)})`)
        }
        return { items, lastPage }
    }

    /**
     * La primera página dice cuántas hay; las demás se piden en paralelo (de a
     * `RESERVATION_PAGE_CONCURRENCY`), en vez de una tras otra. El orden se
     * conserva y cualquier página fallida sigue siendo un fallo de la lista.
     */
    private async fetchAllReservationPages(signal?: AbortSignal): Promise<unknown[]> {
        const MAX_PAGES = 100
        const first = await this.fetchReservationsPage(1, signal)
        if (first.lastPage > MAX_PAGES) {
            // Una lista parcial presentada como completa es peor que un fallo.
            throw new Error(`GET /reservations: ${first.lastPage} páginas superan el máximo de ${MAX_PAGES}; no se entrega una lista parcial`)
        }
        if (first.lastPage === 1) return dedupeById(first.items)
        console.info(`[reservations] GET /reservations viene paginado (${first.lastPage} páginas): se siguen todas.`)

        const rest = Array.from({ length: first.lastPage - 1 }, (_, i) => i + 2)
        // Una página que falla hace inútiles las demás (la lista sería parcial):
        // se cancelan, y también si quien pidió la lista la cancela.
        const pages = new AbortController()
        const cancelPages = () => pages.abort()
        signal?.addEventListener("abort", cancelPages, { once: true })
        let failure: unknown = null
        try {
            const results = await settleWithConcurrency(
                rest,
                RESERVATION_PAGE_CONCURRENCY,
                (page) => this.fetchReservationsPage(page, pages.signal),
                pages.signal,
                (_index, result) => {
                    if (result.status === "rejected" && failure === null) {
                        failure = result.reason
                        pages.abort()
                    }
                },
            )
            // Se reporta el fallo que cortó la lista, no las cancelaciones que provocó.
            if (failure !== null) throw failure
            signal?.throwIfAborted()
            return dedupeById([...first.items, ...results.flatMap((r) => (r.status === "fulfilled" ? r.value.items : []))])
        } finally {
            signal?.removeEventListener("abort", cancelPages)
        }
    }

    /**
     * Semáforo de automatizaciones de UNA reserva. Vive aparte de `list()` a
     * propósito: es una petición por reserva y solo Operaciones la necesita,
     * para las filas que se ven. Un fallo se LANZA: convertirlo en «sin
     * automatizaciones» mostraba un 500 como si el backend hubiera dicho «no
     * configurada». Quien lo pide decide cómo decirlo.
     */
    /**
     * El estado de automatizaciones de una reserva: el semáforo de siempre
     * (`status`) y los ítems de los que salen las celdas de Operaciones
     * (`lib/automation-cells`), que muestran proveedor, fechas, error y cada
     * huésped. Una sola petición por reserva, como antes.
     */
    async loadAutomationStatus(
        reservation: Pick<Reservation, "id" | "isCheckinCompleted">,
        signal?: AbortSignal,
    ): Promise<{ status: AutomationStatus; items: AutomationStatusItem[] }> {
        const items = await automationService.getReservationStatus(reservation.id, signal)
        return { status: buildTrafficLight(items, reservation.isCheckinCompleted === true), items }
    }

    private async fetchList(signal?: AbortSignal): Promise<Reservation[]> {

        try {
            // Solo `/reservations`: propiedad y alojamiento salen del payload y los
            // completa el portafolio fuera del camino crítico (`withListingNames`).
            // Antes la lista esperaba propiedades + alojamientos de CADA propiedad.
            const dataArray = await this.fetchAllReservationPages(signal)

            // Cada fila se mapea aislada: una reserva con una forma inesperada se
            // descarta (y se dice en consola), en vez de tumbar el lote entero y
            // dejar la pantalla con la lista anterior.
            const skipped: string[] = []
            const reservations = dataArray.flatMap((r: any): Reservation[] => {
                try {
                    // Sin identificador no hay ficha que abrir ni estado que consultar:
                    // la fila se descarta (y se avisa) en vez de generar enlaces inválidos.
                    const rowId = typeof r?.uuid === "string" && r.uuid ? r.uuid : r?.id != null ? String(r.id) : ""
                    if (!rowId) throw new Error("reserva sin uuid ni id")
                const checkIn = parseCalendarDate(r.arrivalDate || r.arrival_date)
                const checkOut = parseCalendarDate(r.departureDate || r.departure_date)
                
                // ── Guest name: `extra` guarda nombre y apellido por separado;
                // las reservas antiguas traen el nombre entero en guest_name ──
                const guestName = composeGuestName(r.extra)
                    || r.mainGuest?.name
                    || (typeof r.emailGuest === "string" ? r.emailGuest.split("@")[0] : "")
                    || "Huésped"

                // ── Canal: { source: { id, name, slug } }, con su nombre real ──
                const channel = readReservationChannel(r)

                // ── Listing / Property ──
                // Lo que trae el payload; el portafolio lo completa después
                // (`withListingNames`). Se prueban las claves documentadas del
                // uuid del alojamiento: ningún documento confirma una sola.
                const listing = r.listing || {}
                const listingUuid: string | undefined =
                    listing?.uuid || r.listingUuid || r.listing_uuid || undefined
                // Vacío = todavía no se sabe (lo completa el portafolio, que
                // pone «Propiedad no disponible» si tampoco la conoce). Nunca el
                // nombre del alojamiento como propiedad.
                const propertyName: string = listing?.property?.name || ""
                const propertyId = listing?.property?.uuid
                    || listing?.propertyUuid
                    || listing?.property_uuid
                    || ""
                // `listing: null` (alojamiento borrado) igual trae su nombre en `unitListings`.
                const unitName = unitLabel(listing?.name ?? readUnitListings(r)[0]?.name, listing?.internalName ?? listing?.internal_name)
                const unitId = listingUuid || r.listingId?.toString() || r.listing_id?.toString() || ""

                const status = mapReservationStatus(r)

                return [{
                    id: rowId,
                    guestName,
                    email: r.emailGuest || r.email_guest,
                    phone: r.extra?.guestPhone || r.extra?.guest_phone || undefined,
                    propertyId,
                    propertyName,
                    unitId,
                    unitName,
                    unitListings: readUnitListings(r),
                    checkIn,
                    checkOut,
                    nights: differenceInDays(checkOut, checkIn) || 1,
                    status,
            statusLabel: readReservationStatusLabel(r),
            statusId: readReservationStatusId(r),
                    source: channel?.name ?? null,
                    sourceSlug: channel?.slug ?? null,
                    totalPrice: Number(r.totalPrice || r.total_price || 0),
                    totalGuests: readCount(r.totalGuests ?? r.total_guests),
                    // Conteo de huéspedes con el check-in completo. Se leen las
                    // claves plausibles porque NINGUNA está confirmada contra un
                    // payload real de GET /reservations — ver readCount().
                    completedGuests: readCount(
                        r.completedGuests
                        ?? r.completed_guests
                        ?? r.checkinCompletedGuests
                        ?? r.checkin_completed_guests
                        ?? r.progress?.completed,
                    ),
                    // Origen técnico (contrato 2026-08-24 §2g). Se conserva aunque
                    // la lista aún no lo pinte: descartar claves que el backend ya
                    // manda es el fallo más silencioso (nada revienta, el dato
                    // simplemente nunca llega a quien lo necesite).
                    origin: readReservationOrigin(r),
                    // El flag real de la reserva (la misma fuente que el detalle); el
                    // estado global CHECKED_IN solo como respaldo de payloads viejos.
                    // Lo lee `loadAutomationStatus` al armar el semáforo.
                    isCheckinCompleted: readCheckinCompleted(r, status),
                    // Ya vienen en el `extra` de la lista (observado 2026-11-19): las
                    // celdas de Link y Contrato los muestran sin pedir la ficha.
                    checkinLinkDelivery: readCheckinLinkDelivery(r.extra),
                    digitalContract: readDigitalContract(r.extra),
                }]
                } catch (error) {
                    skipped.push(String(r?.uuid ?? r?.id ?? "?"))
                    console.error("[reservations] fila descartada por forma inesperada:", r?.uuid ?? r?.id, error)
                    return []
                }
            })
            if (skipped.length > 0) {
                console.error(`[reservations] ${skipped.length} reserva(s) no se pudieron mapear y NO se muestran: ${skipped.join(", ")}`)
            }

            // El semáforo de automatizaciones NO viene aquí: son N peticiones
            // (una por reserva) y salían todas a la vez, también para el
            // Tablero, que no las usa. Operaciones las pide por fila visible con
            // `loadAutomationStatus`.
            return reservations
        } catch (error) {
            // Cancelar (refresco que reemplaza, nadie mirando) no es un fallo que
            // reportar, y un 202 tampoco: es «todavía no», lo reintenta quien pidió
            // la lista y lo registra una sola vez (con página e intento).
            const expected = (error as { name?: string })?.name === "AbortError" || error instanceof ReservationsNotReadyError
            if (!expected) {
                console.error("[ReservationsService] Error listing reservations:", error)
            }
            throw error
        }
    }
}

export const reservationsService = new ReservationsService()
