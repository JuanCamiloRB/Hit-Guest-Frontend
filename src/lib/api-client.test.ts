import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    clearSession: vi.fn(),
    endSupportSession: vi.fn(),
    token: "pm-session-token" as string | null,
    actor: null as { token: string } | null,
}))

vi.mock("@/lib/store/auth-store", () => ({
    useAuthStore: {
        getState: () => ({
            user: mocks.token ? { token: mocks.token } : null,
            actor: mocks.actor,
            clearSession: mocks.clearSession,
            endSupportSession: mocks.endSupportSession,
        }),
    },
}))

vi.mock("@/store/useLanguageStore", () => ({
    useLanguageStore: { getState: () => ({ language: "es" }) },
}))

import { request } from "./api-client"

describe("apiClient auth semantics", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.token = "pm-session-token"
        window.history.pushState({}, "", "/login")
    })

    it("401 invalida la sesión sin depender del texto del backend", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
            message: "cualquier mensaje localizado",
        }), { status: 401, headers: { "Content-Type": "application/json" } })))

        await expect(request("/api/guest/property-automations")).rejects.toMatchObject({ status: 401 })
        expect(mocks.clearSession).toHaveBeenCalledOnce()
    })

    it("401 con sesión manda al login con el destino del panel (vuelve tras el código)", async () => {
        let assigned = ""
        vi.stubGlobal("location", {
            pathname: "/dashboard/properties/abc",
            search: "?tab=automations",
            set href(value: string) { assigned = value },
            get href() { return assigned },
        })
        try {
            vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: "x" }), { status: 401, headers: { "Content-Type": "application/json" } })))
            await expect(request("/api/guest/property-automations")).rejects.toMatchObject({ status: 401 })
            expect(assigned).toBe("/login?returnTo=%2Fdashboard%2Fproperties%2Fabc%3Ftab%3Dautomations")
        } finally {
            // Aunque falle una aserción, `location` no se filtra a las pruebas siguientes.
            vi.unstubAllGlobals()
        }
    })

    it("403 de policy conserva la sesión del PM", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
            message: "You do not have permission to perform this action.",
        }), { status: 403, headers: { "Content-Type": "application/json" } })))

        await expect(request("/api/guest/property-automations")).rejects.toMatchObject({ status: 403 })
        expect(mocks.clearSession).not.toHaveBeenCalled()
    })
})

describe("apiClient — un 202 no es un éxito con datos", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.token = "pm-session-token"
    })

    it("con rejectNotReady, un 202 se rechaza como ApiError(202) con el mensaje del backend", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
            message: "Sincronización en progreso",
        }), { status: 202, headers: { "Content-Type": "application/json" } })))

        await expect(request("/api/guest/reservations", { rejectNotReady: true }))
            .rejects.toMatchObject({ status: 202, message: "Sincronización en progreso" })
        expect(mocks.clearSession).not.toHaveBeenCalled()
    })

    it("sin la opción, un 202 sigue resolviendo (los POST que encolan dependen de eso)", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
            data: { queued: true },
        }), { status: 202, headers: { "Content-Type": "application/json" } })))

        await expect(request("/api/guest/ical/feeds/x/sync")).resolves.toEqual({ queued: true })
    })
})

describe("apiClient — 401 en modo soporte (contrato §5b)", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.token = "t-soporte"
        mocks.actor = { token: "t-agente" }
        window.history.pushState({}, "", "/dashboard")
    })

    it.each([
        ["sesión cerrada", { message: "Unauthenticated." }],
        ["agente revocado", { message: "The support session has ended.", code: "SUPPORT_SESSION_ENDED" }],
    ])("%s: vuelve a la sesión del agente y NUNCA hace el logout global", async (_case, body) => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(body), {
            status: 401, headers: { "Content-Type": "application/json" },
        })))

        await expect(request("/api/guest/reservations")).rejects.toMatchObject({ status: 401 })
        expect(mocks.endSupportSession).toHaveBeenCalledOnce()
        expect(mocks.clearSession).not.toHaveBeenCalled()
    })

    it("fuera del modo soporte, un 401 sí cierra la sesión", async () => {
        mocks.actor = null
        mocks.token = "t-agente"
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: "Unauthenticated." }), {
            status: 401, headers: { "Content-Type": "application/json" },
        })))

        await expect(request("/api/guest/reservations")).rejects.toMatchObject({ status: 401 })
        expect(mocks.clearSession).toHaveBeenCalledOnce()
        expect(mocks.endSupportSession).not.toHaveBeenCalled()
    })
})

describe("apiClient — unwrapData", () => {
    const body = { data: [{ id: 1 }], meta: { attemptsUsed: 1, maxAttempts: 3 } }
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.token = "pm-session-token"
        vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => new Response(JSON.stringify(body), {
            status: 200, headers: { "Content-Type": "application/json" },
        })))
    })

    it("por omisión desenvuelve `data` como siempre", async () => {
        await expect(request("/api/guest/x")).resolves.toEqual([{ id: 1 }])
    })

    it("con `unwrapData: false` devuelve el cuerpo entero, con `meta`", async () => {
        await expect(request("/api/guest/x", { unwrapData: false })).resolves.toEqual(body)
    })

    it("con `unwrapData: false` un error sigue siendo ApiError", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: "No es de esta reserva." }), {
            status: 404, headers: { "Content-Type": "application/json" },
        })))
        await expect(request("/api/guest/x", { unwrapData: false })).rejects.toMatchObject({ status: 404 })
    })
})
