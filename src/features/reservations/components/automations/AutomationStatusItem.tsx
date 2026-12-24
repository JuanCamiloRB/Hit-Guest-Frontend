"use client"

import { useState } from "react"
import Link from "next/link"
import { RotateCcw, History, Play, FileText, Send, Lock, KeyRound } from "lucide-react"
import { Icon } from "@/components/ui/icon"
import { Note } from "@/components/ui/note"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import type {
    AutomationGuestStatus,
    AutomationStatusItem as AutomationStatusItemType,
} from "@/features/properties/types/automation"
import { automationActionKey } from "@/features/reservations/hooks/useAutomationStatus"
import { propertyEditHref } from "@/features/properties/lib/property-tabs"
import { StatusPill } from "@/components/ui/status-pill"
import {
    getStatusMeta,
    GUEST_STATUS_META,
    NOT_APPLICABLE_META,
    CREDENTIALS_PAUSED_META,
    PROVIDER_LABELS,
    automationTitle,
    formatRunDate,
    formatCooldown,
    getCheckinBlockedMessage,
    getRedispatchBlockedMessage,
    errorMessage,
    MANUALLY_DISPATCHABLE_SLUGS,
} from "./automation-status-meta"
import { API_BASE } from "@/lib/config"
import { FeedbackBanner } from "@/components/ui/feedback-banner"
import { Heading } from "@/components/ui/heading"
import { Surface } from "@/components/ui/card"
import { FieldError } from "@/components/ui/form"

interface AutomationStatusItemProps {
    item: AutomationStatusItemType
    reservationUuid: string
    now: number
    /** Claves `automationActionKey` en vuelo: por automatización y por huésped. */
    redispatchingKeys: ReadonlySet<string>
    dispatchingKeys: ReadonlySet<string>
    /** `automationActionKey` → epoch ms hasta el que rige un 429 (lo fija el hook). */
    cooldownUntil: Readonly<Record<string, number>>
    /** True when this is a secondary-guest automation and the reservation only
     *  has 1 total guest — there's no secondary guest for it to ever run for. */
    notApplicable?: boolean
    /**
     * En pausa por credenciales rechazadas (nota backend 2026-11-11), lo diga la
     * fila, un huésped o un 422 previo. Manda sobre el `status`: se muestra el
     * aviso con «Actualizar credenciales» y no se ofrece reintentar.
     */
    credentialsPaused?: boolean
    /** Destino de «Actualizar credenciales»; sin él, el aviso va sin enlace. */
    propertyUuid?: string | null
    onRedispatch: (item: AutomationStatusItemType, guest?: AutomationGuestStatus) => void
    onDispatch: (item: AutomationStatusItemType, guest?: AutomationGuestStatus) => void
    onResendPdf: (item: AutomationStatusItemType) => void
    onViewHistory: (item: AutomationStatusItemType) => void
}

