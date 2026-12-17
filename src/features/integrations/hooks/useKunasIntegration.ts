"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { integrationsService } from "../services/integrations-service"
import { propertiesCache } from "@/features/properties/lib/properties-cache"
import { useAuthStore } from "@/lib/store/auth-store"
import { accountKeyOf, useKunasImportStore } from "../lib/kunas-import"
import type {
    Integration,
    KunasConfigurationPayload,
    KunasConnectPayload,
} from "../types"

interface UseKunasIntegration {
    /** Current integration, or null when the PM has none connected. */
    integration: Integration | null
    /** True during the initial fetch. */
    isLoading: boolean
    /** Non-404 fetch error (e.g. server error). 404 resolves to `integration: null`. */
    loadError: unknown | null
    /** True right after a successful connect — used to show the "syncing" hint. */
    justConnected: boolean
    refetch: () => void
    /** Relee la integración sin volver al estado de carga (la tarjeta sigue a la vista). */
    refetchSilently: () => void

    // Mutations. Each updates local state on success and RE-THROWS on failure so
    // the calling form can surface inline field errors (see extractFieldErrors).
    connect: (payload: KunasConnectPayload) => Promise<void>
    updateCredentials: (payload: KunasConfigurationPayload) => Promise<void>
    setActive: (active: boolean) => Promise<void>
    disconnect: () => Promise<void>
}

/**
 * Owns the Kunas integration resource and the operations on it. Keeps the local
 * `integration` in sync with each mutation's response so the UI never needs a
 * refetch after connect / toggle / update.
 */
export function useKunasIntegration(): UseKunasIntegration {
    const [integration, setIntegration] = useState<Integration | null>(null)
    const [isLoading, setIsLoading] = useState(true)
    const [loadError, setLoadError] = useState<unknown | null>(null)
    const [justConnected, setJustConnected] = useState(false)
    // Sube con cada cambio que hace el PM (conectar, credenciales, pausa,
    // desconectar). Una relectura silenciosa que salió antes de ese cambio
    // trae datos viejos y se descarta: si no, un GET en vuelo devolvía a la
    // pantalla una integración recién desconectada.
    const localWrite = useRef(0)

    // Cadena `.then()`: `react-hooks/set-state-in-effect` solo acepta setState
    // en callbacks. La primera carga arranca con `isLoading: true` desde el
    // estado inicial; los reintentos (`load`) lo marcan antes de pedir.
    const fetchIntegration = useCallback(() =>
        integrationsService
            .getKunas()
            .then((data) => {
                setIntegration(data)
                setLoadError(null)
            })
            .catch((err) => {
                setIntegration(null)
                setLoadError(err)
            })
            .finally(() => setIsLoading(false)), [])

    useEffect(() => {
        void fetchIntegration()
    }, [fetchIntegration])

    // Relee sin pasar por la carga y sin BORRAR lo que se ve: justo después de
    // conectar, el GET puede responder 404 un rato (el backend crea la
    // integración en segundo plano) y eso no significa que se desconectó.
    const refetchSilently = useCallback(() => {
        const startedAt = localWrite.current
        integrationsService.getKunas().then(
            (data) => { if (data && localWrite.current === startedAt) setIntegration(data) },
            () => {},
        )
    }, [])

    const load = useCallback(() => {
        setIsLoading(true)
        setLoadError(null)
        void fetchIntegration()
    }, [fetchIntegration])

    const connect = useCallback(async (payload: KunasConnectPayload) => {
        // Las propiedades que la cuenta ya tenía, ANTES de conectar: lo que llegue
        // después es lo importado. Si no se pueden contar, el aviso cuenta todas.
        const baseline = await propertiesCache.refresh().then((list) => list.length, () => null)
        const result = await integrationsService.connect(payload)
        localWrite.current += 1
        const accountKey = accountKeyOf(useAuthStore.getState().user)
        if (accountKey) useKunasImportStore.getState().start(accountKey, baseline, Date.now())
        setJustConnected(true)
        // El 202 no trajo la integración: se pide. Si todavía no existe, el
        // panel dice que la conexión se está procesando.
        if (result) setIntegration(result)
        else load()
    }, [load])

    const updateCredentials = useCallback(
        async (payload: KunasConfigurationPayload) => {
            const result = await integrationsService.updateConfiguration(payload)
            localWrite.current += 1
            // Una respuesta sin la integración: se conserva lo que se veía y se relee.
            if (!result) return load()
            // Guardar credenciales SIEMPRE levanta la pausa (nota 2026-11-11 §5):
            // si la respuesta no trae el campo, la pausa ya no aplica.
            setIntegration({ ...result, credentialsStatus: result.credentialsStatus ?? null })
        },
        [load],
    )

    const setActive = useCallback(
        async (active: boolean) => {
            if (!integration) return
            const result = active
                ? await integrationsService.activate(integration.token)
                : await integrationsService.deactivate(integration.token)
            localWrite.current += 1
            if (!result) return load()
            // Pausar o activar no levanta un rechazo de credenciales: si la
            // respuesta no trae el campo, se conserva el que ya se veía.
            setIntegration(result.credentialsStatus !== undefined
                ? result
                : { ...result, credentialsStatus: integration.credentialsStatus })
        },
        [integration, load],
    )

    const disconnect = useCallback(async () => {
        if (!integration) return
        await integrationsService.disconnect(integration.token)
        localWrite.current += 1
        setIntegration(null)
        setJustConnected(false)
        // Sin integración no hay importación que esperar.
        const accountKey = accountKeyOf(useAuthStore.getState().user)
        if (accountKey) useKunasImportStore.getState().clear(accountKey)
    }, [integration])

    return {
        integration,
        isLoading,
        loadError,
        justConnected,
        refetch: load,
        refetchSilently,
        connect,
        updateCredentials,
        setActive,
        disconnect,
    }
}
