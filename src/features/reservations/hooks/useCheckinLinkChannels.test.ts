import { renderHook, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ list: vi.fn(), getByUuid: vi.fn() }))

vi.mock("@/features/properties/services/automation-service", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/features/properties/services/automation-service")>()
    return {
        ...actual,
        automationService: { list: mocks.list, listListingOverrides: async () => [], findProviderBySlug: async () => null },
    }
})
vi.mock("@/features/properties/services/properties-service", () => ({
    propertiesService: { getByUuid: mocks.getByUuid },
}))

import { useCheckinLinkChannels } from "./useCheckinLinkChannels"

describe("useCheckinLinkChannels — linkDeliveryConfigured (contrato 2026-11-28)", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.list.mockResolvedValue([])
    })

    it("importada sin envío activo: ningún canal y `deliveryNotConfigured`", async () => {
        mocks.getByUuid.mockResolvedValue({ uuid: "p1", linkDeliveryConfigured: false })
        const { result } = renderHook(() => useCheckinLinkChannels("p1", "l1"))
        await waitFor(() => expect(result.current.resolved).toBe(true))
        expect(result.current.channels).toEqual([])
        expect(result.current.deliveryNotConfigured).toBe(true)
    })

    it("si la propiedad no se puede leer, no se afirma «no sale nada»: email como siempre", async () => {
        mocks.getByUuid.mockRejectedValue(new Error("network"))
        const { result } = renderHook(() => useCheckinLinkChannels("p1", "l1"))
        await waitFor(() => expect(result.current.resolved).toBe(true))
        expect(result.current.channels).toEqual(["email"])
        expect(result.current.deliveryNotConfigured).toBe(false)
    })
})