export function AutomationStatusItem({
    item,
    reservationUuid,
    now,
    redispatchingKeys,
    dispatchingKeys,
    cooldownUntil,
    notApplicable = false,
    credentialsPaused = false,
    propertyUuid = null,
    onRedispatch,
    onDispatch,
    onResendPdf,
    onViewHistory,
}: AutomationStatusItemProps) {
    const paused = credentialsPaused && !notApplicable
    const meta = notApplicable ? NOT_APPLICABLE_META : paused ? CREDENTIALS_PAUSED_META : getStatusMeta(item)
    const title = automationTitle(item.providerSlug, item.automationName)
    const providerLabel = PROVIDER_LABELS[item.providerSlug] || item.providerSlug
    const [confirmingResend, setConfirmingResend] = useState(false)
    const lastRun = formatRunDate(item.lastRunAt)
    const ownKey = automationActionKey(item.automationUuid)
    const isRedispatching = redispatchingKeys.has(ownKey)
    const isDispatching = dispatchingKeys.has(ownKey)
    // Cooldown comes only from an explicit 429 (no proactive lastRunAt block, so
    // admin tokens — exempt from the 5-min limit — are never falsely blocked).
    const ownCooldown = cooldownUntil[ownKey]
    const cooldownLeft = ownCooldown ? Math.max(0, Math.ceil((ownCooldown - now) / 1000)) : 0
    const inCooldown = cooldownLeft > 0
    const retryDisabled = isRedispatching || inCooldown
    // Manual dispatch/redispatch only applies to a fixed set (TRA / SIRE / Guest
    // Report PDF) per product. We gate on that whitelist first — so identity
    // verification, signature, TTLock, etc. never show a manual button even if the
    // backend sends canDispatch/canRedispatch — and still honor an explicit
    // can_manual_dispatch=false from the backend on top of it.
    // En pausa no se ofrece despachar: el backend respondería 422 hasta que se
    // guarden las credenciales, y el arreglo es el enlace del aviso.
    const canManual =
        !notApplicable && !paused && MANUALLY_DISPATCHABLE_SLUGS.has(item.providerSlug) && item.canManualDispatch
    // Por huésped (contrato 2026-10-27 §2.4): se reintenta a cada huésped con
    // su propio `usageRecordId`, en su fila. Arriba solo queda «despachar los
    // pendientes», que el backend reparte entre los huéspedes elegibles.
    const perGuest = item.isPerGuest && item.guests.length > 0
    // Pedido de soporte 2026-12-23: en la tarjeta solo van los huéspedes a los
    // que la automatización aplica. Un `skipped` (p. ej. un nacional en una SIRE
    // «solo extranjeros») no le dice nada al PM; si no queda nadie, habla el
    // aviso del backend (`dispatchBlockedMessage`).
    const shownGuests = perGuest ? item.guests.filter((guest) => guest.status !== "skipped") : []
    // Los que no aplican no van en la lista, pero tampoco desaparecen: una línea
    // gris con el porqué del backend. Así sigue a la vista el caso que pide
    // acción («falta la nacionalidad del huésped»), sin distinguirlo por el texto.
    const skippedGuests = perGuest ? item.guests.filter((guest) => guest.status === "skipped") : []
    // Why an action is blocked by an unmet checkin gate (null when not blocked).
    // Only relevant for manually-dispatchable automations — otherwise there's no
    // button to explain, so we don't show a "blocked" note either.
    //
    // Nota backend 2026-12-19: si el backend dice por qué no se ofrece el
    // despacho (salida a SIRE antes del día de salida, ningún huésped elegible),
    // ese texto manda sobre el que se deduce acá de las compuertas del check-in.
    const backendBlockedMessage = canManual && !item.canDispatch && !item.canRedispatch
        ? item.dispatchBlockedMessage
        : null
    const blockedMessage = backendBlockedMessage ?? (!paused && MANUALLY_DISPATCHABLE_SLUGS.has(item.providerSlug)
        ? (getCheckinBlockedMessage(item) ?? getRedispatchBlockedMessage(item))
        : null)
    // item.providerSlug is canonicalized (underscore) upstream in normalizeStatusItem.
    const isPdfReport = item.providerSlug === "pdf_report"
    // `POST .../resend-pdf` recibe el UUID de la AUTOMATIZACIÓN y funciona sin
    // importar el estado previo. Exigir `usageRecordId` escondía el botón justo
    // cuando más se necesita: cuando el PDF nunca llegó a enviarse.
    //
    // Sus gates son cuatro —automatización activa, provider `pdf_report`, reserva
    // con el check-in completo y cooldown de 5 minutos—, de los cuales acá solo se
    // pueden anticipar dos; los otros dos llegan como 422/429 al pulsar.
    const canResendPdf = isPdfReport && item.reservationCheckinCompleted
    const isDigitalContract = item.providerSlug === "hitguest_signature" || item.providerSlug === "tufirma"
    const hasSignedContract = isDigitalContract && item.status === "completed"
    const signedContractUrl = `${API_BASE}/checkin/${reservationUuid}/contract/signed`

    return (
        <Surface flat interactive className="flex flex-col gap-3 p-4">
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    {/* Sin `truncate`: el título es lo que identifica la fila, y
                        cortarlo dejaba dos automatizaciones distintas leyéndose
                        igual ("Verificación de identidad · Secundar…"). */}
                    <Heading level={4}>{title}</Heading>
                    <p className="mt-0.5 text-xs text-ink-3">{providerLabel}</p>
                </div>
                <StatusPill
                    tone={meta.tone}
                    emptyLabel={meta.label}
                    className={cn("shrink-0", meta.pulse && "[&>span]:animate-pulse")}
                >
                    {meta.label}
                </StatusPill>
            </div>

            {item.lastRunAt && (
                <p className="text-xs text-ink-3">
                    Última ejecución <span className="font-medium text-ink-2">{lastRun}</span>
                </p>
            )}

            {shownGuests.length > 0 && (
                <ul className="space-y-2 border-t border-rule pt-3" aria-label={`Huéspedes de ${title}`}>
                    {shownGuests.map((guest) => (
                        <GuestRow
                            key={guest.guestUuid}
                            item={item}
                            guest={guest}
                            canManual={canManual}
                            paused={paused}
                            now={now}
                            redispatchingKeys={redispatchingKeys}
                            dispatchingKeys={dispatchingKeys}
                            cooldownUntil={cooldownUntil}
                            onRedispatch={onRedispatch}
                            onDispatch={onDispatch}
                        />
                    ))}
                </ul>
            )}

            {skippedGuests.length > 0 && (
                <ul className={cn("space-y-0.5", shownGuests.length === 0 && "border-t border-rule pt-3")} aria-label={`Huéspedes a los que no aplica ${title}`}>
                    {skippedGuests.map((guest) => (
                        <li key={guest.guestUuid} className="break-words text-xs text-ink-3">
                            <span className="font-medium text-ink-2">{guest.name}</span>
                            {" · "}
                            {guest.statusMessage ?? GUEST_STATUS_META.skipped.label}
                        </li>
                    ))}
                </ul>
            )}

            {paused ? (
                <FeedbackBanner
                    tone="danger"
                    density="compact"
                    className="break-words"
                    action={propertyUuid ? (
                        <Button asChild variant="outline" size="sm">
                            <Link href={propertyEditHref(propertyUuid, "automations")}>
                                <Icon icon={KeyRound} /> Actualizar credenciales
                            </Link>
                        </Button>
                    ) : undefined}
                >
                    {errorMessage("credentials_rejected")}
                </FeedbackBanner>
            ) : item.status === "blocked" ? (
                // Nota backend 2026-12-24: frenada sin registro. Va también en las
                // por huésped: el porqué es de la automatización («1 de 10
                // huéspedes…»), no de un huésped. Sin reintentar: sale sola.
                <FeedbackBanner tone="danger" density="compact" className="break-words">
                    {item.lastErrorMessage ?? errorMessage(item.lastError) ?? "Ya debía enviarse, pero algo la está frenando."}
                </FeedbackBanner>
            ) : !perGuest && item.status === "failed" && item.lastError && (
                <FeedbackBanner tone="danger" density="compact" className="break-words">
                    {item.lastErrorMessage ?? errorMessage(item.lastError)}
                </FeedbackBanner>
            )}

            {blockedMessage && (
                <Note icon={Lock} className="break-words">{blockedMessage}</Note>
            )}

            {hasSignedContract && (
                <Button asChild variant="outline" size="sm">
                    <a
                        href={signedContractUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-fit"
                    >
                        <Icon icon={FileText} size="sm" /> Ver contrato firmado
                    </a>
                </Button>
            )}

            <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
                <Button type="button" variant="ghost" size="sm" onClick={() => onViewHistory(item)}>
                    <Icon icon={History} />
                    Ver historial
                </Button>

                <div className="flex items-center gap-2">
                    {canManual && !perGuest && item.canRedispatch ? (
                        <Button size="sm" variant="outline-destructive" disabled={retryDisabled} onClick={() => onRedispatch(item)} loading={isRedispatching} loadingLabel="Reenviando...">
                            {inCooldown ? (
                                <>Espera {formatCooldown(cooldownLeft)}</>
                            ) : (
                                <><Icon icon={RotateCcw} /> Reintentar</>
                            )}
                        </Button>
                    ) : canManual && item.canDispatch ? (
                        <Button size="sm" variant="outline" disabled={inCooldown} onClick={() => onDispatch(item)} loading={isDispatching} loadingLabel="Disparando...">
                            {inCooldown ? (
                                <>Espera {formatCooldown(cooldownLeft)}</>
                            ) : perGuest ? (
                                <><Icon icon={Play} /> Despachar pendientes</>
                            ) : (
                                <><Icon icon={Play} /> Disparar</>
                            )}
                        </Button>
                    ) : null}

                    {/* Cada reenvío crea un registro de uso NUEVO: se factura otra
                        vez. Por eso el primer clic no envía — pide confirmación y
                        dice el costo. Un solo clic sobre una acción facturable es
                        una factura que el PM no eligió. */}
                    {canResendPdf && (
                        <Button size="sm" variant={confirmingResend ? "outline-warning" : "outline"} disabled={inCooldown} onClick={() => {
                                if (confirmingResend) {
                                    setConfirmingResend(false)
                                    onResendPdf(item)
                                } else {
                                    setConfirmingResend(true)
                                }
                            }} onBlur={() => setConfirmingResend(false)} loading={isDispatching} loadingLabel="Enviando...">
                            {inCooldown ? (
                                <>Espera {formatCooldown(cooldownLeft)}</>
                            ) : confirmingResend ? (
                                <><Icon icon={Send} /> Confirmar — genera un cargo</>
                            ) : (
                                <><Icon icon={Send} /> Reenviar PDF</>
                            )}
                        </Button>
                    )}
                </div>
            </div>
        </Surface>
    )
}

/**
 * Un huésped de una automatización por huésped: su estado, su error y SUS
 * acciones, con su propio «en curso» y su propio enfriamiento (el del backend
 * se cuenta por huésped). Los botones salen solo de `canDispatch` /
 * `canRedispatch` del backend.
 */
function GuestRow({
    item,
    guest,
    canManual,
    paused,
    now,
    redispatchingKeys,
    dispatchingKeys,
    cooldownUntil,
    onRedispatch,
    onDispatch,
}: {
    item: AutomationStatusItemType
    guest: AutomationGuestStatus
    canManual: boolean
    /** La automatización está en pausa por credenciales rechazadas: el aviso va arriba, una vez. */
    paused: boolean
    now: number
    redispatchingKeys: ReadonlySet<string>
    dispatchingKeys: ReadonlySet<string>
    cooldownUntil: Readonly<Record<string, number>>
    onRedispatch: (item: AutomationStatusItemType, guest?: AutomationGuestStatus) => void
    onDispatch: (item: AutomationStatusItemType, guest?: AutomationGuestStatus) => void
}) {
    const key = automationActionKey(item.automationUuid, guest.guestUuid)
    // Un huésped que ya terminó (o no aplica) conserva su estado aunque arrastre
    // el código en `lastError`; el resto espera a que se guarden las credenciales.
    const guestPaused = paused && guest.status !== "completed" && guest.status !== "skipped"
    const meta = guestPaused ? CREDENTIALS_PAUSED_META : GUEST_STATUS_META[guest.status]
    const until = cooldownUntil[key]
    const cooldownLeft = until ? Math.max(0, Math.ceil((until - now) / 1000)) : 0
    const inCooldown = cooldownLeft > 0
    const isRedispatching = redispatchingKeys.has(key)
    const isDispatching = dispatchingKeys.has(key)
    // El texto que redacta el backend manda; la tabla de códigos queda para los
    // registros anteriores a la nota (un código desconocido salía crudo).
    const failure = (guest.status === "failed" || guest.status === "blocked") && !guestPaused
        ? (guest.lastErrorMessage ?? errorMessage(guest.lastError))
        : null

    return (
        <Surface as="li" tone="sunk" className="space-y-1.5 px-3 py-2">
            {/* Si el nombre no cabe junto al estado y la acción, estos bajan de
                línea: el nombre es el dato, no se recorta a «Bre…». */}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1 basis-28">
                    <p className="truncate text-xs font-semibold text-ink">
                        {guest.name}
                        {guest.isMainGuest && <span className="ml-1.5 font-normal text-ink-3">· Titular</span>}
                    </p>
                    {guest.statusMessage && (
                        <p className="break-words text-xs text-ink-3">{guest.statusMessage}</p>
                    )}
                    {!guest.checkinCompleted && (
                        <p className="text-xs text-ink-3">Check-in sin terminar</p>
                    )}
                    {guest.lastRunAt && (
                        <p className="text-xs text-ink-3">Última ejecución {formatRunDate(guest.lastRunAt)}</p>
                    )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                    <StatusPill tone={meta.tone} emptyLabel={meta.label} className={cn(meta.pulse && "[&>span]:animate-pulse")}>
                        {meta.label}
                    </StatusPill>
                    {canManual && guest.canRedispatch ? (
                        <Button size="sm" variant="outline-destructive" disabled={inCooldown} onClick={() => onRedispatch(item, guest)} aria-label={`Reintentar para ${guest.name}`} loading={isRedispatching}>
                            {inCooldown ? formatCooldown(cooldownLeft) : <><Icon icon={RotateCcw} /> Reintentar</>}
                        </Button>
                    ) : canManual && guest.canDispatch ? (
                        <Button size="sm" variant="outline" disabled={inCooldown} onClick={() => onDispatch(item, guest)} aria-label={`Despachar para ${guest.name}`} loading={isDispatching}>
                            {inCooldown ? formatCooldown(cooldownLeft) : <><Icon icon={Play} /> Despachar</>}
                        </Button>
                    ) : null}
                </div>
            </div>
            {failure && <FieldError compact className="break-words">{failure}</FieldError>}
        </Surface>
    )
}
