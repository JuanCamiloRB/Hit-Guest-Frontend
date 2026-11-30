"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Send } from "lucide-react"
import { toast } from "sonner"
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
import { FeedbackBanner } from "@/components/ui/feedback-banner"
import { Icon } from "@/components/ui/icon"
import { LoadingState } from "@/components/ui/loading-state"
import { Note } from "@/components/ui/note"
import { SectionCard } from "@/components/ui/section-card"
import { readInactiveResourceError } from "@/lib/inactive-resource"
import { notifyError } from "@/lib/notify-error"
import { useAuthStore } from "@/lib/store/auth-store"
import { ApiError } from "@/types/api"
import { CHANNEL_LABEL, describeChannelCost, type ChannelUnitCosts } from "../lib/checkin-link-delivery"
import {
    canSendPendingLinks,
    isLinkDeliveryNotConfigured,
    readPendingCheckinLinks,
    readPendingLinksDispatch,
    reservationsLabel,
    type PendingCheckinLinksSummary,
} from "../lib/pending-checkin-links"
import { propertiesService } from "../services/properties-service"

/**
 * Envío masivo de los links de check-in pendientes (contrato 2026-11-28 §3).
 *
 * Activar una propiedad no envía nada: el PM lo decide aquí. Solo el dueño de
 * la cuenta lo puede usar (el staff recibe 403 y reenvía reserva por reserva),
 * así que al resto no se le muestra; si igual llega un 403, se dice por qué.
 */

/** El dueño de la cuenta; mismo criterio que `GuestVerificationActions`. */
export function useIsAccountOwner(): boolean {
    return useAuthStore((state) => state.user?.isAccountOwner === true)
}

/** Lo que se le dice al PM ante un rechazo, por `status` y `code`, nunca por el texto. */
interface Refusal {
    tone: "info" | "warning"
    message: string
    /** Falta el envío del link: se ofrece el atajo a configurarlo. */
    configure: boolean
}

const STAFF_REFUSAL =
    "Solo el dueño de la cuenta puede enviar los links en bloque. Puedes reenviarlos uno por uno desde cada reserva."

export function readRefusal(error: unknown): Refusal | null {
    const inactive = readInactiveResourceError(error)
    if (inactive?.code === "PROPERTY_INACTIVE") {
        return { tone: "info", message: inactive.message, configure: false }
    }
    if (isLinkDeliveryNotConfigured(error)) {
        const message = error instanceof ApiError && error.message.trim() !== ""
            ? error.message
            : "Crea y activa el envío del link de check-in primero."
        return { tone: "warning", message, configure: true }
    }
    if (error instanceof ApiError && error.status === 403) {
        return { tone: "info", message: STAFF_REFUSAL, configure: false }
    }
    return null
}

type LoadState =
    | { key: string; status: "ready"; summary: PendingCheckinLinksSummary | null }
    | { key: string; status: "error"; error: unknown }

/**
 * Resumen + envío. Solo pide con `enabled` (diálogo abierto, dueño de la
 * cuenta). Una respuesta tardía de una consulta anterior se descarta.
 */
export function usePendingCheckinLinks(propertyUuid: string | null, enabled: boolean) {
    const [reloadCount, setReloadCount] = useState(0)
    const [loaded, setLoaded] = useState<LoadState | null>(null)
    const [sending, setSending] = useState(false)
    const [sendRefusal, setSendRefusal] = useState<Refusal | null>(null)
    /**
     * Las cifras del resumen al momento de un envío aceptado (202). El envío va a
     * una cola: si la relectura llega antes de que el backend marque las
     * reservas, el resumen no cambia y el botón invitaría a un segundo envío
     * cobrado. Mientras las cifras sigan siendo esas, no se ofrece de nuevo.
     */
    const [sentAt, setSentAt] = useState<string | null>(null)
    const key = propertyUuid && enabled ? `${propertyUuid}:${reloadCount}` : null

    useEffect(() => {
        if (!propertyUuid || !key) return
        const controller = new AbortController()
        propertiesService.getPendingCheckinLinks(propertyUuid, controller.signal)
            .then((raw) => {
                if (!controller.signal.aborted) setLoaded({ key, status: "ready", summary: readPendingCheckinLinks(raw) })
            })
            .catch((error: unknown) => {
                if (controller.signal.aborted) return
                setLoaded({ key, status: "error", error })
            })
        return () => controller.abort()
    }, [propertyUuid, key])

    const reload = useCallback(() => setReloadCount((n) => n + 1), [])

    const send = useCallback(async (): Promise<boolean> => {
        if (!propertyUuid || sending) return false
        setSending(true)
        setSendRefusal(null)
        try {
            const before = loaded?.status === "ready" ? summarySignature(loaded.summary) : null
            const result = readPendingLinksDispatch(await propertiesService.sendPendingCheckinLinks(propertyUuid))
            setSentAt(before)
            toast.success(
                result.message
                    ?? (result.dispatched != null ? `Link de check-in en cola para ${reservationsLabel(result.dispatched)}.` : "Envío en cola."),
            )
            reload()
            return true
        } catch (error) {
            const refusal = readRefusal(error)
            if (refusal) {
                setSendRefusal(refusal)
                reload()
            } else {
                notifyError(error, "No se pudieron enviar los links de check-in.")
            }
            return false
        } finally {
            setSending(false)
        }
    }, [propertyUuid, sending, reload, loaded])

    const current = loaded && loaded.key === key ? loaded : null
    return { state: key ? current : null, loading: key !== null && current === null, reload, send, sending, sendRefusal, sentAt }
}

