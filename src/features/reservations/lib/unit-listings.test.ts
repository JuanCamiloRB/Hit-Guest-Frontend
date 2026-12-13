import { describe, expect, it } from "vitest"

import { extraRoomsLabel, readUnitListings, roomsCountLabel } from "./unit-listings"

const NOTE_EXAMPLE = {
    unitListings: [
        { uuid: "a", name: "Suite Junior · 304" },
        { uuid: "b", name: "Suite Junior · 305" },
    ],
}

describe("readUnitListings (nota backend 2026-12-07 §4)", () => {
    it("lee la lista en su orden: la principal primero", () => {
        expect(readUnitListings(NOTE_EXAMPLE)).toEqual(NOTE_EXAMPLE.unitListings)
    })

    it("sin la lista (backend anterior) da []; no la deduce de `extra.unitListingIds`", () => {
        expect(readUnitListings({})).toEqual([])
        expect(readUnitListings({ extra: { unitListingIds: [1, 2] } })).toEqual([])
        expect(readUnitListings(null)).toEqual([])
    })

    it("descarta entradas sin uuid o repetidas; sin nombre dice «Alojamiento»", () => {
        expect(readUnitListings({ unit_listings: [{ uuid: "a", name: " " }, { name: "sin uuid" }, { uuid: "a", name: "otra vez" }, null] }))
            .toEqual([{ uuid: "a", name: "Alojamiento" }])
    })
})

describe("extraRoomsLabel / roomsCountLabel", () => {
    it("con una sola habitación no dice nada", () => {
        expect(extraRoomsLabel([{ uuid: "a", name: "A" }])).toBeNull()
        expect(extraRoomsLabel([])).toBeNull()
        expect(extraRoomsLabel(undefined)).toBeNull()
        expect(roomsCountLabel([{ uuid: "a", name: "A" }])).toBeNull()
    })

    it("con varias: cuántas más en la lista y cuántas en el detalle", () => {
        expect(extraRoomsLabel(NOTE_EXAMPLE.unitListings)).toBe("+1 habitación")
        expect(extraRoomsLabel([...NOTE_EXAMPLE.unitListings, { uuid: "c", name: "306" }])).toBe("+2 habitaciones")
        expect(roomsCountLabel(NOTE_EXAMPLE.unitListings)).toBe("2 habitaciones")
    })
})
