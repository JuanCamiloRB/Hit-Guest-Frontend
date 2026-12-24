/**
 * Property Automations — Types
 * Aligned with /api/v1/property-automations API spec.
 *
 * UUID policy: all public endpoints use UUID. Integer IDs are never exposed.
 * Status:      statusProviderId 8 = active, 10 = inactive (no boolean isActive field).
 */

import type { LucideIcon } from "lucide-react"
import type { ContractRoutingView, ContractType } from "./contract-routing"
import type { CredentialsStatus } from "@/lib/credentials-rejection"

// ─── Primitive Types ──────────────────────────────────────────────────

/** 8 = active, 10 = inactive */
export type AutomationStatus = 8 | 10

export type GuestType = "main_guest" | "secondary_guest" | "all"
export type UsageRecordStatus = "pending" | "completed" | "failed"
export type LockType = "unit_entrance" | "building_entrance" | "amenity"

/**
 * Status of an automation for a given reservation (GET /automation-status).
 * `blocked` (nota backend 2026-12-24): una programada que ya debía salir y algo
 * la frena (check-in incompleto, alojamiento o propiedad inactivos). Es un
 * estado calculado, sin registro: no trae `usageRecordId` ni `lastRunAt`, no se
 * reintenta, y sale sola cuando se completa lo que falta.
 */
export type AutomationLiveStatus = "not_started" | "pending" | "completed" | "failed" | "blocked"

/**
 * Tipo de automatización que declara el backend (`automationType`), en
 * TRI-ESTADO a propósito:
 *  - `string` → es esa automatización (p. ej. `checkin_link_delivery`).
 *  - `null`   → el backend afirma que NO es automatización (contrato
 *               2026-09-27 §13.2: el provider de OTA). Se excluye del catálogo.
 *  - ausente  → el backend no lo dice (providers históricos sin verificar por
 *               curl). Se conserva: filtrar por la ausencia escondería todas
 *               las tarjetas.
 */
export type AutomationTypeValue = string | null

/**
 * Canal por el que salió un cobro del link de check-in (contrato 2026-09-27
 * §13.6). WhatsApp y OTA comparten `providerSlug` — este es el discriminador.
 */
export type DeliveryRecordChannel = "whatsapp" | "ota_inbox"

// ─── Backend API Types ────────────────────────────────────────────────

/** A single automation record from the backend (property_automations table) */
export interface PropertyAutomation {
  uuid: string                          // UUID7 — used in all endpoint URLs
  propertyUuid: string
  providerId: number | null
  name: string
  guestType: GuestType
  executionOrder: number
  parameters: Record<string, unknown>
  token: string | null
  statusProviderId: AutomationStatus    // 8 = active, 10 = inactive
  deletedAt: string | null
  /** Ver `AutomationTypeValue`. Ausente = el backend no lo informó. */
  automationType?: AutomationTypeValue
  // Sideloaded relationships (opt-in: ?includeProvider=true / ?includeProperty=true)
  provider?: Provider | null
  property?: unknown | null
  usageRecords?: AutomationUsageRecord[] | null
  /** Solo en la automation de firma (contrato 2026-10-19). Ausente = backend anterior. */
  contractRouting?: ContractRoutingView | null
  /**
   * Nota backend 2026-11-12 (`fix/secretos-solo-dueno`), ver `SecretMetadata`.
   * En la automatización de la propiedad la completitud vale `null` si no es
   * TRA/SIRE o si está en modo por alojamiento; el lector la deja ausente.
   */
  credentialsComplete?: boolean
  missingCredentialKeys?: string[]
  storedSecretKeys?: string[]
  secretHints?: Record<string, string>
  /**
   * Nota backend 2026-11-11: no-`null` = el proveedor rechazó las credenciales
   * y esta configuración está en pausa hasta volver a guardarlas. El
   * normalizador solo lo deja si la respuesta lo trae: ausente = no se sabe.
   */
  credentialsStatus?: CredentialsStatus | null
  // Derived helpers — set by service normalize(), never sent to API
  isActive: boolean                     // = statusProviderId === 8
  providerName?: string | null          // = provider.parameters.slug
  /** @deprecated use executionOrder */
  automationOrder?: number
}

