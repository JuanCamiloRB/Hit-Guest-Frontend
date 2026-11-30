import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    getByUuid: vi.fn(),
    initialData: { current: null as Record<string, unknown> | null },
}))

vi.mock("next/navigation", () => ({ useParams: () => ({ id: "p-1" }) }))
vi.mock("@/features/properties/services/properties-service", () => ({
    propertiesService: { getByUuid: mocks.getByUuid },
}))
vi.mock("@/features/properties/services/listings-service", () => ({
    listingsService: { listByProperty: async () => [] },
}))
// Solo importa qué recibe el formulario.
vi.mock("@/features/properties/components/PropertyForm", () => ({
    PropertyForm: ({ initialData }: { initialData: Record<string, unknown> }) => {
        mocks.initialData.current = initialData
        return <div>formulario</div>
    },
}))

import EditPropertyPage from "./page"

describe("EditPropertyPage — linkDeliveryConfigured llega al formulario (contrato 2026-11-28)", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.initialData.current = null
        vi.spyOn(console, "log").mockImplementation(() => {})
    })

    it("`apiResponseToFormData` lo descarta: la página lo conserva", async () => {
        mocks.getByUuid.mockResolvedValue({ uuid: "p-1", name: "Hotel", statusRecordId: 7, linkDeliveryConfigured: false })
        render(<EditPropertyPage />)
        expect(await screen.findByText("formulario")).toBeInTheDocument()
        expect(mocks.initialData.current).toMatchObject({ uuid: "p-1", linkDeliveryConfigured: false })
    })

    it("sin la clave queda en `null` (no se sabe), nunca `false`", async () => {
        mocks.getByUuid.mockResolvedValue({ uuid: "p-1", name: "Hotel", statusRecordId: 6 })
        render(<EditPropertyPage />)
        await screen.findByText("formulario")
        expect(mocks.initialData.current?.linkDeliveryConfigured).toBeNull()
    })
})
