// @vitest-environment node
import { describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
    serverFetch: vi.fn(),
    serverFetchAllPages: vi.fn(),
}))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/server-api", () => ({
    serverFetch: mocks.serverFetch,
    serverFetchAllPages: mocks.serverFetchAllPages,
}))

import { GET } from "./route"

/**
 * Las insignias de la tarjeta de propiedad salen de estas filas. El BFF
 * sanitiza los `parameters` (guardan tokens de TRA/SIRE/TTLock), pero el envío
 * del link necesita `channels`: sin ellos la tarjeta no sabe si el link sale
 * por WhatsApp o por el chat de la OTA (bug 2026-12-19, «Casa de Pinos Hostal»).
 */
describe("BFF properties-with-listings — filas de automatización", () => {
    it("deja pasar solo los canales conocidos del envío del link y nada de credenciales", async () => {
        mocks.serverFetchAllPages.mockImplementation(async (path: string) =>
            path === "/properties" ? [{ uuid: "p1" }] : [])
        mocks.serverFetch.mockResolvedValue({
            data: [
                {
                    providerSlug: "whatsapp_checkin_link",
                    statusProviderId: 8,
                    parameters: { channels: ["email", "ota_inbox", "sms", 3], token: "SECRETO" },
                },
                { providerSlug: "tra_colombia", statusProviderId: 8, parameters: { token: "SECRETO", rnt: "1" } },
            ],
        })

        const response = await GET(new NextRequest("https://app.hitguest.com/api/bff/properties-with-listings", {
            headers: { authorization: "Bearer pm-token" },
        }))
        const body = await response.json()

        expect(body.automationsByProperty.p1).toEqual([
            { _propertyUuid: "p1", providerSlug: "whatsapp_checkin_link", statusProviderId: 8, parameters: { channels: ["email", "ota_inbox"] } },
            { _propertyUuid: "p1", providerSlug: "tra_colombia", statusProviderId: 8 },
        ])
        expect(JSON.stringify(body)).not.toContain("SECRETO")
    })
})
