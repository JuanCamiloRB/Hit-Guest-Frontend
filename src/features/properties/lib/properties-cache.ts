import { bffFetch } from "@/lib/bff-client"
import { createStaleCache } from "@/lib/stale-cache"
import type { Property, Unit } from "@/types"
import { derivePropertyBadges, type PropertyAutomationOverviewRow, type PropertyBadge } from "./property-badges"
import { canonicalSlug } from "../services/automation-service"
import { AUTOMATION_STATUS } from "../types/automation"
import { readPropertyTypeId } from "./property-type"
import { apiResponseToFormData } from "../types"
import { readExternalPmsConnections, type ExternalPmsConnection } from "./external-pms-ids"
import { readDeclaredCapacity } from "./declared-capacity"
import { readPmsCategory, type PmsCategory } from "./pms-category"
import { readLinkDeliveryConfigured } from "./pending-checkin-links"

/** A listing plus the raw API fields the listings table reads (lock id, locale…). */
export interface PortfolioListing extends Unit {
    /** Lock identifier configured for this listing, when the PM set one. */
    lockId: string | null
    /** `extra.bedRoom` («Habitaciones o camas» en el formulario); `null` = sin declarar. */
    bedrooms: number | null
    /** `extra.bathRoom`; `null` = sin declarar. */
    bathrooms: number | null
    /**
     * Con qué PMS o canal está vinculado (`pmsIdentifiers`). `[]` = la respuesta
     * afirma que no tiene ninguno; `null` = la respuesta no trajo la clave.
     */
    connections: ExternalPmsConnection[] | null
    /** Categoría del PMS (`pmsCategory`, solo lectura); `null` = no es una habitación de un PMS. */
    category: PmsCategory | null
}



/** Resumen por propiedad para las tarjetas. `badges: null` = no se pudo saber. */
export interface PropertyOverview {
    activeListings: number
    badges: PropertyBadge[] | null
}

