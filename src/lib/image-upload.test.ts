import { afterEach, describe, expect, it, vi } from "vitest"
import {
    PROXY_REQUEST_BODY_LIMIT_BYTES,
    PROXY_REQUEST_BODY_LIMIT_LABEL,
    exceedsProxyLimit,
    prepareImageForUpload,
    splitIntoRequestBatches,
    totalBytes,
} from "./image-upload"

const MB = 1024 * 1024
const sized = (size: number) => ({ size })

describe("tope del proxy — se decide antes de enviar", () => {
    it("el tope deja margen bajo lo medido (4,0 MB pasa, 4,3 MB da 413): 3,5 MB", () => {
        expect(PROXY_REQUEST_BODY_LIMIT_BYTES).toBe(3.5 * MB)
        expect(PROXY_REQUEST_BODY_LIMIT_LABEL).toBe("3,5 MB")
    })

    it("suma lo que viaja y ignora los huecos", () => {
        expect(totalBytes([sized(MB) as File, null, undefined, sized(2 * MB) as File])).toBe(3 * MB)
        expect(exceedsProxyLimit([sized(2 * MB) as File, sized(1.5 * MB) as File])).toBe(false)
        expect(exceedsProxyLimit([sized(2 * MB) as File, sized(1.6 * MB) as File])).toBe(true)
    })

    it("reparte en lotes que caben, en orden, sin perder ningún archivo", () => {
        const files = [sized(1.5 * MB), sized(1.5 * MB), sized(1.5 * MB), sized(0.5 * MB), sized(5 * MB), sized(0.1 * MB)]
        const batches = splitIntoRequestBatches(files, 4 * MB)
        expect(batches.map((b) => b.length)).toEqual([2, 2, 1, 1])
        // Uno que no cabe solo va en su propio lote: el llamador lo rechaza, acá no se pierde.
        expect(batches[2]).toEqual([sized(5 * MB)])
        expect(batches.flat()).toHaveLength(files.length)
        expect(splitIntoRequestBatches([])).toEqual([])
    })
})

describe("prepareImageForUpload — nunca bloquea una foto", () => {
    it("una foto ya pequeña viaja intacta", async () => {
        const file = new File([new Uint8Array(1024)], "front.jpg", { type: "image/jpeg" })
        expect(await prepareImageForUpload(file)).toBe(file)
    })

    it("sin canvas (este entorno) devuelve el original en vez de fallar", async () => {
        const file = new File([new Uint8Array(2 * MB)], "front.heic", { type: "image/heic" })
        expect(await prepareImageForUpload(file)).toBe(file)
    })
})

describe("prepareImageForUpload — segundo intento con createImageBitmap (nota backend 2026-12-01)", () => {
    type FakeContext = { drawImage: ReturnType<typeof vi.fn> }
    let context: FakeContext

    function stubBrowser({ imgDecodes }: { imgDecodes: boolean }) {
        context = { drawImage: vi.fn() }
        const realCreate = document.createElement.bind(document)
        vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
            if (tag !== "canvas") return realCreate(tag)
            return {
                width: 0, height: 0,
                getContext: () => context,
                toBlob: (done: (blob: Blob) => void) => done(new Blob([new Uint8Array(300 * 1024)], { type: "image/jpeg" })),
            }
        }) as typeof document.createElement)
        vi.stubGlobal("URL", class extends URL {
            static createObjectURL = () => "blob:x"
            static revokeObjectURL = () => {}
        })
        vi.stubGlobal("Image", class {
            naturalWidth = 4000
            naturalHeight = 3000
            onload: (() => void) | null = null
            onerror: (() => void) | null = null
            set src(_value: string) { queueMicrotask(() => (imgDecodes ? this.onload?.() : this.onerror?.())) }
        })
    }

    afterEach(() => {
        vi.restoreAllMocks()
        vi.unstubAllGlobals()
    })

    const big = () => new File([new Uint8Array(5 * MB)], "front.jpg", { type: "image/jpeg" })

    it("si <img> no decodifica, usa createImageBitmap con la orientación EXIF y libera el bitmap", async () => {
        stubBrowser({ imgDecodes: false })
        const bitmap = { width: 3000, height: 4000, close: vi.fn() }
        const createBitmap = vi.fn().mockResolvedValue(bitmap)
        vi.stubGlobal("createImageBitmap", createBitmap)

        const result = await prepareImageForUpload(big())
        expect(createBitmap).toHaveBeenCalledWith(expect.any(File), { imageOrientation: "from-image" })
        expect(context.drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 1350, 1800)
        expect(result.type).toBe("image/jpeg")
        expect(result.size).toBe(300 * 1024)
        expect(bitmap.close).toHaveBeenCalledOnce()
    })

    it("si <img> decodifica, no se llama a createImageBitmap (se conserva lo probado)", async () => {
        stubBrowser({ imgDecodes: true })
        const createBitmap = vi.fn()
        vi.stubGlobal("createImageBitmap", createBitmap)
        const result = await prepareImageForUpload(big())
        expect(createBitmap).not.toHaveBeenCalled()
        expect(context.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1800, 1350)
        expect(result.size).toBe(300 * 1024)
    })

    it("si tampoco createImageBitmap puede (o no existe), viaja el original", async () => {
        stubBrowser({ imgDecodes: false })
        vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("decode")))
        const file = big()
        expect(await prepareImageForUpload(file)).toBe(file)

        vi.stubGlobal("createImageBitmap", undefined)
        expect(await prepareImageForUpload(file)).toBe(file)
    })
})
