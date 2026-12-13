export type Role = "ADMIN" | "STAFF" | "GUEST"

import type { AutomationStatusItem } from "@/features/properties/types/automation"
import type { CheckinLinkDeliveryStatus } from "@/features/reservations/lib/checkin-link-delivery-status"
import type { DigitalContractSummary } from "@/features/reservations/lib/digital-contract"

export interface AutomationStatus {
    link: "success" | "pending" | "none"
    checkin: "success" | "pending" | "none"
    contract: "success" | "pending" | "none"
    code: "success" | "pending" | "none"
    tra: "success" | "pending" | "none"
    // SIRE has two independent automations: check-in (order 7) and check-out
    // (order 8). They can run under different rules, so each gets its own light.
    sireIn: "success" | "pending" | "none"
    sireOut: "success" | "pending" | "none"
}


export interface User {
    id: string
    name: string
    email: string
    phone?: string
    role: Role
    status: "ACTIVE" | "INACTIVE"
    avatarUrl?: string
}

export type PropertyType = 'HOTEL' | 'APARTAHOTEL' | 'BUILDING' | 'HOUSE' | 'RESORT' | 'HOSTEL'

export interface Property {
    id: string | number
    uuid: string
    createdAt: string
    updatedAt: string
    name: string
    description?: string
    type: string
    status: "ACTIVE" | "INACTIVE"
    /**
     * `false` = importada nueva sin «Check-in Link Delivery» activa: no sale
     * ningún link (contrato 2026-11-28). `null`/ausente = no se sabe o no aplica.
     */
    linkDeliveryConfigured?: boolean | null
    thumbnailUrl?: string
    address: {
        line1: string
        line2?: string
        postal_code?: string
        city: string
        state?: string
        country: string
    }
    geoLocation?: {
        latitude: number
        longitude: number
    }
    startPrice?: number
    currency?: string
    timeZone?: string
    rating?: {
        average: number
        count: number
    }
    roomTypes?: {
        id: string | number
        name: string
    }[]
}

export interface Unit {
    id: string | number
    uuid?: string
    propertyId: string | number
    name: string
    number: string
    type: "ENTIRE_PLACE" | "PRIVATE_ROOM" | "SHARED_ROOM"
    /** `null` = sin capacidad declarada (la tabla muestra «—», no un 2 inventado). */
    capacity: number | null
    amenities: string[]
    /** `null` = sin precio (la tabla muestra «—», no «$0»). */
    pricePerNight: number | null
    /** Código ISO (`extra.currency`), si el alojamiento lo tiene. */
    currency: string | null
    status: "ACTIVE" | "INACTIVE"
    inheritWifi: boolean
    wifiNetwork?: string
    wifiPassword?: string
}

/** Una habitación de la reserva (`unitListings`, nota backend 2026-12-07 §4). */
export interface UnitListing {
    uuid: string
    name: string
}

export interface Reservation {
    id: string
    guestName: string
    email?: string
    phone?: string
    propertyId: string
    propertyName: string
    unitId: string
    unitName: string
    /**
     * Las habitaciones de la reserva, la principal primero (`unitListings`, nota
     * backend 2026-12-07 §4). Más de una = reserva de varias habitaciones.
     * Vacío si el backend no la trae.
     */
    unitListings?: UnitListing[]
    userId?: string
    checkIn: Date
    checkOut: Date
    nights: number
    /**
     * HitGuest-internal reservation status (catalog_category_id 7), NOT a PMS status.
     * Only CONFIRMED (27) and IN_PROGRESS (28) enable the reservation's automations.
     * The remaining members are legacy operational values kept for older consumers.
     */
    status: "CONFIRMED" | "IN_PROGRESS" | "CANCELLED" | "CLOSED" | "DELETED" | "UNKNOWN" | "ABANDONED" | "INCOMPLETE" | "PENDING" | "CHECKED_IN" | "CHECKED_OUT" | "LINK_SENT" | "PENDING_CONTRACT" | "NO_STARTED"
    /**
     * Nombre del estado tal como lo manda el backend (en español). Es el
     * respaldo para un estado del catálogo que el front todavía no mapea: se
     * muestra su nombre real en vez de un «Desconocido» genérico.
     */
    statusLabel?: string | null
    /** Id crudo del catálogo `status_reservation`; `null` si el backend no lo mandó. */
    statusId?: number | null
    /**
     * Canal comercial con su nombre real (Airbnb, Expedia, Directo…); `null`
     * si el backend no lo informó. Nunca se colapsa en «Direct».
     */
    source: string | null
    /** Clave del canal para el logo (`airbnb`, `direct`…). */
    sourceSlug?: string | null
    totalPrice: number
    /**
     * Semáforo de automatizaciones. `undefined` = todavía no se consultó (se
     * carga por fila visible en Operaciones), no «sin automatizaciones».
     */
    automationStatus?: AutomationStatus
    /**
     * Solo de pantalla: la consulta del semáforo de esta fila falló. Distinto
     * de `automationStatus` ausente (todavía cargando) y de «sin automatización».
     */
    automationStatusFailed?: boolean
    /**
     * Solo de pantalla: el semáforo por el que se ORDENA. Igual a
     * `automationStatus`, salvo mientras se completa un orden por estado: ahí
     * es el que había al empezar, para que la tabla no salte con cada llegada.
     */
    automationStatusForSort?: AutomationStatus
    /**
     * Solo de pantalla: los ítems de `automation-status` de los que salen las
     * celdas (proveedor, estado, fechas, error, por huésped). Llegan con
     * `automationStatus`; `ForSort` sigue la misma foto que el orden.
     */
    automationItems?: readonly AutomationStatusItem[]
    automationItemsForSort?: readonly AutomationStatusItem[]
    /** El envío del link por canal (`extra` de la lista). */
    checkinLinkDelivery?: CheckinLinkDeliveryStatus
    /** Qué se firmó (`extra.digitalContract` de la lista); `null` si no hay. */
    digitalContract?: DigitalContractSummary | null
    /**
     * Solo de pantalla: proveedores con su automatización APAGADA en la
     * propiedad de esta reserva (del portafolio). Ausente = no se sabe.
     */
    propertyInactiveAutomations?: ReadonlySet<string>
    /** Check-in de la reserva completo (`isCheckinCompleted` del backend). */
    isCheckinCompleted?: boolean
    /** Huéspedes esperados en la reserva (`total_guests`). */
    totalGuests?: number
    /**
     * Huéspedes que ya completaron su check-in.
     *
     * `undefined` significa "el backend no lo reportó", que NO es lo mismo que
     * cero: la columna CHECK-IN vuelve a su etiqueta binaria en ese caso en vez
     * de afirmar que no ha llegado nadie.
     */
    completedGuests?: number
    /**
     * Origen técnico de la reserva (contrato 2026-08-24): quién la creó (PM vs
     * integración PMS) y última sincronización. Ver
     * `features/reservations/lib/reservation-origin.ts`.
     */
    origin?: {
        isImported: boolean
        originKnown: boolean
        importSourceLabel: string | null
        syncedAt: string | null
    }
}