export interface Portfolio {
    properties: Property[]
    listings: PortfolioListing[]
    /** Por uuid de propiedad: alojamientos activos e insignias de automatizaciones. */
    overview: Record<string, PropertyOverview>
    /**
     * Los proveedores con una automatización ACTIVA (8) en alguna propiedad de la
     * cuenta (slug canónico). `null` = no se sabe (el agregado no lo trajo o falló
     * la consulta de una propiedad): quien lo use no puede concluir «no se usa».
     */
    automationSlugs?: ReadonlySet<string> | null
    /**
     * Por uuid de propiedad: los proveedores cuyas automatizaciones existen en
     * ella y están TODAS apagadas. Una propiedad cuya consulta falló no aparece
     * (no se sabe). `null` = el agregado no lo trajo.
     */
    inactiveSlugsByProperty?: Readonly<Record<string, ReadonlySet<string>>> | null
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type AggregatedResponse = {
    properties: any[]
    listings: any[]
    automationsByProperty?: Record<string, PropertyAutomationOverviewRow[] | null>
}

function readExtra(raw: any): Record<string, any> {
    return raw.extra ?? {}
}

export function toProperty(raw: any, index: number): Property {
    const formData = apiResponseToFormData(raw)
    const extra = readExtra(raw)
    const isActive = formData.statusRecordId === 1 || formData.statusRecordId === 6

    return {
        id: raw.uuid || String(index + 1),
        uuid: raw.uuid,
        name: formData.name,
        description: formData.description || "",
        email: formData.email,
        phone: formData.phone,
        address: {
            line1: formData.address,
            city: formData.city,
            country: "Colombia",
        },
        address_detail: formData.addressDetail,
        city: formData.city,
        state: formData.state,
        country_id: formData.countryId,
        geo_location:
            formData.latitude && formData.longitude
                ? `${formData.latitude},${formData.longitude}`
                : null,
        timezone: formData.timezone,
        status_record_id: formData.statusRecordId,
        status: isActive ? "ACTIVE" : "INACTIVE",
        linkDeliveryConfigured: readLinkDeliveryConfigured(raw),
        // "" = sin tipo informado (la tarjeta lo dice); nunca un id inventado.
        type: String(readPropertyTypeId(raw) ?? ""),
        thumbnailUrl: formData.thumbnailUrl,
        created_at: raw.createdAt,
        updated_at: raw.updatedAt,
        extra: {
            ...extra,
            propertyTypeId: readPropertyTypeId(raw),
            thumbnailUrl: formData.thumbnailUrl,
        },
    } as unknown as Property
}

export function toListing(raw: any, index: number): PortfolioListing {
    const extra = readExtra(raw)
    // 0 o ausente = sin precio: la tabla decía «$0» y lo leía como un precio.
    const rawPrice = Number(raw.price || raw.start_price || raw.startPrice || raw.total_price || extra.startPrice || 0)
    const price = Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : null
    const rawCurrency = extra.currency ?? raw.currency
    const currency = typeof rawCurrency === "string" && rawCurrency.trim() ? rawCurrency.trim().toUpperCase() : null
    const rawCapacity = Number(extra.maxOccupancy || extra.max_occupancy || raw.maxOccupancy || 0)
    // Activo si cualquiera de las formas del estado lo dice (la tabla de
    // alojamientos siempre lo leyó así).
    const isActive = [raw.statusRecordId, raw.status_record_id, raw.statusRecord?.id].some((id) => id === 1 || id === 6)
    const lockId = extra.lockId ?? extra.lock_id ?? extra.ttlockId ?? raw.lockId

    return {
        id: raw.uuid || String(index + 1),
        uuid: raw.uuid,
        propertyId:
            raw._propertyUuid || raw.propertyUuid || raw.property_uuid || raw.property_id || "",
        name: raw.name ?? "",
        number: raw.internalName || raw.internal_name || "",
        type: "ENTIRE_PLACE",
        // Sin capacidad declarada (o 0): `null`. Antes se asumía 2 y la tabla lo
        // mostraba como dato en casi todas las filas.
        capacity: Number.isFinite(rawCapacity) && rawCapacity > 0 ? rawCapacity : null,
        amenities: [],
        pricePerNight: price,
        currency,
        status: isActive ? "ACTIVE" : "INACTIVE",
        inheritWifi: false,
        lockId: lockId ? String(lockId) : null,
        // Nunca el 1 por omisión del formulario (`declared-capacity`).
        bedrooms: readDeclaredCapacity(raw).bedrooms,
        bathrooms: readDeclaredCapacity(raw).bathrooms,
        connections: readExternalPmsConnections(raw),
        category: readPmsCategory(raw),
    }
}

/**
 * Resumen por propiedad: alojamientos activos + insignias de automatizaciones
 * encendidas. Solo lo que el backend afirma: un fetch de automations caído
 * llega como `null` y la tarjeta no muestra insignias (ni la ausencia de
 * cerradura) en vez de afirmar «nada configurado».
 */
function buildOverview(response: AggregatedResponse, listings: PortfolioListing[]): Record<string, PropertyOverview> {
    const autoMap = response.automationsByProperty ?? {}
    const activeCounts: Record<string, number> = {}
    for (const unit of listings) {
        if (unit.status === "ACTIVE" && unit.propertyId) {
            activeCounts[unit.propertyId] = (activeCounts[unit.propertyId] ?? 0) + 1
        }
    }
    const overview: Record<string, PropertyOverview> = {}
    const propertyUuids = new Set<string>([
        ...(response.properties ?? []).map((p) => String(p.uuid)),
        ...Object.keys(autoMap),
    ])
    for (const uuid of propertyUuids) {
        overview[uuid] = {
            activeListings: activeCounts[uuid] ?? 0,
            badges: derivePropertyBadges(autoMap[uuid] ?? null),
        }
    }
    return overview
}

/**
 * Las propiedades solas: liviano, pinta las tarjetas enseguida. Va aparte del
 * portafolio a propósito: ese hace en servidor una consulta de alojamientos y
 * otra de automatizaciones POR PROPIEDAD, y esperarlo retrasaría la primera
 * pintura.
 */
export const propertiesCache = createStaleCache(async (): Promise<Property[]> => {
    const response = await bffFetch<{ data?: any[] }>("/api/bff/properties")
    return (response.data ?? []).map(toProperty)
})

/**
 * El portafolio agregado (propiedades + alojamientos + resumen). Lo comparten
 * Propiedades (pestaña Alojamientos, conteos, insignias) y el panel de iCal.
 */
export const portfolioCache = createStaleCache(async (): Promise<Portfolio> => {
    const response = await bffFetch<AggregatedResponse>("/api/bff/properties-with-listings")
    const listings = (response.listings ?? []).map(toListing)
    return {
        properties: (response.properties ?? []).map(toProperty),
        listings,
        overview: buildOverview(response, listings),
        automationSlugs: readAutomationSlugs(response),
        inactiveSlugsByProperty: readInactiveSlugsByProperty(response),
    }
})

/**
 * Qué proveedores tiene ACTIVOS la cuenta, sumando todas sus propiedades
 * (Operaciones oculta las columnas que nadie usa). Una automatización creada
 * pero apagada (10) en todas las propiedades no cuenta: es lo habitual (visto
 * en producción el 2026-11-19: TTLock, TRA, SIRE y PDF apagados en las 15
 * propiedades de una cuenta). Una propiedad cuya consulta falló (`null`) deja
 * todo en `null`: sin certeza no se oculta nada.
 */
export function readAutomationSlugs(response: { automationsByProperty?: Record<string, PropertyAutomationOverviewRow[] | null> }): ReadonlySet<string> | null {
    const map = response.automationsByProperty
    if (!map) return null
    const slugs = new Set<string>()
    for (const rows of Object.values(map)) {
        if (rows === null || !Array.isArray(rows)) return null
        for (const row of rows) {
            if (row?.statusProviderId === AUTOMATION_STATUS.ACTIVE && typeof row.providerSlug === "string" && row.providerSlug.trim()) {
                slugs.add(canonicalSlug(row.providerSlug))
            }
        }
    }
    return slugs
}

/**
 * Por propiedad, los proveedores que existen ahí y están apagados en TODAS sus
 * filas. Con dos filas del mismo proveedor (SIRE entrada y salida comparten
 * slug) y una encendida, no se afirma nada: el slug no dice cuál es cuál.
 */
export function readInactiveSlugsByProperty(response: { automationsByProperty?: Record<string, PropertyAutomationOverviewRow[] | null> }): Record<string, ReadonlySet<string>> | null {
    const map = response.automationsByProperty
    if (!map) return null
    const result: Record<string, ReadonlySet<string>> = {}
    for (const [propertyUuid, rows] of Object.entries(map)) {
        if (rows === null || !Array.isArray(rows)) continue
        const active = new Set<string>()
        const seen = new Set<string>()
        for (const row of rows) {
            if (typeof row?.providerSlug !== "string" || !row.providerSlug.trim()) continue
            const slug = canonicalSlug(row.providerSlug)
            seen.add(slug)
            if (row.statusProviderId === AUTOMATION_STATUS.ACTIVE) active.add(slug)
        }
        result[propertyUuid] = new Set([...seen].filter((slug) => !active.has(slug)))
    }
    return result
}

/**
 * Tras crear, editar o borrar una propiedad o un alojamiento, lo guardado se
 * sabe incorrecto: la próxima pantalla arranca limpia y pide de nuevo.
 */
export function invalidatePropertiesCaches(): void {
    propertiesCache.invalidate()
    portfolioCache.invalidate()
}

/** Solo para tests. */
export function resetPropertiesCaches(): void {
    propertiesCache.reset()
    portfolioCache.reset()
}
