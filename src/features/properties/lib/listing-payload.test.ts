import { describe, expect, it } from "vitest"
import { toAmenityIds, toListingPayload } from "./listing-payload"

describe("toListingPayload", () => {
    it("removes UI inheritance flags and omits inherited values", () => {
        const payload = toListingPayload("property-1", {
            name: " Suite 101 ",
            roomTypeId: 16,
            price: "250000",
            extra: {
                currency: "COP",
                inheritWifi: true,
                inheritSchedule: true,
                inheritPolicies: true,
                inheritAmenities: true,
                amenities: [],
                wifiDetails: { network: "draft" },
                checkIn: "15:00",
                checkOut: "11:00",
                cancellationPolicy: "STANDARD",
            },
        })

        expect(payload.name).toBe("Suite 101")
        expect(payload.extra).toEqual({ currency: "COP", startPrice: 250000 })
    })

    it("lee el precio como se escribe: «250.000» → 250000, «1.234,5» → 1234.5, ilegible → 0", () => {
        const at = (price: string | number | undefined) => toListingPayload("property-1", { name: "S", roomTypeId: 1, price, extra: { inheritWifi: true, inheritSchedule: true, inheritPolicies: true, inheritAmenities: true } }).extra.startPrice
        expect(at("250.000")).toBe(250000)
        expect(at("1.234,5")).toBe(1234.5)
        expect(at(250000)).toBe(250000)
        expect(at("1.23.4")).toBe(0)
        expect(at(undefined)).toBe(0)
    })

    it("persists explicit overrides and normalizes optional text", () => {
        const payload = toListingPayload("property-1", {
            name: "Suite",
            roomTypeId: "16",
            internalName: "  S-101  ",
            description: "   ",
            contactEmail: " host@example.com ",
            isActive: false,
            externalPmsIds: [{ sourcePmsId: 100, externalId: " external-1 " }],
            extra: {
                inheritWifi: false,
                inheritSchedule: false,
                inheritPolicies: false,
                inheritAmenities: false,
                amenities: [46, 50],
                wifiDetails: { network: "Private" },
                checkIn: "14:00",
                checkOut: "10:00",
                cancellationPolicy: "FLEXIBLE",
            },
        })

        expect(payload).toMatchObject({
            propertyUuid: "property-1",
            roomTypeId: 16,
            internalName: "S-101",
            description: undefined,
            contactEmail: "host@example.com",
            statusRecordId: 7,
            externalPmsIds: [{ sourcePmsId: 100, externalId: "external-1" }],
            extra: {
                wifiDetails: { network: "Private" },
                checkIn: "14:00",
                checkOut: "10:00",
                cancellationPolicy: "FLEXIBLE",
                amenities: [46, 50],
                startPrice: 0,
            },
        })
    })
})

describe("toListingPayload — cerradura de la habitación (nota backend 2026-12-07 §2)", () => {
    const INHERIT = { inheritWifi: true, inheritSchedule: true, inheritPolicies: true, inheritAmenities: true }
    const extraOf = (lock: Record<string, unknown>) =>
        toListingPayload("p", { name: "Suite 304", roomTypeId: 1, extra: { ...INHERIT, ...lock } }).extra

    it("sin la clave, o con el `null` que trae el GET, no viaja nada: guardar sin tocarla no la menciona", () => {
        expect(extraOf({})).toEqual({ startPrice: 0 })
        expect(extraOf({ lockName: "huérfano" })).toEqual({ startPrice: 0 })
        expect(extraOf({ lockId: null, lockName: null })).toEqual({ startPrice: 0 })
    })

    it("el id escrito viaja como entero y el nombre recortado", () => {
        expect(extraOf({ lockId: " 123456 ", lockName: "  Suite 304 " })).toMatchObject({ lockId: 123456, lockName: "Suite 304" })
        expect(extraOf({ lockId: 77 })).toMatchObject({ lockId: 77 })
        expect("lockName" in extraOf({ lockId: 77 })).toBe(false)
    })

    it("vaciar el nombre lo borra (vuelve al nombre del alojamiento)", () => {
        expect(extraOf({ lockId: "5", lockName: "  " })).toMatchObject({ lockId: 5, lockName: null })
    })

    it("vaciar el id borra la cerradura: viaja null en los dos campos", () => {
        expect(extraOf({ lockId: "", lockName: "Suite 304" })).toMatchObject({ lockId: null, lockName: null })
        expect(extraOf({ lockId: "   " })).toMatchObject({ lockId: null, lockName: null })
    })

    it("un id que no es entero viaja tal cual (el 422 del backend lo dice)", () => {
        expect(extraOf({ lockId: "12a" })).toMatchObject({ lockId: "12a" })
        // Más de 15 dígitos: `Number` lo redondearía a otro id.
        expect(extraOf({ lockId: "12345678901234567" })).toMatchObject({ lockId: "12345678901234567" })
    })
})

describe("toAmenityIds — el round-trip asimétrico del backend", () => {
    it("los objetos enriquecidos del GET vuelven como los ids que el PUT exige", () => {
        // El caso EXACTO del warning de producción (2026-09-06): re-enviar lo
        // que el GET devolvió mandaba [{id, name}] y el backend espera [46, …].
        expect(toAmenityIds([
            { id: 46, name: "WiFi" },
            { id: 47, name: "Aire acondicionado" },
            { id: 52, name: "Cocina completa" },
        ])).toEqual([46, 47, 52])
    })

    it("tolera ids sueltos, strings y mezcla, sin duplicar", () => {
        expect(toAmenityIds([46, "47", { id: 46 }])).toEqual([46, 47])
    })

    it("la basura no produce ids fantasma", () => {
        expect(toAmenityIds([null, {}, "WiFi", -1, 0])).toEqual([])
        expect(toAmenityIds(undefined)).toEqual([])
        expect(toAmenityIds("46")).toEqual([])
    })

    it("el payload completo emite ids aunque el draft traiga los objetos del GET", () => {
        const payload = toListingPayload("property-1", {
            name: "Suite",
            roomTypeId: 16,
            extra: {
                inheritAmenities: false,
                amenities: [{ id: 46, name: "WiFi" }, { id: 76, name: "Patio o balcón" }],
            },
        })
        expect(payload.extra.amenities).toEqual([46, 76])
    })
})