/**
 * Una fila que el backend declara que corresponde crear para una propiedad,
 * dentro de `provider.parameters.default_setup.slots`.
 *
 * Es el contrato que responde "qué automatizaciones aplican a este país":
 * `GET /providers?country=CO` filtra por `applicable_countries` y cada provider
 * trae sus slots. Verificado contra guest.hit.tools el 2026-08-13 — hoy devuelve
 * hitguest_signature(10), ttlock(20), pdf_report(30), tra_colombia(40) y
 * sire_colombia(50 y 51).
 *
 * Reemplaza lo que el frontend tenía escrito a mano: el `executionOrder`
 * canónico 1..8 no existe (los reales son 10/20/30/40/50/51), y las claves de
 * `parameters` tampoco coincidían — TTLock pide además `client_id` y
 * `client_secret`.
 */
export interface ProviderSetupSlot {
  name: string
  order: number
  guest_type: GuestType
  /** 8 = nace activa (hitguest_signature), 10 = nace inactiva (el resto). */
  status_provider_id: AutomationStatus
  /** Plantilla con las claves exactas que el provider espera; valores vacíos. */
  parameters?: Record<string, unknown>
}

/**
 * `parameters.billing` de un provider: lo que cuesta cada uso y si se cobra.
 * `scope` dice POR QUÉ se cobra (hoy solo se conoce `per_execution`); un valor
 * desconocido se conserva y la UI muestra el monto sin unidad.
 */
export interface ProviderBilling {
  billable: boolean
  unit_cost: number
  scope?: string
}

/** Provider record from GET /api/v1/providers */
export interface Provider {
  id: number
  name: string
  description: string | null
  /** Ver `AutomationTypeValue`. Ausente = el backend no lo informó. */
  automationType?: AutomationTypeValue
  /**
   * Solo en proveedores de firma (nota 2026-12-23): por tipo de contrato, una
   * recomendación ya redactada en el idioma del request («Con TuFirma, la firma
   * de la garantía tiene mayor respaldo legal.»). Se muestra tal cual y no
   * bloquea. `[]` o sin la clave = sin recomendaciones (ausente aquí).
   */
  signatureRecommendations?: Partial<Record<ContractType, string>>
  parameters: {
    /** Vacío en filas Integration que comparten la tabla pero no son automations. */
    slug: string
    /**
     * Qué filas corresponde crear para una propiedad de un país donde este
     * provider aplica. `enabled: false` = no se ofrece (hoy: tufirma y
     * stripe_card_on_file).
     */
    default_setup?: {
      enabled: boolean
      slots: ProviderSetupSlot[]
    }
    /**
     * Solo `path`. `tokenName` y `tokenAbilities` describen credenciales, no se
     * usan, y `sanitizeProvider()` los descarta antes de que el objeto llegue
     * acá — declararlos haría que el tipo afirme algo falso.
     */
    internalUse?: { path: string }
    billing?: ProviderBilling
    /** Presente solo en los providers de identidad (didit, textract). */
    verification_type?: string
    /** ISO2 country codes where this provider applies, or ["ALL"]. */
    applicable_countries?: string[]
    /**
     * Present only on signature-capable providers (tufirma, hitguest_signature).
     * `contract_types` is the SOURCE OF TRUTH for which contract_type a
     * provider can sign — never hardcode this per MD §3.2, a third provider
     * could appear without a frontend release if this is read dynamically.
     */
    signature?: {
      /** true = signs inside the portal (native canvas); false = external/async (email). */
      synchronous: boolean
      contract_types: ContractType[]
    }
  }
  order: number
  statusProviderId: number
}

