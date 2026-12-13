import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/features/auth/store/auth-store", () => ({
    useAuthStore: { getState: () => ({ user: { token: "t" } }) },
}))

import { reservationsService } from "./reservations-service"

/** Reserva de dos habitaciones, con la forma de la nota backend 2026-12-07 §4. */
const MULTI = {
    uuid: "res-1",
    arrivalDate: "2026-12-10",
    departureDate: "2026-12-15",
    listing: { uuid: "a", name: "Suite Junior · 304" },
    unitListings: [{ uuid: "a", name: "Suite Junior · 304" }, { uuid: "b", name: "Suite Junior · 305" }],
    extra: {},
}

describe("reservationsService — `unitListings` (nota backend 2026-12-07 §4)", () => {
    const fetchMock = vi.fn()
    beforeEach(() => {
        vi.clearAllMocks()
        vi.stubGlobal("fetch", fetchMock)
        vi.spyOn(console, "error").mockImplementation(() => {})
        vi.spyOn(console, "info").mockImplementation(() => {})
    })
    afterEach(() => vi.unstubAllGlobals())

    it("la lista trae las habitaciones de cada reserva", async () => {
        fetchMock.mockImplementation(async () => new Response(JSON.stringify({ data: [MULTI], meta: { last_page: 1 } }), { status: 200 }))
        const [row] = await reservationsService.list()
        expect(row.unitListings).toEqual(MULTI.unitListings)
    })

    it("el detalle también; sin la clave queda []", async () => {
        fetchMock.mockImplementation(async () => new Response(JSON.stringify({ data: MULTI }), { status: 200 }))
        expect((await reservationsService.getById("res-1")).unitListings).toEqual(MULTI.unitListings)

        fetchMock.mockImplementation(async () => new Response(JSON.stringify({ data: { ...MULTI, unitListings: undefined } }), { status: 200 }))
        expect((await reservationsService.getById("res-1")).unitListings).toEqual([])
    })

    it("con `listing: null` (alojamiento borrado) el nombre sale de `unitListings`", async () => {
        const orphan = { ...MULTI, listing: null, unitListings: [{ uuid: "a", name: "Suite Junior · 304" }] }
        fetchMock.mockImplementation(async () => new Response(JSON.stringify({ data: [orphan], meta: { last_page: 1 } }), { status: 200 }))
        expect((await reservationsService.list())[0].unitName).toBe("Suite Junior · 304")
        fetchMock.mockImplementation(async () => new Response(JSON.stringify({ data: orphan }), { status: 200 }))
        expect((await reservationsService.getById("res-1")).unitName).toBe("Suite Junior · 304")
    })
})
