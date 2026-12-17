"use client"

import { Button } from "@/components/ui/button"
import { StatusPill } from "@/components/ui/status-pill"
import { useKunasIntegration } from "../hooks/useKunasIntegration"
import { KunasConnectForm } from "./KunasConnectForm"
import { KunasStatusCard } from "./KunasStatusCard"
import { KunasCard } from "./KunasCard"
import { LoadingState } from "@/components/ui/loading-state"
import { FeedbackBanner } from "@/components/ui/feedback-banner"
import { KunasImportNotice } from "@/components/shared/kunas-import-notice"
import { propertiesCache } from "@/features/properties/lib/properties-cache"
import { useKunasImportWatch } from "../hooks/useKunasImportWatch"

/** Cuántas propiedades tiene la cuenta ahora (de paso, Propiedades queda al día). */
const countProperties = () => propertiesCache.refresh().then((list) => list.length)

const CONNECT_SUMMARY = "Conecta tu cuenta de KunasPMS para sincronizar propiedades y reservas."

/**
 * Kunas PMS integration screen. Owns the integration state and renders the
 * matching view inside one `KunasCard`: loading, load error, connect form
 * (none), or the connected card (active/inactive).
 */
export function KunasIntegrationPanel() {
    const {
        integration,
        isLoading,
        loadError,
        justConnected,
        refetch,
        refetchSilently,
        connect,
        updateCredentials,
        setActive,
        disconnect,
    } = useKunasIntegration()
    // Después de conectar: cuántas propiedades van llegando. Con cada cambio se
    // relee la integración, para que la tarjeta no diga 0 mientras llegan.
    const importWatch = useKunasImportWatch(countProperties, refetchSilently)
    const importNotice = importWatch.phase && (
        <KunasImportNotice
            phase={importWatch.phase}
            imported={importWatch.imported}
            context="settings"
            onRetry={importWatch.restart}
        />
    )

    if (isLoading) {
        return (
            // Sin resumen: todavía no se sabe si hay conexión.
            <KunasCard>
                <LoadingState variant="inline" label="Cargando la conexión con KunasPMS…" />
            </KunasCard>
        )
    }

    // A 404 resolves to `integration: null` (handled below); loadError is only set
    // for real failures (e.g. 500) worth a retry.
    if (loadError) {
        return (
            <KunasCard>
                <FeedbackBanner
                    tone="danger"
                    mode="blocking"
                    action={<Button type="button" variant="outline" size="sm" onClick={refetch}>Reintentar</Button>}
                >
                    No se pudo cargar el estado de la integración.
                </FeedbackBanner>
            </KunasCard>
        )
    }

    if (!integration) {
        // Conectó, pero el GET todavía responde 404 (el backend crea la
        // integración en segundo plano). El progreso sobrevive a la navegación,
        // así que al volver a la pestaña también se ve «Conectando» y no el
        // formulario, que invitaría a conectar otra vez.
        const importing = importWatch.phase === "importing"
        return (
            <KunasCard
                status={justConnected || importing
                    ? <StatusPill tone="info">Conectando</StatusPill>
                    : <StatusPill tone="idle">Sin conectar</StatusPill>}
                summary={CONNECT_SUMMARY}
            >
                {importNotice}
                {/* El aviso de importación ya dice que se está cargando: este
                    queda para cuando no hay importación que seguir. */}
                {justConnected && !importNotice && (
                    <FeedbackBanner
                        tone="info"
                        mode="dynamic"
                        title="Recibimos la conexión con KunasPMS"
                        action={<Button type="button" variant="outline" size="sm" onClick={refetch}>Actualizar</Button>}
                    >
                        Puede tardar unos segundos en aparecer. No hace falta volver a conectar.
                    </FeedbackBanner>
                )}
                {!importing && <KunasConnectForm onConnect={connect} />}
            </KunasCard>
        )
    }

    return (
        <KunasStatusCard
            integration={integration}
            importing={importWatch.phase === "importing"}
            importNotice={importNotice}
            onSetActive={setActive}
            onUpdateCredentials={updateCredentials}
            onDisconnect={disconnect}
        />
    )
}