/** Providers whose `parameters.signature` is present — the only ones relevant to contract routing. */
export function isSignatureProvider(provider: Provider): boolean {
  return provider.parameters?.signature != null
}

/** La recomendación del backend para firmar `contractType` con `provider`, o `null`. */
export function signatureRecommendation(provider: Provider | undefined, contractType: ContractType): string | null {
  return provider?.signatureRecommendations?.[contractType] ?? null
}

/** Whether `provider` can sign `contractType`, per its own advertised capabilities. */
export function providerSupportsContractType(provider: Provider, contractType: ContractType): boolean {
  return provider.parameters?.signature?.contract_types.includes(contractType) ?? false
}

/**
 * Live automation status for a reservation, from
 * GET /api/v1/reservations/{uuid}/automation-status.
 * One entry per active property automation, ordered by execution_order.
 */
/** Checkin gate required before an automation may be dispatched. */
export type CheckinGate = "reservation" | "main_guest"

export interface AutomationStatusItem {
  automationUuid: string
  automationName: string
  providerSlug: string
  status: AutomationLiveStatus
  lastError: string | null
  /**
   * El error ya redactado por el backend (con `blocked`, nota 2026-12-24: «1 de
   * 10 huéspedes…»). Manda sobre la traducción local de `lastError`.
   */
  lastErrorMessage: string | null
  lastRunAt: string | null              // "YYYY-MM-DD HH:mm:ss" in America/Bogota
  usageRecordId: number | null          // used for redispatch; null if never run
  contractPdfPath: string | null        // signed contract PDF path (tufirma)
  // ── Backend-provided action flags (dispatch panel contract) ──
  /** true if it ever completed successfully (independent of current status). */
  wasSuccessful: boolean
  lastSuccessAt: string | null          // "YYYY-MM-DD HH:mm:ss" in America/Bogota
  /** Gate required for dispatch; null = no gate. */
  requiresCheckin: CheckinGate | null
  /** Extra gate that applies only to redispatch. */
  redispatchRequiresCheckin: "main_guest" | null
  /** Whether the provider allows manual dispatch/redispatch at all. */
  canManualDispatch: boolean
  reservationCheckinCompleted: boolean
  mainGuestCheckinCompleted: boolean
  /** Authoritative flag for the "Dispatch" button. */
  canDispatch: boolean
  /** Authoritative flag for the "Redispatch" button. */
  canRedispatch: boolean
  /**
   * Por qué no se ofrece el despacho, listo para mostrar (nota backend
   * 2026-12-19): la salida a SIRE antes del día de salida, o ningún huésped
   * elegible. `null` en cualquier otro caso.
   */
  dispatchBlockedMessage: string | null
  /**
   * Automatización POR HUÉSPED (contrato 2026-10-27 §2.5): disparos
   * `on_guest_checkin_completed` u `on_physical_checkout`, p. ej. SIRE. Su
   * `canDispatch` de arriba significa «hay algún huésped elegible sin
   * ejecución».
   */
  isPerGuest: boolean
  /** Un elemento por huésped; vacío en las de nivel reserva. */
  guests: AutomationGuestStatus[]
}

/** `skipped` = no aplica a ese huésped (p. ej. SIRE con un huésped nacional). */
export type AutomationGuestLiveStatus = AutomationLiveStatus | "skipped"

export interface AutomationGuestStatus {
  guestUuid: string
  name: string
  isMainGuest: boolean
  checkinCompleted: boolean
  status: AutomationGuestLiveStatus
  /**
   * Por qué el huésped está en ese estado, redactado por el backend (nota
   * 2026-12-22): «No aplica: es solo para huéspedes extranjeros.», «No se envía:
   * falta la nacionalidad del huésped.». `null` = nada que mostrar.
   */
  statusMessage: string | null
  /** Para reintentar a ESTE huésped. */
  usageRecordId: number | null
  /** Código del último error, para lógica. */
  lastError: string | null
  /** El mismo error en palabras, redactado por el backend; manda sobre la traducción local. */
  lastErrorMessage: string | null
  lastRunAt: string | null
  /** Autoritativos (backend): nunca se infieren del estado. */
  canDispatch: boolean
  canRedispatch: boolean
}