function summarySignature(summary: PendingCheckinLinksSummary | null): string | null {
    return summary ? `${summary.pending}:${summary.reachable}:${summary.unreachable}` : null
}

type PendingLinks = ReturnType<typeof usePendingCheckinLinks>

/** Atajo a configurar el envío del link: un enlace a la pestaña, o una acción en la misma pantalla. */
export type ConfigureDeliveryAction = { href: string } | { onClick: () => void }

interface BodyProps {
    pending: PendingLinks
    costs: ChannelUnitCosts
    /** Lleva a configurar el envío del link; sin él, el aviso no tiene atajo. */
    configureDelivery?: ConfigureDeliveryAction
    /** Qué hace el botón de enviar: confirmar (tarjeta) o enviar directo (diálogo). */
    onSend: () => void
}

function ConfigureButton({ action }: { action: ConfigureDeliveryAction }) {
    if ("href" in action) {
        return (
            <Button size="sm" variant="outline" asChild>
                <Link href={action.href}>Configurar envío</Link>
            </Button>
        )
    }
    return <Button type="button" size="sm" variant="outline" onClick={action.onClick}>Configurar envío</Button>
}

function RefusalBanner({ refusal, configureDelivery }: { refusal: Refusal; configureDelivery?: ConfigureDeliveryAction }) {
    return (
        <FeedbackBanner
            tone={refusal.tone}
            mode="dynamic"
            density="compact"
            action={refusal.configure && configureDelivery ? <ConfigureButton action={configureDelivery} /> : undefined}
        >
            {refusal.message}
        </FeedbackBanner>
    )
}

/** Solo la primera letra: «Puede generar costo» → «puede…», sin tocar «USD» ni «OTA». */
function lowerFirst(text: string): string {
    return text.charAt(0).toLowerCase() + text.slice(1)
}

/** Tarifas por canal cobrado: el resumen no dice cuántas irían por cada uno, así que nunca un total. */
export function BilledChannelsNote({ costs }: { costs: ChannelUnitCosts }) {
    return (
        <Note>
            El email no tiene costo. En los alojamientos donde estén activos, {CHANNEL_LABEL.whatsapp}:{" "}
            {lowerFirst(describeChannelCost(costs.whatsapp))}; {lowerFirst(CHANNEL_LABEL.ota_inbox)}:{" "}
            {lowerFirst(describeChannelCost(costs.ota_inbox))}.
        </Note>
    )
}

