import { create } from "zustand"
import type { User } from "@/features/auth/types"

/**
 * El progreso de la importación de KunasPMS después de conectar.
 *
 * `POST /kunas-pms/connect` responde 202 y el backend importa las propiedades
 * en segundo plano (observado: alrededor de un minuto). Ningún endpoint dice
 * «importación terminada», así que el front CUENTA lo que va llegando:
 * - `importing`: todavía no llegó ninguna, o siguen llegando.
 * - `arrived`: llegó al menos una y el número no cambia hace `SETTLE_MS`.
 *   Se dice «llegaron N», nunca «terminó».
 * - `timeout`: pasaron `MAX_MS` sin que llegara ninguna.
 *
 * El estado vive en memoria y por CUENTA (`accountKeyOf`): sobrevive a navegar
 * entre Configuración y Propiedades, pero no a recargar, y una sesión de
 * soporte sobre otra cuenta no hereda el aviso.
 */

export const KUNAS_IMPORT_POLL_MS = 5_000
export const KUNAS_IMPORT_SETTLE_MS = 30_000
export const KUNAS_IMPORT_MAX_MS = 5 * 60_000

export type KunasImportPhase = "importing" | "arrived" | "timeout"

export interface KunasImportProgress {
    startedAt: number
    /** Propiedades que la cuenta ya tenía al conectar; `null` = no se pudo contar. */
    baseline: number | null
    /** Último conteo leído; `null` = todavía ninguno. */
    count: number | null
    /** Cuándo cambió el conteo por última vez (al empezar, `startedAt`). */
    changedAt: number
}

export function startImportProgress(baseline: number | null, now: number): KunasImportProgress {
    return { startedAt: now, baseline, count: null, changedAt: now }
}

/** Anota un conteo. Si no cambió, devuelve el mismo objeto (no reinicia la espera). */
export function recordImportCount(progress: KunasImportProgress, count: number, now: number): KunasImportProgress {
    return count === progress.count ? progress : { ...progress, count, changedAt: now }
}

/** Cuántas llegaron desde que se conectó. Sin línea base, cuenta todas. */
export function importedCount(progress: KunasImportProgress): number {
    if (progress.count === null) return 0
    return Math.max(0, progress.count - (progress.baseline ?? 0))
}

export function importPhase(progress: KunasImportProgress, now: number): KunasImportPhase {
    const imported = importedCount(progress)
    if (imported > 0 && now - progress.changedAt >= KUNAS_IMPORT_SETTLE_MS) return "arrived"
    if (now - progress.startedAt >= KUNAS_IMPORT_MAX_MS) return imported > 0 ? "arrived" : "timeout"
    return "importing"
}

/** La cuenta en la que se trabaja: la del cliente en una sesión de soporte. */
export function accountKeyOf(user: User | null | undefined): string | null {
    if (!user) return null
    return user.supportSession?.clientUuid ?? user.clientId ?? user.id ?? null
}

interface KunasImportStore {
    byAccount: Record<string, KunasImportProgress>
    start: (accountKey: string, baseline: number | null, now: number) => void
    record: (accountKey: string, count: number, now: number) => void
    clear: (accountKey: string) => void
}

export const useKunasImportStore = create<KunasImportStore>((set) => ({
    byAccount: {},
    start: (accountKey, baseline, now) =>
        set((state) => ({ byAccount: { ...state.byAccount, [accountKey]: startImportProgress(baseline, now) } })),
    record: (accountKey, count, now) =>
        set((state) => {
            const current = state.byAccount[accountKey]
            if (!current) return state
            const next = recordImportCount(current, count, now)
            return next === current ? state : { byAccount: { ...state.byAccount, [accountKey]: next } }
        }),
    clear: (accountKey) =>
        set((state) => {
            if (!(accountKey in state.byAccount)) return state
            const rest = { ...state.byAccount }
            delete rest[accountKey]
            return { byAccount: rest }
        }),
}))