/** Structured error detail for a failed dispatch (automation-records). */
export interface AutomationErrorDetail {
  message: string
  httpStatus: number | null             // external HTTP status; null for non-HTTP errors
  httpBody: string | null               // raw external body; null for non-HTTP errors
}

/** What originated a dispatch attempt (automation-records `triggeredBy`). */
export type AutomationTriggeredBy =
  | "on_checkin_completed"
  | "on_main_guest_checkin_completed"
  | "on_guest_checkin_completed"
  | "at_time_of_day"
  | "on_physical_checkout"
  | "after_automation"
  | "on_main_guest_form_submitted"
  | "manual_dispatch"
  | "manual_redispatch"
  | "manual_resend"

/** Automation execution history entry from GET /api/v1/reservations/{uuid}/automation-records */
export interface AutomationUsageRecord {
  id: number
  status: UsageRecordStatus
  /** Origin of the attempt (automatic trigger or manual action). */
  triggeredBy: AutomationTriggeredBy | string | null
  automationUuid: string | null         // null if automation was permanently deleted
  automationName: string | null
  providerSlug: string | null
  guestUuid: string | null
  billable: boolean
  unitCost: string | null               // decimal string, 4 places
  /** null if not failed; a `{message,...}` object when status === "failed"
   *  (older backends may still send a plain string). */
  lastError: string | AutomationErrorDetail | null
  /**
   * Texto listo para el PM que redacta el backend (nota 2026-12-18): se muestra
   * tal cual y manda sobre la traducción local de `lastError`, que es el código
   * para lógica. `null` en registros anteriores a la nota.
   */
  /**
   * Con qué proveedor se cobró, ya legible («TuFirma»), nota backend
   * 2026-12-20. Distinto de `automationName`: un contrato de TuFirma corre
   * dentro de la automatización «HitGuest Signature».
   */
  providerName: string | null
  displayMessage: string | null
  responsePayload: Record<string, unknown> | null
  /**
   * Solo en el envío del link: `whatsapp` u `ota_inbox`, leído de
   * `responsePayload.channel`. `null` = no vino (registros previos al addendum:
   * entonces solo existía WhatsApp).
   */
  channel: DeliveryRecordChannel | null
  createdAt: string                     // "YYYY-MM-DD HH:mm:ss"
  updatedAt: string
}

// ─── Payload Types ────────────────────────────────────────────────────

/** POST /api/v1/property-automations */
export interface PropertyAutomationCreatePayload {
  propertyUuid: string
  providerId?: number | null
  name: string                          // required, max 120 chars
  guestType: GuestType                  // required
  executionOrder?: number               // min 1
  parameters: Record<string, unknown>  // required (can be {})
  statusProviderId: AutomationStatus    // required: 8=active, 10=inactive
}

/**
 * PATCH /api/v1/property-automations/{uuid}
 * All fields optional. NOTE: providerId and propertyUuid cannot be changed here — use configure.
 */
export interface PropertyAutomationUpdatePayload {
  name?: string
  guestType?: GuestType
  executionOrder?: number
  parameters?: Record<string, unknown>
  statusProviderId?: AutomationStatus
}

/**
 * PATCH /api/v1/property-automations/{uuid}/configure
 * Primary endpoint for activation/deactivation and provider-specific config.
 *   Activate:   { statusProviderId: 8, providerId: <id>, parameters: { ... } }
 *   Deactivate: { statusProviderId: 10 }
 * Digital Contract is optional and is identified by provider.parameters.signature.
 * Its executionOrder is country-dependent.
 */
