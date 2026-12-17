import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { User } from "@/features/auth/types"
import { useAuthStore } from "@/lib/store/auth-store"
import { KUNAS_IMPORT_MAX_MS, KUNAS_IMPORT_POLL_MS, KUNAS_IMPORT_SETTLE_MS, useKunasImportStore } from "../lib/kunas-import"
import { useKunasImportWatch } from "./useKunasImportWatch"

const T0 = Date.UTC(2026, 11, 16, 15, 0, 0)

/** Avanza el reloj simulado y deja correr las promesas de cada conteo. */
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

describe("useKunasImportWatch — cuenta lo que llega después de conectar", () => {
    beforeEach(() => {
        vi.useFakeTimers()
        vi.setSystemTime(T0)
        useAuthStore.setState({ user: { id: "u1", clientId: "c1" } as User })
        useKunasImportStore.setState({ byAccount: {} })
    })
    afterEach(() => vi.useRealTimers())

    it("sin importación en curso: no hay fase y no se cuenta nada", async () => {
        const readCount = vi.fn(async () => 3)
        const { result } = renderHook(() => useKunasImportWatch(readCount))
        await advance(KUNAS_IMPORT_POLL_MS * 3)
        expect(result.current.phase).toBeNull()
        expect(readCount).not.toHaveBeenCalled()
    })

    it("cuenta cada 5 s, avisa cada cambio y pasa a «llegaron» cuando el número se queda quieto; después deja de contar", async () => {
        useKunasImportStore.getState().start("c1", 1, T0)
        const counts = [1, 3, 7]
        const readCount = vi.fn(async () => counts.shift() ?? 7)
        const onChange = vi.fn()
        const { result } = renderHook(() => useKunasImportWatch(readCount, onChange))

        await advance(0) // el conteo inmediato al montar
        expect(result.current.phase).toBe("importing")
        expect(result.current.imported).toBe(0) // 1 = la que ya existía

        await advance(KUNAS_IMPORT_POLL_MS)
        expect(result.current.imported).toBe(2)
        await advance(KUNAS_IMPORT_POLL_MS)
        expect(result.current.imported).toBe(6)
        expect(onChange).toHaveBeenCalledTimes(3) // null→1, 1→3, 3→7

        await advance(KUNAS_IMPORT_SETTLE_MS)
        expect(result.current.phase).toBe("arrived")
        expect(result.current.imported).toBe(6)

        const calls = readCount.mock.calls.length
        await advance(KUNAS_IMPORT_POLL_MS * 4)
        expect(readCount).toHaveBeenCalledTimes(calls)
    })

    it("5 minutos sin ninguna: «todavía no llegan»; «Revisar de nuevo» vuelve a esperar con la misma línea base", async () => {
        useKunasImportStore.getState().start("c1", 2, T0)
        const readCount = vi.fn(async () => 2)
        const { result } = renderHook(() => useKunasImportWatch(readCount))
        await advance(KUNAS_IMPORT_MAX_MS)
        expect(result.current.phase).toBe("timeout")

        act(() => result.current.restart())
        expect(result.current.phase).toBe("importing")
        expect(useKunasImportStore.getState().byAccount.c1.baseline).toBe(2)
        readCount.mockImplementation(async () => 5)
        await advance(KUNAS_IMPORT_POLL_MS)
        expect(result.current.imported).toBe(3)
    })

    it("un conteo que falla no corta la espera: el siguiente lo reintenta", async () => {
        useKunasImportStore.getState().start("c1", 0, T0)
        const readCount = vi.fn()
            .mockRejectedValueOnce(new Error("red"))
            .mockRejectedValueOnce(new Error("red"))
            .mockResolvedValue(4)
        const { result } = renderHook(() => useKunasImportWatch(readCount))
        await advance(KUNAS_IMPORT_POLL_MS * 2)
        expect(result.current.phase).toBe("importing")
        expect(result.current.imported).toBe(4)
    })

    it("al volver a la pantalla minutos después, la fase sale de un conteo nuevo, no del viejo", async () => {
        useKunasImportStore.getState().start("c1", 0, T0)
        vi.setSystemTime(T0 + KUNAS_IMPORT_MAX_MS + 60_000)
        const readCount = vi.fn(async () => 6)
        const { result } = renderHook(() => useKunasImportWatch(readCount))
        await advance(0)
        expect(readCount).toHaveBeenCalledTimes(1)
        expect(result.current.phase).toBe("arrived")
        expect(result.current.imported).toBe(6)
    })

    it("otra cuenta (sesión de soporte sobre otro cliente) no ve el aviso", async () => {
        useKunasImportStore.getState().start("c1", 0, T0)
        useAuthStore.setState({ user: { id: "agente", clientId: "hit", supportSession: { clientUuid: "otro" } } as unknown as User })
        const readCount = vi.fn(async () => 9)
        const { result } = renderHook(() => useKunasImportWatch(readCount))
        await advance(KUNAS_IMPORT_POLL_MS)
        expect(result.current.phase).toBeNull()
        expect(readCount).not.toHaveBeenCalled()
    })

    it("«Entendido» cierra el aviso", async () => {
        useKunasImportStore.getState().start("c1", 0, T0)
        const { result } = renderHook(() => useKunasImportWatch(async () => 3))
        await advance(0)
        act(() => result.current.dismiss())
        expect(result.current.phase).toBeNull()
    })
})
