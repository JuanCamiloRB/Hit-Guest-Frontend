import { beforeEach, describe, expect, it, vi } from "vitest"

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }))
vi.mock("@/lib/api-client", () => ({ apiClient: api, handleSessionExpired: vi.fn() }))

import { automationService } from "./automation-service"

/**
 * El formulario escribe `lock_id` como texto; el backend lo valida como entero
 * (nota backend 2026-12-07 §3). Cada escritura con `parameters` lo convierte
 * en el borde del servicio.
 */
const LOCKS = { locks: [{ lock_id: "123456", name: "Entrada edificio", type: "building_entrance" }] }
const SENT = [{ lock_id: 123456, name: "Entrada edificio", type: "building_entrance" }]
const sentLocks = (mock: ReturnType<typeof vi.fn>) => (mock.mock.calls[0][1] as { parameters: { locks: unknown } }).parameters.locks

describe("automationService — lock_id viaja como entero", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        api.post.mockResolvedValue({ data: { uuid: "x", listingUuid: "l" } })
        api.patch.mockResolvedValue({ data: { uuid: "x" } })
        vi.spyOn(console, "error").mockImplementation(() => {})
    })

    it("configure de la propiedad", async () => {
        await automationService.configure("pa-1", { statusProviderId: 8, providerId: 1001, parameters: LOCKS })
        expect(sentLocks(api.patch)).toEqual(SENT)
    })

    it("update de la automatización", async () => {
        await automationService.update("pa-1", { parameters: LOCKS })
        expect(sentLocks(api.patch)).toEqual(SENT)
    })

    it("create de la automatización", async () => {
        await automationService.create({ propertyUuid: "p", name: "TTLock", guestType: "all", parameters: LOCKS, statusProviderId: 10 })
        expect(sentLocks(api.post)).toEqual(SENT)
    })

    it("crear y editar el override de la unidad", async () => {
        await automationService.createListingOverride({ listingUuid: "l", propertyAutomationUuid: "pa-1", statusRecordId: 6, parameters: LOCKS })
        expect(sentLocks(api.post)).toEqual(SENT)
        await automationService.updateListingOverride("ov-1", { parameters: LOCKS })
        expect(sentLocks(api.patch)).toEqual(SENT)
    })
})
