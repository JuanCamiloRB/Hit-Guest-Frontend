"use client"

import { useState, type ReactNode } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Pause, Play, Pencil, Unplug, Mail, Building2, KeyRound } from "lucide-react"
import { Icon } from "@/components/ui/icon"
import { notifyError } from "@/lib/notify-error"
import { isActive as computeIsActive, type Integration, type KunasConfigurationPayload } from "../types"
import { KunasCredentialsDialog } from "./KunasCredentialsDialog"
import { KunasDisconnectDialog } from "./KunasDisconnectDialog"
import { StatusPill } from "@/components/ui/status-pill"
import { FeedbackBanner } from "@/components/ui/feedback-banner"
import { CredentialsRejectedNotice } from "@/components/shared/credentials-rejected-notice"
import { KunasCard } from "./KunasCard"

interface Props {
    integration: Integration
    /**
     * Las propiedades se están importando (después de conectar): en vez de un
     * conteo que todavía no es el final, «Importando propiedades…». El spinner
     * no va aquí: lo lleva `importNotice`, para que haya uno solo.
     */
    importing: boolean
    /** El aviso de la importación (`KunasImportNotice`), dentro de la tarjeta. */
    importNotice?: ReactNode
    onSetActive: (active: boolean) => Promise<void>
    onUpdateCredentials: (payload: KunasConfigurationPayload) => Promise<void>
    onDisconnect: () => Promise<void>
}

/** Connected panel — renders both the active (8) and inactive (10) states. */
export function KunasStatusCard({
    integration,
    importing,
    importNotice,
    onSetActive,
    onUpdateCredentials,
    onDisconnect,
}: Props) {
    const [isToggling, setIsToggling] = useState(false)
    const active = computeIsActive(integration)
    // El servicio garantiza `parameters` como objeto; se lee con respaldo igual
    // porque una tarjeta que revienta tumba toda la pantalla.
    const parameters = integration.parameters ?? {}
    const email = parameters.email ?? "—"
    const synced = (parameters.pmsProperties ?? []).length

    async function handleToggle() {
        setIsToggling(true)
        try {
            await onSetActive(!active)
            toast.success(active ? "Integración pausada" : "Integración activada")
        } catch (error) {
            notifyError(error, "No se pudo cambiar el estado de la integración")
        } finally {
            setIsToggling(false)
        }
    }

    const notices = importNotice || integration.credentialsStatus || !active

    return (
        <KunasCard
            status={<StatusPill tone={active ? "success" : "warning"}>{active ? "Activa" : "Inactiva"}</StatusPill>}
            summary={
                <span className="flex flex-wrap items-center gap-x-5 gap-y-1">
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                        <Icon icon={Mail} className="text-ink-3" />
                        <span className="truncate font-medium text-ink" title={email}>{email}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                        <Icon icon={Building2} className="text-ink-3" />
                        {importing ? (
                            "Importando propiedades…"
                        ) : (
                            <span>
                                <span className="font-semibold text-ink">{synced}</span>{" "}
                                {synced === 1 ? "propiedad sincronizada" : "propiedades sincronizadas"}
                            </span>
                        )}
                    </span>
                </span>
            }
            actions={
                <>
                    {/* Un solo diálogo, siempre montado: si viviera dentro del aviso, al
                        guardar (que levanta la pausa y quita el aviso) se desmontaba
                        abierto y el foco caía al body. Con la pausa, el mismo botón
                        dice qué hacer. */}
                    <KunasCredentialsDialog
                        currentEmail={parameters.email ?? ""}
                        onSave={onUpdateCredentials}
                        trigger={
                            <Button variant="outline" size="sm">
                                {integration.credentialsStatus
                                    ? <><Icon icon={KeyRound} /> Actualizar credenciales</>
                                    : <><Icon icon={Pencil} /> Editar credenciales</>}
                            </Button>
                        }
                    />

                    <Button variant="outline" size="sm" onClick={handleToggle} loading={isToggling}>
                        <Icon icon={active ? Pause : Play} />
                        {active ? "Pausar" : "Activar"}
                    </Button>

                    <KunasDisconnectDialog
                        onConfirm={onDisconnect}
                        trigger={
                            <Button variant="ghost-destructive" size="sm">
                                <Icon icon={Unplug} /> Desconectar
                            </Button>
                        }
                    />
                </>
            }
        >
            {notices && (
                <>
                    {importNotice}
                    {/* Nota backend 2026-11-11: KunasPMS rechazó las credenciales y la
                        integración está en pausa hasta volver a guardarlas. */}
                    {integration.credentialsStatus && (
                        <CredentialsRejectedNotice status={integration.credentialsStatus} density="default" />
                    )}
                    {!active && (
                        <FeedbackBanner tone="warning" data-kunas-paused="">
                            En pausa: mientras esté inactiva, los cambios que envía KunasPMS se rechazan.
                        </FeedbackBanner>
                    )}
                </>
            )}
        </KunasCard>
    )
}
