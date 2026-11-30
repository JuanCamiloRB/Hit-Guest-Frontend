import { describe, expect, it } from "vitest"
import { ApiError } from "@/types/api"
import {
    canSendPendingLinks,
    effectiveLinkDeliveryConfigured,
    isLinkDeliveryNotConfigured,
    readLinkDeliveryConfigured,
    readPendingCheckinLinks,
    readPendingLinksDispatch,
} from "./pending-checkin-links"
import { resolveEffectiveChannels } from "./checkin-link-delivery"
import type { PropertyAutomation } from "../types/automation"

describe("readLinkDeliveryConfigured (contrato 2026-11-28)", () => {
    it("solo un booleano cuenta; sin la clave o con otro valor no se sabe", () => {
        expect(readLinkDeliveryConfigured({ linkDeliveryConfigured: false })).toBe(false)
        expect(readLinkDeliveryConfigured({ link_delivery_configured: true })).toBe(true)
        expect(readLinkDeliveryConfigured({ linkDeliveryConfigured: "false" })).toBeNull()
        expect(readLinkDeliveryConfigured({ linkDeliveryConfigured: 0 })).toBeNull()
        expect(readLinkDeliveryConfigured({})).toBeNull()
        expect(readLinkDeliveryConfigured(null)).toBeNull()
    })

    it("una fila activa del envío lo resuelve sin releer la propiedad", () => {
        expect(effectiveLinkDeliveryConfigured(false, true)).toBe(true)
        expect(effectiveLinkDeliveryConfigured(false, false)).toBe(false)
        expect(effectiveLinkDeliveryConfigured(null, false)).toBeNull()
    })
})

describe("readPendingCheckinLinks", () => {
    it("lee el sobre del contrato", () => {
        expect(readPendingCheckinLinks({ data: { pending: 12, reachable: 9, unreachable: 3, linkDeliveryConfigured: true } }))
            .toEqual({ pending: 12, reachable: 9, unreachable: 3, linkDeliveryConfigured: true })
    })

    it("sin las tres cifras enteras no hay resumen (nunca un envío cobrado sobre un número que no vino)", () => {
        expect(readPendingCheckinLinks({ data: { pending: 12, reachable: "9", unreachable: 3 } })).toBeNull()
        expect(readPendingCheckinLinks({ data: { pending: 12, reachable: -1, unreachable: 3 } })).toBeNull()
        expect(readPendingCheckinLinks({ data: { pending: 1.5, reachable: 1, unreachable: 0 } })).toBeNull()
        expect(readPendingCheckinLinks({ data: [] })).toBeNull()
        expect(readPendingCheckinLinks(null)).toBeNull()
    })

    it("el botón exige reachable > 0 Y la confirmación explícita del resumen", () => {
        const base = { pending: 12, reachable: 9, unreachable: 3 }
        expect(canSendPendingLinks({ ...base, linkDeliveryConfigured: true })).toBe(true)
        expect(canSendPendingLinks({ ...base, linkDeliveryConfigured: false })).toBe(false)
        expect(canSendPendingLinks({ ...base, linkDeliveryConfigured: null })).toBe(false)
        expect(canSendPendingLinks({ ...base, reachable: 0, linkDeliveryConfigured: true })).toBe(false)
        expect(canSendPendingLinks(null)).toBe(false)
    })
})

describe("readPendingLinksDispatch y el 422 LINK_DELIVERY_NOT_CONFIGURED", () => {
    it("conserva el mensaje del backend y las cifras", () => {
        expect(readPendingLinksDispatch({ message: "Check-in link queued for 9 reservation(s).", data: { dispatched: 9, unreachable: 3 } }))
            .toEqual({ message: "Check-in link queued for 9 reservation(s).", dispatched: 9, unreachable: 3 })
        expect(readPendingLinksDispatch(null)).toEqual({ message: null, dispatched: null, unreachable: null })
    })

    it("se reconoce por `code` y status 422, no por el texto", () => {
        expect(isLinkDeliveryNotConfigured(new ApiError(422, { message: "x", code: "LINK_DELIVERY_NOT_CONFIGURED" }))).toBe(true)
        expect(isLinkDeliveryNotConfigured(new ApiError(422, { message: "LINK_DELIVERY_NOT_CONFIGURED" }))).toBe(false)
        expect(isLinkDeliveryNotConfigured(new ApiError(403, { message: "x", code: "LINK_DELIVERY_NOT_CONFIGURED" }))).toBe(false)
    })
})

describe("resolveEffectiveChannels con linkDeliveryConfigured", () => {
    const delivery = (isActive: boolean): PropertyAutomation => ({
        uuid: "d", propertyUuid: "p", providerId: 42, name: "Check-in Link Delivery", guestType: "all",
        executionOrder: 7, parameters: { channels: ["email", "whatsapp"] }, token: null,
        statusProviderId: isActive ? 8 : 10, deletedAt: null, isActive, provider: null,
        providerName: "whatsapp_checkin_link", automationType: "checkin_link_delivery",
    })

    it("importada sin envío activo: no sale por ningún canal, ni email", () => {
        expect(resolveEffectiveChannels({ automation: null, linkDeliveryConfigured: false })).toEqual([])
        expect(resolveEffectiveChannels({ automation: delivery(false), linkDeliveryConfigured: false })).toEqual([])
    })

    it("sin el dato, o con `true`, se mantiene el email por defecto", () => {
        expect(resolveEffectiveChannels({ automation: null })).toEqual(["email"])
        expect(resolveEffectiveChannels({ automation: null, linkDeliveryConfigured: null })).toEqual(["email"])
        expect(resolveEffectiveChannels({ automation: null, linkDeliveryConfigured: true })).toEqual(["email"])
    })

    it("con la fila activa mandan sus canales", () => {
        expect(resolveEffectiveChannels({ automation: delivery(true), linkDeliveryConfigured: false })).toEqual(["email", "whatsapp"])
    })
})
