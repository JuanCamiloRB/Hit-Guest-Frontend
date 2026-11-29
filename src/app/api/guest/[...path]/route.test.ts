// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

vi.mock("server-only", () => ({}))

import { GET } from "./route"

afterEach(() => vi.unstubAllGlobals())

/**
 * El backend arma las URLs absolutas (p. ej. la evidencia de verificación,
 * contrato 2026-11-26) con el host por el que se lo llamó. El proxy NO reenvía
 * `Host` ni `X-Forwarded-*`: así el backend ve su propio host y esas URLs salen
 * con el origen de la API, el único al que `AuthenticatedImage` manda el
 * Bearer (`requireApiOrigin`). Si alguien los agrega, las fotos dejarían de
 * cargar en silencio.
 */
describe("proxy /api/guest — encabezados hacia el backend", () => {
    it("no reenvía Host ni X-Forwarded-*; sí la sesión y el idioma", async () => {
        const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200, headers: { "content-type": "application/json" } }))
        vi.stubGlobal("fetch", fetchMock)

        const request = new NextRequest("https://app.hitguest.com/api/guest/reservations/r1/guests/g1/verification/attempts", {
            headers: {
                authorization: "Bearer pm-token",
                "x-locale": "es",
                host: "app.hitguest.com",
                "x-forwarded-host": "app.hitguest.com",
                "x-forwarded-proto": "https",
                "x-forwarded-for": "203.0.113.7",
            },
        })
        await GET(request, { params: Promise.resolve({ path: ["reservations", "r1", "guests", "g1", "verification", "attempts"] }) })

        const [target, init] = fetchMock.mock.calls[0]
        expect(String(target)).toMatch(/\/reservations\/r1\/guests\/g1\/verification\/attempts$/)
        const sent = init.headers as Headers
        expect(sent.get("authorization")).toBe("Bearer pm-token")
        expect(sent.get("x-locale")).toBe("es")
        for (const name of ["host", "x-forwarded-host", "x-forwarded-proto", "x-forwarded-for"]) {
            expect(sent.has(name)).toBe(false)
        }
    })
})
