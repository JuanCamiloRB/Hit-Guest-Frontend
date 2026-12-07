"use client"

import { useState } from "react"
import { History } from "lucide-react"
import { Button } from "@/components/ui/button"
import { FeedbackBanner } from "@/components/ui/feedback-banner"
import { Icon } from "@/components/ui/icon"
import { isBlurryRetry, type VerificationAttempt } from "../lib/verification-attempts"
import { formatDateTime } from "./identity-document-meta"
import { VerificationAttemptDetail } from "./VerificationAttemptDetail"
import { VerificationAttemptsSheet } from "./VerificationAttemptsSheet"

/**
 * Por qué se rechazó al huésped, en su fila de la ficha (contrato 2026-11-26,
 * `latestRejection`). Antes el PM solo veía la pastilla «Rechazado» y tenía
 * que adivinar qué decirle al huésped.
 *
 * Intentos: solo «N restantes» y solo si el backend lo dijo
 * (`verification.attemptsRemaining`). «Usados de máximo» vive en el historial,
 * que trae `meta`; acá el máximo no viene y deducirlo sería inventarlo.
 */
export function LatestRejectionCard({
    reservationUuid,
    guestUuid,
    guestName,
    attempt,
    attemptsRemaining,
}: {
    reservationUuid: string
    guestUuid: string
    guestName: string
    attempt: VerificationAttempt
    attemptsRemaining: number | null
}) {
    const [historyOpen, setHistoryOpen] = useState(false)
    const when = formatDateTime(attempt.createdAt)
    // Foto borrosa que no contó (nota de backend 2026-12-08): no es un intento
    // perdido, así que el aviso es informativo y lo dice.
    const blurry = isBlurryRetry(attempt)
    const headline = blurry ? "Foto borrosa · no contó como intento" : "Último intento rechazado"
    const title = [headline, when, attempt.provider].filter(Boolean).join(" · ")

    return (
        <>
            <FeedbackBanner
                tone={blurry ? "info" : "warning"}
                density="compact"
                title={title}
                action={
                    <Button type="button" size="sm" variant="outline" onClick={() => setHistoryOpen(true)}>
                        <Icon icon={History} />
                        Ver intentos
                    </Button>
                }
            >
                <div className="space-y-3 pt-1">
                    {attemptsRemaining !== null && (
                        <p className="text-xs text-ink-3">
                            {attemptsRemaining === 1 ? "Le queda 1 intento." : `Le quedan ${attemptsRemaining} intentos.`}
                        </p>
                    )}
                    <VerificationAttemptDetail attempt={attempt} />
                </div>
            </FeedbackBanner>
            <VerificationAttemptsSheet
                open={historyOpen}
                onOpenChange={setHistoryOpen}
                reservationUuid={reservationUuid}
                guestUuid={guestUuid}
                guestName={guestName}
            />
        </>
    )
}
