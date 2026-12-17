import { beforeEach, describe, expect, it } from "vitest"
import type { User } from "@/features/auth/types"
import {
    KUNAS_IMPORT_MAX_MS,
    KUNAS_IMPORT_SETTLE_MS,
    accountKeyOf,
    importPhase,
    importedCount,
    recordImportCount,
    startImportProgress,
    useKunasImportStore,
} from "./kunas-import"

const T0 = 1_000_000

describe("kunas-import — en qué punto va la importación", () => {
    it("recién conectado, sin conteo: se está importando", () => {
        const p = startImportProgress(2, T0)
        expect(importPhase(p, T0)).toBe("importing")
        expect(importedCount(p)).toBe(0)
    })

    it("cuenta solo lo que llegó DESPUÉS de conectar (la línea base no cuenta)", () => {
        const p = recordImportCount(startImportProgress(2, T0), 5, T0 + 10_000)
        expect(importedCount(p)).toBe(3)
    })

    it("sin línea base (no se pudo contar antes), cuenta todas", () => {
        expect(importedCount(recordImportCount(startImportProgress(null, T0), 4, T0))).toBe(4)
    })

    it("las propiedades que ya existían no cuentan como llegadas: sigue esperando", () => {
        const p = recordImportCount(startImportProgress(3, T0), 3, T0 + 5_000)
        expect(importPhase(p, T0 + 5_000 + KUNAS_IMPORT_SETTLE_MS * 2)).toBe("importing")
    })

    it("llegaron y el número no cambia hace 30 s: «llegaron»", () => {
        const p = recordImportCount(startImportProgress(0, T0), 6, T0 + 60_000)
        expect(importPhase(p, T0 + 60_000 + KUNAS_IMPORT_SETTLE_MS - 1)).toBe("importing")
        expect(importPhase(p, T0 + 60_000 + KUNAS_IMPORT_SETTLE_MS)).toBe("arrived")
    })

    it("un conteo igual no reinicia la espera (mismo objeto)", () => {
        const p = recordImportCount(startImportProgress(0, T0), 6, T0 + 60_000)
        expect(recordImportCount(p, 6, T0 + 80_000)).toBe(p)
    })

    it("un conteo nuevo sí la reinicia", () => {
        const p = recordImportCount(startImportProgress(0, T0), 2, T0 + 30_000)
        const next = recordImportCount(p, 6, T0 + 70_000)
        expect(next.changedAt).toBe(T0 + 70_000)
        expect(importPhase(next, T0 + 70_000 + KUNAS_IMPORT_SETTLE_MS - 1)).toBe("importing")
    })

    it("5 minutos sin que llegue ninguna: «todavía no llegan»", () => {
        const p = recordImportCount(startImportProgress(0, T0), 0, T0 + 5_000)
        expect(importPhase(p, T0 + KUNAS_IMPORT_MAX_MS - 1)).toBe("importing")
        expect(importPhase(p, T0 + KUNAS_IMPORT_MAX_MS)).toBe("timeout")
    })

    it("5 minutos con alguna llegada pero todavía cambiando: se da por llegada (no se espera para siempre)", () => {
        const p = recordImportCount(startImportProgress(0, T0), 9, T0 + KUNAS_IMPORT_MAX_MS - 1_000)
        expect(importPhase(p, T0 + KUNAS_IMPORT_MAX_MS)).toBe("arrived")
    })
})

describe("kunas-import — de qué cuenta es", () => {
    const user = { id: "u1", clientId: "c1" } as User

    it("la cuenta del usuario, o la del cliente en una sesión de soporte", () => {
        expect(accountKeyOf(null)).toBeNull()
        expect(accountKeyOf(user)).toBe("c1")
        expect(accountKeyOf({ ...user, supportSession: { clientUuid: "cliente-x" } } as User)).toBe("cliente-x")
    })

    beforeEach(() => useKunasImportStore.setState({ byAccount: {} }))

    it("el progreso de una cuenta no se ve desde otra, y borrar una no toca la otra", () => {
        const store = useKunasImportStore.getState()
        store.start("c1", 0, T0)
        store.start("c2", 4, T0)
        store.record("c1", 3, T0 + 5_000)
        expect(useKunasImportStore.getState().byAccount.c1.count).toBe(3)
        expect(useKunasImportStore.getState().byAccount.c2.count).toBeNull()
        store.clear("c1")
        expect(useKunasImportStore.getState().byAccount.c1).toBeUndefined()
        expect(useKunasImportStore.getState().byAccount.c2.baseline).toBe(4)
    })

    it("anotar un conteo sin importación en curso no la crea", () => {
        useKunasImportStore.getState().record("nadie", 5, T0)
        expect(useKunasImportStore.getState().byAccount.nadie).toBeUndefined()
    })
})
