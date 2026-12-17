import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { serverFetchAllPages } from "./server-api"

/**
 * `GET /properties` (y potencialmente `/properties/{uuid}/listings`) pagina en
 * el servidor. Las rutas BFF leían solo la primera página: una cuenta con 51
 * propiedades veía 15 (2026-12-14).
 */
const json = (body: unknown, status = 200) =>
    Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }))

const page = (items: string[], last: number) => ({ data: items.map((uuid) => ({ uuid })), meta: { last_page: last } })

describe("serverFetchAllPages", () => {
    const fetchMock = vi.fn()
    beforeEach(() => {
        fetchMock.mockReset()
        vi.stubGlobal("fetch", fetchMock)
        vi.spyOn(console, "error").mockImplementation(() => {})
    })
    afterEach(() => vi.unstubAllGlobals())

    it("recorre las páginas hasta `meta.last_page` y las junta en orden", async () => {
        fetchMock
            .mockImplementationOnce(() => json(page(["a", "b"], 3)))
            .mockImplementationOnce(() => json(page(["c"], 3)))
            .mockImplementationOnce(() => json(page(["d"], 3)))
        const all = await serverFetchAllPages<{ uuid: string }>("/properties", { token: "t", requireUserToken: true })
        expect(all.map((p) => p.uuid)).toEqual(["a", "b", "c", "d"])
        expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
            expect.stringMatching(/\/properties\?page=1$/),
            expect.stringMatching(/\/properties\?page=2$/),
            expect.stringMatching(/\/properties\?page=3$/),
        ])
    })

    it("una ruta que ya trae query agrega la página con «&»", async () => {
        fetchMock.mockImplementationOnce(() => json(page(["a"], 1)))
        await serverFetchAllPages("/properties/p1/listings?x=1", { token: "t" })
        expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/properties\/p1\/listings\?x=1&page=1$/)
    })

    it("sin `meta` (o un arreglo suelto) es una sola página: ninguna petición extra", async () => {
        fetchMock.mockImplementationOnce(() => json({ data: [{ uuid: "a" }] }))
        expect(await serverFetchAllPages("/x", { token: "t" })).toEqual([{ uuid: "a" }])
        fetchMock.mockImplementationOnce(() => json([{ uuid: "b" }]))
        expect(await serverFetchAllPages("/x", { token: "t" })).toEqual([{ uuid: "b" }])
        expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it("si una página falla, lanza: nunca una lista parcial", async () => {
        fetchMock
            .mockImplementationOnce(() => json(page(["a"], 2)))
            .mockImplementationOnce(() => json({ message: "boom" }, 500))
        await expect(serverFetchAllPages("/properties", { token: "t" })).rejects.toThrow("boom")
    })

    it("sin token de usuario cuando se exige: no pide nada", async () => {
        await expect(serverFetchAllPages("/properties", { requireUserToken: true })).rejects.toThrow(/UNAUTHENTICATED/)
        expect(fetchMock).not.toHaveBeenCalled()
    })
})
