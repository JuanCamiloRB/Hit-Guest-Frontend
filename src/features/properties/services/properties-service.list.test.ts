import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock("@/lib/api-client", () => ({
    apiClient: { get: mocks.get, post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
    handleSessionExpired: vi.fn(),
}))

import { propertiesService } from "./properties-service"

/**
 * `GET /properties` pagina en el servidor. Antes `list()` leía solo la primera
 * página: con 51 propiedades, «Editar reserva» abría con «Propiedad» vacía para
 * una reserva de una propiedad de la página 2 o siguientes (2026-12-14).
 */
const page = (uuids: string[], current: number, last: number) => ({
    data: uuids.map((uuid) => ({ uuid, name: uuid })),
    meta: { current_page: current, last_page: last },
})

describe("propertiesService.list — recorre todas las páginas", () => {
    beforeEach(() => vi.resetAllMocks())

    it("pide cada página con el cuerpo entero (sin perder `meta`) y las junta en orden", async () => {
        mocks.get
            .mockResolvedValueOnce(page(["a", "b"], 1, 3))
            .mockResolvedValueOnce(page(["c", "d"], 2, 3))
            .mockResolvedValueOnce(page(["e"], 3, 3))
        const result = await propertiesService.list()
        expect(result.map((p) => p.uuid)).toEqual(["a", "b", "c", "d", "e"])
        expect(mocks.get).toHaveBeenCalledTimes(3)
        expect(mocks.get.mock.calls.map(([url]) => url)).toEqual([
            expect.stringMatching(/\/properties\?page=1$/),
            expect.stringMatching(/\/properties\?page=2$/),
            expect.stringMatching(/\/properties\?page=3$/),
        ])
        for (const [, options] of mocks.get.mock.calls) expect(options).toEqual({ unwrapData: false })
    })

    it("una sola página: una sola petición", async () => {
        mocks.get.mockResolvedValueOnce(page(["a"], 1, 1))
        expect((await propertiesService.list()).map((p) => p.uuid)).toEqual(["a"])
        expect(mocks.get).toHaveBeenCalledTimes(1)
    })

    it("sin `meta` (o un arreglo suelto): se toma lo que vino y no se piden más páginas", async () => {
        mocks.get.mockResolvedValueOnce({ data: [{ uuid: "a" }] })
        expect((await propertiesService.list()).map((p) => p.uuid)).toEqual(["a"])
        mocks.get.mockResolvedValueOnce([{ uuid: "b" }])
        expect((await propertiesService.list()).map((p) => p.uuid)).toEqual(["b"])
        expect(mocks.get).toHaveBeenCalledTimes(2)
    })

    it("si una página falla, falla todo: nunca una lista parcial", async () => {
        mocks.get
            .mockResolvedValueOnce(page(["a"], 1, 2))
            .mockRejectedValueOnce(new Error("HTTP 500"))
        await expect(propertiesService.list()).rejects.toThrow("HTTP 500")
    })

    it("un `meta.last_page` absurdo no la deja pidiendo para siempre", async () => {
        mocks.get.mockImplementation(async (url: string) => page([url], 1, 1_000_000))
        const result = await propertiesService.list()
        expect(mocks.get).toHaveBeenCalledTimes(50)
        expect(result).toHaveLength(50)
    })
})