export function PendingCheckinLinksBody({ pending, costs, configureDelivery, onSend }: BodyProps) {
    const { state, loading, reload, sending, sendRefusal, sentAt } = pending

    if (loading || !state) {
        return <LoadingState rows={1} label="Consultando los links pendientes…" />
    }
    if (state.status === "error") {
        const refusal = readRefusal(state.error)
        if (refusal) return <RefusalBanner refusal={refusal} configureDelivery={configureDelivery} />
        return (
            <FeedbackBanner
                tone="danger"
                mode="blocking"
                density="compact"
                action={<Button type="button" size="sm" variant="outline" onClick={reload}>Reintentar</Button>}
            >
                No pudimos consultar los links pendientes.
            </FeedbackBanner>
        )
    }

    const summary = state.summary
    if (!summary) {
        return (
            <FeedbackBanner tone="warning" mode="dynamic" density="compact">
                No pudimos leer el resumen de links pendientes. No se ofrece el envío hasta tener las cifras.
            </FeedbackBanner>
        )
    }
    if (summary.pending === 0) {
        return <p className="text-sm text-ink-2">No hay reservas esperando su link de check-in.</p>
    }

    // Recién enviado y la cola aún no se refleja: no se ofrece repetir (ver `sentAt`).
    const awaitingQueue = sentAt !== null && sentAt === summarySignature(summary)
    const canSend = canSendPendingLinks(summary) && !awaitingQueue
    return (
        <div className="space-y-3">
            <p className="text-sm text-ink-2">
                {summary.pending === 1
                    ? "1 reserva espera su link de check-in."
                    : `${summary.pending} reservas esperan su link de check-in.`}{" "}
                {summary.reachable === summary.pending
                    ? "A todas se les puede enviar."
                    : `Se le puede enviar a ${reservationsLabel(summary.reachable)}.`}
            </p>
            {summary.unreachable > 0 && (
                <FeedbackBanner tone="warning" density="compact">
                    {summary.unreachable === 1
                        ? "1 reserva no tiene email ni otro canal."
                        : `${summary.unreachable} reservas no tienen email ni otro canal.`}{" "}
                    Agrega el correo o el teléfono del huésped en la reserva.
                </FeedbackBanner>
            )}
            {summary.linkDeliveryConfigured === false && (
                <RefusalBanner
                    refusal={{
                        tone: "warning",
                        message: "Configura y activa el envío del link de check-in antes de enviarlos.",
                        configure: true,
                    }}
                    configureDelivery={configureDelivery}
                />
            )}
            {summary.linkDeliveryConfigured === null && (
                // Sin el dato no se afirma que falte configurarlo; solo no se ofrece el envío.
                <FeedbackBanner tone="warning" mode="dynamic" density="compact">
                    No pudimos confirmar que el envío del link esté configurado. No se ofrece el envío hasta confirmarlo.
                </FeedbackBanner>
            )}
            {awaitingQueue && (
                <FeedbackBanner
                    tone="success"
                    mode="dynamic"
                    density="compact"
                    action={<Button type="button" size="sm" variant="outline" onClick={reload}>Actualizar</Button>}
                >
                    El envío quedó en cola. Las cifras se actualizan cuando salgan los links.
                </FeedbackBanner>
            )}
            {sendRefusal && <RefusalBanner refusal={sendRefusal} configureDelivery={configureDelivery} />}
            {canSend && (
                <>
                    <BilledChannelsNote costs={costs} />
                    <div className="flex justify-end">
                        <Button type="button" size="sm" onClick={onSend} loading={sending}>
                            <Icon icon={Send} size="sm" />
                            Enviar link de check-in a {reservationsLabel(summary.reachable)}
                        </Button>
                    </div>
                </>
            )}
        </div>
    )
}

/** En la pestaña Automatizaciones: siempre disponible para el dueño, con confirmación. */
export function PendingCheckinLinksCard({
    propertyUuid,
    costs,
    configureDelivery,
}: {
    propertyUuid: string
    costs: ChannelUnitCosts
    configureDelivery?: ConfigureDeliveryAction
}) {
    const isOwner = useIsAccountOwner()
    const pending = usePendingCheckinLinks(propertyUuid, isOwner)
    const [confirming, setConfirming] = useState(false)
    if (!isOwner) return null

    const reachable = pending.state?.status === "ready" ? pending.state.summary?.reachable ?? 0 : 0
    return (
        <SectionCard
            title="Links de check-in pendientes"
            description="Activar la propiedad no envía nada: aquí envías el link a las reservas que todavía no lo tienen."
        >
            <PendingCheckinLinksBody
                pending={pending}
                costs={costs}
                configureDelivery={configureDelivery}
                onSend={() => setConfirming(true)}
            />
            <AlertDialog open={confirming} onOpenChange={setConfirming}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>¿Enviar el link a {reservationsLabel(reachable)}?</AlertDialogTitle>
                        <AlertDialogDescription asChild>
                            <div className="space-y-2">
                                <p>Sale por los canales configurados de cada alojamiento. Solo llega a las reservas que todavía no lo recibieron.</p>
                                <BilledChannelsNote costs={costs} />
                            </div>
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                setConfirming(false)
                                void pending.send()
                            }}
                        >
                            Enviar
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </SectionCard>
    )
}

/**
 * Justo después de activar (contrato §3: «ofrecer el envío enseguida»). El
 * diálogo mismo es la confirmación: el aviso de cobro va antes del botón.
 */
export function PendingCheckinLinksDialog({
    property,
    costs,
    onClose,
    configureDelivery,
}: {
    property: { uuid: string; name: string } | null
    costs: ChannelUnitCosts
    onClose: () => void
    /** Lleva a la pestaña Automatizaciones de la propiedad. */
    configureDelivery?: ConfigureDeliveryAction
}) {
    const isOwner = useIsAccountOwner()
    const pending = usePendingCheckinLinks(property?.uuid ?? null, property !== null && isOwner)
    const open = property !== null && isOwner

    return (
        <Dialog open={open} onOpenChange={(next) => { if (!next) onClose() }}>
            <DialogContent className="sm:max-w-120">
                <DialogHeader>
                    <DialogTitle>Links de check-in pendientes</DialogTitle>
                    <DialogDescription>
                        {property?.name ? `${property.name} ya está activa. ` : ""}Activarla no envía nada: decide si
                        envías ahora el link a las reservas que lo esperan.
                    </DialogDescription>
                </DialogHeader>
                <PendingCheckinLinksBody
                    pending={pending}
                    costs={costs}
                    configureDelivery={configureDelivery}
                    onSend={() => {
                        void pending.send()
                    }}
                />
                <DialogFooter>
                    <Button type="button" variant="outline" onClick={onClose}>Cerrar</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
