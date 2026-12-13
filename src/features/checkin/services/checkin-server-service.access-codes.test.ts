import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * El portal se pinta en el servidor: esta es la lectura que el huésped ve.
 * `APP_API_TOKEN` se lee al cargar el módulo, por eso el import es dinámico.
 */
async function loadService() {
    vi.stubEnv("APP_API_TOKEN", "app-token-de-prueba")
    vi.resetModules()
    return (await import("./checkin-server-service")).checkinServerService
}

const body = (extra: Record<string, unknown>) => new Response(JSON.stringify({
    data: { reservation: { uuid: "res-1" }, progress: { isFullyCompleted: true }, registeredGuests: [], ...extra },
}), { status: 200, headers: { "Content-Type": "application/json" } })

const CODES = [{ name: "Entrada edificio", type: "building_entrance", code: "482915", validFrom: "2026-12-10 00:00:00", validUntil: "2026-12-15 23:59:59" }]

describe("checkinServerService — `accessCodes` en el portal SSR (nota backend 2026-12-07 §5)", () => {
    afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

    it("getPortal y getPortalByExternal leen `accessCodes`", async () => {
        const service = await loadService()
        vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => body({ accessCodes: CODES })))
        expect((await service.getPortal("res-1")).accessCodes).toEqual(CODES)
        expect((await service.getPortalByExternal("kunas", "listing-1", "ext-1")).accessCodes).toEqual(CODES)
    })

    it("`smartlockCodes` ya no se lee; sin la lista queda []", async () => {
        const service = await loadService()
        vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => body({ smartlockCodes: CODES })))
        expect((await service.getPortal("res-1")).accessCodes).toEqual([])
    })
})