export interface PropertyAutomationConfigurePayload {
  statusProviderId: AutomationStatus    // required
  providerId?: number                   // required when activating identity: guestType != all + order <= 2
  parameters?: Record<string, unknown>
}

/** @deprecated Use PropertyAutomationUpdatePayload */
export interface PropertyAutomationPayload extends PropertyAutomationUpdatePayload {
  automationOrder?: number
  providerName?: string | null
}

// ─── Provider Parameter Schemas ───────────────────────────────────────

/** TTLock lock item */
export interface TTLockLock {
  lock_id: number
  name: string
  type: LockType
}

/** TTLock provider parameters (slug: "ttlock") */
export interface TTLockParameters {
  username: string
  password: string
  /** Obligatorias desde ago-2026: deben ser las credenciales del cliente, no las de HIT. */
  client_id: string
  client_secret: string
  locks: TTLockLock[]
}

/** PDF Report provider parameters (slug: "pdf-report") */
export interface PdfReportParameters {
  recipients: string[]                  // min 1 valid email
}

/** TRA Colombia provider parameters (slug: "tra-colombia") */
export interface TraColombiaParameters {
  token: string
  rnt: string
}

/** SIRE Colombia provider parameters (slug: "sire-colombia") */
export interface SireColombiaParameters {
  document_type: string
  document_number: string
  password: string
  /** Override opcional: solo para PMs que reportan por más de una empresa. */
  company_code?: string
}

// ─── Frontend UI Definition Types ────────────────────────────────────

/** Schema definition for a parameter field in the config form */
export interface ParameterFieldSchema {
  key: string
  label: string
  type: "text" | "password" | "email" | "select" | "number" | "array" | "string_array" | "textarea"
  required: boolean
  placeholder?: string
  options?: { value: string; label: string }[]
  arrayItemSchema?: ParameterFieldSchema[]
  /** For type "string_array": the input type of each scalar item (e.g. "email"). */
  itemType?: "text" | "email"
  /** Ayuda bajo el campo, propia del esquema. Una pista que pase quien lo pinta manda sobre esta. */
  hint?: string
}

/** A provider option shown in the UI for an automation order */
export interface ProviderOption {
  value: string                         // must match provider.parameters.slug
  label: string
  /**
   * El label sin el sustantivo, para componerlo dentro de otra frase
   * ("Identidad verificada · avanzada"). Vive junto al `label` a propósito:
   * las dos formas del MISMO nombre se renombran a la vez o divergen, que es
   * exactamente lo que pasó cuando el detalle de reserva se quedó diciendo
   * "Verificado con Didit" después del rename a "Verificación avanzada".
   *
   * Solo lo llenan las opciones cuyo nombre se reusa en otra frase (hoy, las
   * de identidad). Sin él, quien componga cae al `label` completo.
   */
  shortLabel?: string
  description: string
  parametersSchema: ParameterFieldSchema[]
  /**
   * La tarifa del provider al que quedó ligada la opción (`bindCatalogProviders`).
   * Ausente = el catálogo no la trae; la tarjeta lo dice, nunca la supone.
   */
  billing?: ProviderBilling
  /**
   * Optional known provider id, used as a fallback when the slug can't be resolved
   * from GET /providers (e.g. the record isn't returned by the active-only filter).
   */
  providerId?: number
}

