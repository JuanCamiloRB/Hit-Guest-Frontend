import { beforeEach, describe, expect, it, vi } from "vitest"

const apiPut = vi.hoisted(() => vi.fn())

vi.mock("@/lib/api-client", () => ({
    apiClient: { get: vi.fn(), post: vi.fn(), put: apiPut, patch: vi.fn(), delete: vi.fn() },
}))
vi.mock("@/features/properties/services/properties-service", () => ({
    propertiesService: { list: vi.fn(), getByUuid: vi.fn(), patch: vi.fn() },
}))
vi.mock("@/features/properties/services/listings-service", () => ({
    listingsService: { listByProperty: vi.fn(), getById: vi.fn() },
}))
vi.mock("@/features/properties/services/automation-service", () => ({
    automationService: { getReservationStatus: vi.fn(), listGlobal: vi.fn() },
    canonicalSlug: (value: string) => value,
}))

import { reservationsService } from "./reservations-service"

describe("reservationsService.update — los campos del link viven al lado de `data` (nota backend 2026-12-03)", () => {
    beforeEach(() => apiPut.mockReset())

    it("pide el cuerpo completo y devuelve la reserva más el resultado del link", async () => {
        apiPut.mockResolvedValue({ data: { uuid: "r-1", emailGuest: "nueva@example.com" }, checkinLinkSentTo: "nueva@example.com", checkinLinkSkipReason: null })
        const result = await reservationsService.update("r-1", { emailGuest: "nueva@example.com" })
        expect(apiPut).toHaveBeenCalledWith(expect.stringMatching(/\/reservations\/r-1$/), { emailGuest: "nueva@example.com" }, { unwrapData: false })
        expect(result.reservation).toEqual({ uuid: "r-1", emailGuest: "nueva@example.com" })
        expect(result.checkinLink).toMatchObject({ kind: "sent", to: "nueva@example.com" })
    })

    it("un PUT que no tocó el link: sin resultado", async () => {
        apiPut.mockResolvedValue({ data: { uuid: "r-1" }, checkinLinkSentTo: null, checkinLinkSkipReason: null })
        expect((await reservationsService.update("r-1", { totalPrice: 5 })).checkinLink).toBeNull()
    })

    it("una respuesta sin sobre `data` se devuelve tal cual como reserva", async () => {
        apiPut.mockResolvedValue({ uuid: "r-1" })
        expect(await reservationsService.update("r-1", {})).toEqual({ reservation: { uuid: "r-1" }, checkinLink: null })
    })
})
