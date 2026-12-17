"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useAuthStore } from "@/lib/store/auth-store"
import {
    KUNAS_IMPORT_POLL_MS,
    accountKeyOf,
    importPhase,
    importedCount,
    useKunasImportStore,
    type KunasImportPhase,
} from "../lib/kunas-import"

interface KunasImportWatch {
    /** `null` = no hay una importación en curso para esta cuenta en esta sesión. */
    phase: KunasImportPhase | null
    /** Propiedades que llegaron desde que se conectó. */
    imported: number
    /** «Revisar de nuevo»: vuelve a esperar con la misma línea base. */
    restart: () => void
    /** Cierra el aviso. */
    dismiss: () => void
}

/**
 * Sigue la importación de KunasPMS de la cuenta actual (`lib/kunas-import.ts`).
 * Mientras está en `importing`, cuenta cada `KUNAS_IMPORT_POLL_MS` con
 * `readCount`. Al montar con un progreso guardado cuenta una vez enseguida:
 * si se volvió a la pantalla minutos después, la fase sale de datos nuevos.
 *
 * Un conteo fallido no corta la espera: el siguiente lo reintenta.
 * `onCountChange` avisa cuando el número cambió (para releer la pantalla).
 */
export function useKunasImportWatch(
    readCount: () => Promise<number>,
    onCountChange?: () => void,
): KunasImportWatch {
    const accountKey = useAuthStore((state) => accountKeyOf(state.user))
    const progress = useKunasImportStore((state) => (accountKey ? state.byAccount[accountKey] ?? null : null))
    const [now, setNow] = useState(() => Date.now())

    const readRef = useRef(readCount)
    const changeRef = useRef(onCountChange)
    useEffect(() => {
        readRef.current = readCount
        changeRef.current = onCountChange
    })

    const hasProgress = progress !== null
    const phase = progress ? importPhase(progress, now) : null
    const importing = phase === "importing"

    const tick = useCallback(async (key: string, isCancelled: () => boolean) => {
        try {
            const count = await readRef.current()
            if (isCancelled()) return
            const before = useKunasImportStore.getState().byAccount[key]?.count ?? null
            useKunasImportStore.getState().record(key, count, Date.now())
            if (count !== before) changeRef.current?.()
        } catch {
            // Sin conteo esta vez: el siguiente intento lo repite.
        }
        if (!isCancelled()) setNow(Date.now())
    }, [])

    // Al montar (o al cambiar de cuenta) con un progreso guardado: un conteo ya.
    useEffect(() => {
        if (!accountKey || !hasProgress) return
        let cancelled = false
        // Diferido: el conteo (y su setState) corre fuera del cuerpo del efecto.
        void Promise.resolve().then(() => tick(accountKey, () => cancelled))
        return () => { cancelled = true }
    }, [accountKey, hasProgress, tick])

    // Mientras se importa: un conteo cada `KUNAS_IMPORT_POLL_MS`.
    useEffect(() => {
        if (!accountKey || !importing) return
        let cancelled = false
        const id = setInterval(() => void tick(accountKey, () => cancelled), KUNAS_IMPORT_POLL_MS)
        return () => {
            cancelled = true
            clearInterval(id)
        }
    }, [accountKey, importing, tick])

    const restart = useCallback(() => {
        if (!accountKey) return
        const current = useKunasImportStore.getState().byAccount[accountKey]
        const at = Date.now()
        useKunasImportStore.getState().start(accountKey, current?.baseline ?? null, at)
        setNow(at)
    }, [accountKey])

    const dismiss = useCallback(() => {
        if (accountKey) useKunasImportStore.getState().clear(accountKey)
    }, [accountKey])

    return { phase, imported: progress ? importedCount(progress) : 0, restart, dismiss }
}