/** Static UI metadata for each automation order (not from API) */
export interface AutomationDefinition {
  order: number
  id: string
  title: string
  description: string
  icon: LucideIcon
  /** Ícono y columna de la tarjeta. Un solo tratamiento para todas
   *  (`text-primary` sobre `bg-primary/5`): los colores de estado no son
   *  colores de categoría (docs/hitguest-design-system.md §2). */
  color: string
  bgColor: string
  providerOptions: ProviderOption[]
  guestType: "main" | "secondary" | "all"   // UI label; convert via mapGuestTypeToApi()
  requiresConfig: boolean
  /**
   * La unidad puede APAGAR esta automatización aunque no tenga parámetros que
   * sobreescribir (contrato 2026-09-27: identidad desactivada por listing ⇒
   * sus huéspedes van a captura de documento). Es una capacidad distinta de
   * `listingOverrideSchema`: tener campos y poder apagarse no son lo mismo.
   */
  supportsListingStatusOverride?: boolean
  /**
   * Parameters that a listing can override from the property-level automation.
   * If undefined or empty, this automation cannot be overridden at the listing level.
   * TTLock → lock_id only; SIRE → company_code; TRA → token + rnt
   */
  listingOverrideSchema?: ParameterFieldSchema[]
  /**
   * El `billing.scope` del provider no describe cómo cobra ESTA automatización,
   * así que la tarjeta muestra el monto sin unidad. SIRE: factura una vez por
   * reserva aunque haya varias ejecuciones (y tiene dos tarjetas), así que
   * «cada vez que se ejecuta» prometería un cobro que no ocurre.
   */
  hideCostUnit?: boolean
}

// ─── Listing Automation Overrides ────────────────────────────────────
//
// A per-listing override for a property-level automation. One override per
// (listing, propertyAutomation) pair. Aligned with the real backend API:
//   GET    /listings/{listingUuid}/automation-overrides?includePropertyAutomation=1
//   GET    /listing-automation-overrides/{uuid}
//   POST   /listing-automation-overrides              (listingUuid in body)
//   PATCH  /listing-automation-overrides/{uuid}
//   DELETE /listing-automation-overrides/{uuid}
//   POST   /listing-automation-overrides/{uuid}/restore
//
// Status (statusRecordId, catalog_category_id = 3): 6 = active, 7 = inactive.

/** 6 = active (override applies), 7 = inactive (automation skipped for this listing) */
export type ListingOverrideStatus = 6 | 7

export const LISTING_OVERRIDE_STATUS = {
  ACTIVE: 6 as ListingOverrideStatus,
  INACTIVE: 7 as ListingOverrideStatus,
} as const

/** Nested property automation, included via ?includePropertyAutomation=1 */
export interface ListingOverridePropertyAutomation {
  uuid: string
  propertyUuid?: string
  providerId?: number | null
  name: string
  guestType?: GuestType
  executionOrder?: number
  parameters: Record<string, unknown> | null   // base params (used to show effective value)
  token?: string | null
  statusProviderId?: number
  provider?: Provider | null
}

/**
 * Lo que la unidad EJECUTA de verdad (contrato 2026-10-14). `null` = nada:
 * override desactivado o propiedad con la verificación apagada.
 */
export interface OverrideEffectiveProvider {
  id: number
  name: string | null
  slug: string | null
  verificationType: string | null
}

/** De dónde sale el proveedor efectivo: elección propia, heredado, o ninguno. */
export type OverrideProviderSource = "listing" | "property" | null

