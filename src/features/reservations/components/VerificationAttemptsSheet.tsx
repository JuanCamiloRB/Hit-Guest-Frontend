"use client"

import { useEffect, useState } from "react"
import { History, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Disclosure } from "@/components/ui/disclosure"
import { EmptyState } from "@/components/ui/empty-state"
import { FeedbackBanner } from "@/components/ui/feedback-banner"
import { Icon } from "@/components/ui/icon"
import { LoadingState } from "@/components/ui/loading-state"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { StatusPill, type StatusTone } from "@/components/ui/status-pill"
import { normalizeApiError } from "@/lib/notify-error"
import { reservationsService } from "../services/reservations-service"
import type { AttemptOutcome, AttemptsMeta, VerificationAttempt } from "../lib/verification-attempts"
import { formatDateTime } from "./identity-document-meta"
import { VerificationAttemptDetail } from "./VerificationAttemptDetail"

const OUTCOME: Record<AttemptOutcome, { label: string; tone: StatusTone }> = {
    passed: { label: "Aprobado", tone: "success" },
    rejected: { label: "Rechazado", tone: "danger" },
    in_progress: { label: "En curso", tone: "warning" },
    reset: { label: "Reiniciado", tone: "info" },
    // Un resultado que el contrato todavía no tiene: neutro, nunca «aprobado».
    unknown: { label: "Sin estado", tone: "idle" },
}

/**
 * El historial de intentos de verificación de un huésped en esta reserva
 * (contrato 2026-11-26, `GET …/verification/attempts`).
 *
 * - Se pide al ABRIR, nunca al montar la tarjeta: el cuerpo solo existe con el
 *   panel abierto, y al cerrarlo se desmonta y cancela la petición.
 * - Cada intento es plegable; solo el más reciente arranca abierto. Un
 *   `Disclosure` cerrado no monta su contenido, así que las fotos de los demás
 *   no se descargan hasta que el PM los abre.
 * - El conteo del pie sale SOLO de `meta`: nada se calcula en el front.
 */
export function VerificationAttemptsSheet({
    open,
    onOpenChange,
    reservationUuid,
    guestUuid,
    guestName,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    reservationUuid: string
    guestUuid: string
    guestName: string
}) {
    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-lg">
                <SheetHeader className="border-b border-rule px-6 py-5">
                    <SheetTitle>Intentos de verificación</SheetTitle>
                    <SheetDescription>{guestName}</SheetDescription>
                </SheetHeader>
                {open && <AttemptsBody key={guestUuid} reservationUuid={reservationUuid} guestUuid={guestUuid} />}
            </SheetContent>
        </Sheet>
    )
}

type LoadResult =
    | { request: number; status: "ready"; attempts: VerificationAttempt[]; meta: AttemptsMeta }
    | { request: number; status: "error"; message: string }

function AttemptsBody({ reservationUuid, guestUuid }: { reservationUuid: string; guestUuid: string }) {
    // Cada «Actualizar» o «Reintentar» es una petición nueva; mientras su
    // resultado no llega, se ve la carga (sin setState dentro del efecto).
    const [request, setRequest] = useState(0)
    const [result, setResult] = useState<LoadResult | null>(null)

    useEffect(() => {
        const controller = new AbortController()
        reservationsService
            .getVerificationAttempts(reservationUuid, guestUuid, controller.signal)
            .then(({ attempts, meta }) => {
                if (!controller.signal.aborted) setResult({ request, status: "ready", attempts, meta })
            })
            .catch((error: unknown) => {
                if (controller.signal.aborted) return
                // El 404 («el huésped no es de esta reserva») trae su `message`.
                setResult({ request, status: "error", message: normalizeApiError(error, "No pudimos cargar los intentos.").message })
            })
        return () => controller.abort()
    }, [reservationUuid, guestUuid, request])

    const reload = () => setRequest((n) => n + 1)
    const current = result?.request === request ? result : null

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
                {!current && <LoadingState rows={3} label="Cargando los intentos de verificación…" />}

                {current?.status === "error" && (
                    <FeedbackBanner
                        tone="danger"
                        mode="blocking"
                        title="No pudimos cargar los intentos"
                        action={<Button size="sm" variant="outline" onClick={reload}>Reintentar</Button>}
                    >
                        {current.message}
                    </FeedbackBanner>
                )}

                {current?.status === "ready" && current.attempts.length === 0 && (
                    <EmptyState
                        icon={History}
                        title="Todavía no hay intentos"
                        description="Este huésped no ha intentado verificar su identidad en esta reserva."
                    />
                )}

                {current?.status === "ready" && current.attempts.length > 0 && (
                    <div className="divide-y divide-rule">
                        {current.attempts.map((attempt, index) => (
                            <AttemptRow key={attempt.id} attempt={attempt} defaultOpen={index === 0} />
                        ))}
                    </div>
                )}
            </div>

            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-rule px-6 py-4">
                <p className="text-xs text-ink-3">
                    {current?.status === "ready" ? describeMeta(current.meta) : null}
                </p>
                <Button size="sm" variant="ghost" onClick={reload} loading={!current} aria-label="Actualizar los intentos">
                    <Icon icon={RefreshCw} />
                    Actualizar
                </Button>
            </footer>
        </div>
    )
}

function AttemptRow({ attempt, defaultOpen }: { attempt: VerificationAttempt; defaultOpen: boolean }) {
    const outcome = OUTCOME[attempt.outcome]
    const when = formatDateTime(attempt.createdAt) ?? "Fecha no informada"
    return (
        <Disclosure
            defaultOpen={defaultOpen}
            title={
                <span className="flex flex-wrap items-center gap-2">
                    <StatusPill tone={outcome.tone}>{outcome.label}</StatusPill>
                    <span>{when}</span>
                    {attempt.provider && <span className="font-normal text-ink-3">· {attempt.provider}</span>}
                </span>
            }
        >
            <div className="space-y-3 pb-4">
                {attempt.countsAsAttempt === false && <p className="text-xs text-ink-3">No contó como intento.</p>}
                <VerificationAttemptDetail attempt={attempt} />
            </div>
        </Disclosure>
    )
}

/** «1 de 3 intentos usados · Las fotos se guardan 30 días», solo con lo que vino. */
function describeMeta(meta: AttemptsMeta): string | null {
    const parts: string[] = []
    if (meta.attemptsUsed !== null && meta.maxAttempts !== null) {
        parts.push(`${meta.attemptsUsed} de ${meta.maxAttempts} intentos usados`)
    }
    if (meta.retentionDays !== null) {
        parts.push(`Las fotos se guardan ${meta.retentionDays} ${meta.retentionDays === 1 ? "día" : "días"}`)
    }
    return parts.length > 0 ? parts.join(" · ") : null
}