export interface ListingAutomationOverride {
  uuid: string
  listingUuid: string
  propertyAutomationUuid: string
  parameters: Record<string, unknown> | null   // delta merged over the automation's base parameters
  /**
   * Token INTERNO de HIT del override. El PM no lo escribe ni lo ve: el token
   * del Ministerio de TRA va en `parameters.token` (contrato 2026-11-10). Solo
   * lectura; ningún payload lo envía.
   */
  token: string | null
  statusRecordId: ListingOverrideStatus         // 6 = active, 7 = inactive
  /**
   * Completitud de las credenciales del override (TRA/SIRE). Documentada en la
   * nota backend 2026-11-12, sin verificar por curl. `undefined` = el backend
   * no lo informa: «no pudimos confirmar». Nunca se deduce de los valores,
   * porque un secreto guardado le llega omitido a quien no es el dueño.
   */
  credentialsComplete?: boolean
  /** Claves que faltan según el backend. `undefined` = no informado. */
  missingCredentialKeys?: string[]
  /**
   * Secretos con valor guardado (nota 2026-11-12). Lo reciben todos, también
   * quien no puede ver el valor: es la única forma de decir «Guardada» sin él.
   * `undefined` = backend anterior a la nota.
   */
  storedSecretKeys?: string[]
  /**
   * Últimos 4 caracteres del token de TRA y del `client_secret` de TTLock,
   * solo cuando el secreto está oculto para quien pregunta. Las contraseñas
   * nunca traen pista.
   */
  secretHints?: Record<string, string>
  /**
   * Nota backend 2026-11-11: no-`null` = el proveedor rechazó las credenciales
   * y la credencial propia de este alojamiento está en pausa hasta volver a guardarlas. El
   * normalizador solo lo deja si la respuesta lo trae: ausente = no se sabe.
   */
  credentialsStatus?: CredentialsStatus | null
  /** Proveedor que ELIGIÓ la unidad (identidad). `null` = no eligió: hereda. */
  providerId?: number | null
  effectiveProvider?: OverrideEffectiveProvider | null
  /**
   * `undefined` = backend anterior al contrato (no lo manda); `null` = la
   * unidad no ejecuta nada. Nunca se confunden.
   */
  providerSource?: OverrideProviderSource
  /** Solo en el override de la automation de firma (contrato 2026-10-19). */
  contractRouting?: ContractRoutingView | null
  deletedAt: string | null
  propertyAutomation?: ListingOverridePropertyAutomation | null
  // Derived helper — set by service normalize(), never sent to API.
  isActive: boolean                             // = statusRecordId === 6
}

/** POST /api/v1/listing-automation-overrides — listingUuid goes in the body. */
export interface ListingAutomationOverrideCreatePayload {
  listingUuid: string
  propertyAutomationUuid: string
  statusRecordId: ListingOverrideStatus
  parameters?: Record<string, unknown> | null
  // Sin `token`: es interno de HIT y el front no lo escribe (contrato 2026-11-10).
  /** Solo identidad y solo con `statusRecordId: 6` (con 7 el backend responde 422). */
  providerId?: number | null
}

/** PATCH /api/v1/listing-automation-overrides/{uuid} — all fields optional. */
export interface ListingAutomationOverrideUpdatePayload {
  statusRecordId?: ListingOverrideStatus
  parameters?: Record<string, unknown> | null
  // Sin `token`: es interno de HIT y el front no lo escribe (contrato 2026-11-10).
  /** `null` = volver a heredar el proveedor de la propiedad. */
  providerId?: number | null
}

/** Effective parameters for display: base automation params merged with the override delta. */
export function effectiveOverrideParameters(
  override: ListingAutomationOverride,
): Record<string, unknown> {
  return {
    ...(override.propertyAutomation?.parameters ?? {}),
    ...(override.parameters ?? {}),
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────

/** Map UI guest type labels to API GuestType enum values */
export function mapGuestTypeToApi(guestType: "main" | "secondary" | "all"): GuestType {
  if (guestType === "main") return "main_guest"
  if (guestType === "secondary") return "secondary_guest"
  return "all"
}

// ─── Composite State (for UI) ─────────────────────────────────────────

/** Merged state: definition + live API record (null = not yet created) */
export interface AutomationCardState {
  definition: AutomationDefinition
  automation: PropertyAutomation | null
  isActive: boolean
  providerName: string | null
  isSaving: boolean
}

// ─── Constants ────────────────────────────────────────────────────────

export const AUTOMATION_STATUS = {
  ACTIVE: 8 as AutomationStatus,
  INACTIVE: 10 as AutomationStatus,
} as const

export const AUTOMATION_ORDERS = {
  IDENTITY_VERIFICATION_MAIN: 1,
  IDENTITY_VERIFICATION_SECONDARY: 2,
} as const

export const GUEST_TYPE_LABELS: Record<GuestType, string> = {
  main_guest: "Huésped principal",
  secondary_guest: "Huéspedes secundarios",
  all: "Todos los huéspedes",
}
