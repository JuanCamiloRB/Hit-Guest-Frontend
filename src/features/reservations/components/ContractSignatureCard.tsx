"use client"

import { useRef, useState } from "react"
import { Bell, CalendarClock, CheckCircle2, Mail, Send, UserCheck, XCircle } from "lucide-react"
import { format, isValid } from "date-fns"
import { es } from "date-fns/locale"
import { toast } from "sonner"
import { SectionCard } from "@/components/ui/section-card"
import { StatusPill } from "@/components/ui/status-pill"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Note } from "@/components/ui/note"
import { DefinitionItem } from "@/components/ui/definition-list"
import { FeedbackBanner } from "@/components/ui/feedback-banner"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { FieldError } from "@/components/ui/form"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
import { fieldErrorMessage, normalizeApiError } from "@/lib/notify-error"
import { reservationsService } from "../services/reservations-service"
import {
    CONTRACT_NO_SIGNER_EMAIL,
    CONTRACT_PROVIDER_LABEL,
    CONTRACT_STATUS_META,
    type ContractSignature,
} from "../lib/contract-signature"

interface Props {
    reservationUuid: string
    signature: ContractSignature | null
    /** Vuelve a leer la reserva (estado, motivo y bloque del contrato). */
    onChanged: () => void
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function formatAt(iso: string | null): string | null {
    if (!iso) return null
    const date = new Date(iso)
    return isValid(date) ? format(date, "d MMM yyyy, HH:mm", { locale: es }) : null
}

/**
 * Estado de la firma del contrato y su reenvío (nota backend 2026-12-20). Lo
 * que se dice sale del backend: `statusMessage`, `canResend` y
 * `resendBlockedMessage`. La tarjeta no deduce si se puede reenviar.
 */
export function ContractSignatureCard({ reservationUuid, signature, onChanged }: Props) {
    // El 200 trae el bloque actualizado: se muestra ese hasta que la reserva
    // releída traiga uno nuevo (mismo patrón de clave que el historial).
    const [latest, setLatest] = useState<{ base: ContractSignature | null; value: ContractSignature } | null>(null)
    const shown = latest && latest.base === signature ? latest.value : signature
    const [dialogOpen, setDialogOpen] = useState(false)

    if (!shown) return null

    const meta = shown.status ? CONTRACT_STATUS_META[shown.status] : null
    const requestedAt = formatAt(shown.requestedAt)
    const signedAt = formatAt(shown.signedAt)
    const cancelledAt = formatAt(shown.cancelledAt)
    const nextReminderAt = formatAt(shown.nextReminderAt)
    const lastReminderAt = formatAt(shown.lastReminderAt)
    const pmNotifiedAt = formatAt(shown.pmNotifiedAt)
    const reminders = shown.remindersSent > 0 || nextReminderAt
        ? [
            shown.remindersSent === 1 ? "1 enviado" : `${shown.remindersSent} enviados`,
            nextReminderAt ? `próximo: ${nextReminderAt}` : lastReminderAt ? `último: ${lastReminderAt}` : null,
        ].filter(Boolean).join(" · ")
        : null

    return (
        <SectionCard
            title="Contrato"
            description={shown.provider ? CONTRACT_PROVIDER_LABEL[shown.provider] : undefined}
            actions={meta ? <StatusPill tone={meta.tone}>{meta.label}</StatusPill> : undefined}
        >
            <div className="space-y-4">
                {shown.statusMessage && (
                    <p className="text-sm break-words text-ink-2" data-testid="contract-status-message">{shown.statusMessage}</p>
                )}

                <dl className="space-y-3">
                    {shown.signerEmail && (
                        <DefinitionItem icon={Mail} label="Correo de quien firma">
                            <span className="break-all">{shown.signerEmail}</span>
                        </DefinitionItem>
                    )}
                    {requestedAt && <DefinitionItem icon={Send} label="Enviado">{requestedAt}</DefinitionItem>}
                    {signedAt && <DefinitionItem icon={CheckCircle2} label="Firmado">{signedAt}</DefinitionItem>}
                    {cancelledAt && <DefinitionItem icon={XCircle} label="Cancelado">{cancelledAt}</DefinitionItem>}
                    {reminders && <DefinitionItem icon={Bell} label="Recordatorios automáticos">{reminders}</DefinitionItem>}
                    {pmNotifiedAt && <DefinitionItem icon={UserCheck} label="Aviso por correo al dueño de la cuenta">{pmNotifiedAt}</DefinitionItem>}
                </dl>

                {shown.canResend ? (
                    <Button type="button" variant="outline" size="sm" onClick={() => setDialogOpen(true)}>
                        <Icon icon={Send} /> Reenviar contrato
                    </Button>
                ) : shown.resendBlockedMessage ? (
                    <div className="space-y-2">
                        <Button type="button" variant="outline" size="sm" disabled>
                            <Icon icon={Send} /> Reenviar contrato
                        </Button>
                        <Note icon={CalendarClock} className="break-words">{shown.resendBlockedMessage}</Note>
                    </div>
                ) : null}
            </div>

            {dialogOpen && (
                <ResendContractDialog
                    reservationUuid={reservationUuid}
                    signature={shown}
                    onClose={() => setDialogOpen(false)}
                    onResent={(value) => {
                        if (value) setLatest({ base: signature, value })
                        setDialogOpen(false)
                        onChanged()
                    }}
                    onStale={onChanged}
                />
            )}
        </SectionCard>
    )
}

function ResendContractDialog({
    reservationUuid,
    signature,
    onClose,
    onResent,
    onStale,
}: {
    reservationUuid: string
    signature: ContractSignature
    onClose: () => void
    onResent: (value: ContractSignature | null) => void
    /** El backend rechazó el reenvío: la reserva se vuelve a leer. */
    onStale: () => void
}) {
    const [email, setEmail] = useState(signature.signerEmail ?? "")
    const [sending, setSending] = useState(false)
    const [emailError, setEmailError] = useState<string | null>(null)
    const [failure, setFailure] = useState<string | null>(null)
    // Un reenvío puede cobrar (tras un rechazo): un doble clic no puede salir dos veces.
    const lock = useRef(false)

    const trimmed = email.trim()
    const malformed = trimmed !== "" && !EMAIL_RE.test(trimmed)
    const changesEmail = trimmed !== "" && trimmed.toLowerCase() !== (signature.signerEmail ?? "").toLowerCase()
    const sendsNewContract = signature.status === "cancelled" || signature.status === "rejected"

    const description = sendsNewContract
        ? "Se envía un contrato nuevo al correo indicado. Si lo dejas como está, va al correo de siempre."
        : changesEmail
            ? "Con un correo distinto, TuFirma anula el documento enviado y manda uno nuevo a ese correo, sin costo. El perfil del huésped no cambia."
            : "Con el mismo correo se le recuerda al huésped que firme el contrato."

    const submit = async () => {
        if (lock.current || malformed) return
        lock.current = true
        setSending(true)
        setEmailError(null)
        setFailure(null)
        try {
            const result = await reservationsService.resendContract(reservationUuid, trimmed === "" ? undefined : trimmed)
            toast.success(result.message ?? "Contrato reenviado.")
            onResent(result.contractSignature)
        } catch (error: unknown) {
            const { status, message } = normalizeApiError(error, "No se pudo reenviar el contrato.")
            const field = fieldErrorMessage(error, "email")
            const code = error && typeof error === "object" ? (error as { code?: unknown }).code : undefined
            if (field) {
                setEmailError(field)
            } else if (code === CONTRACT_NO_SIGNER_EMAIL) {
                setEmailError(message)
            } else if (status === 422) {
                // El estado cambió del lado del backend (ya firmado, reserva
                // terminada, sin saldo…): su texto, y la ficha se relee.
                setFailure(message)
                onStale()
            } else {
                setFailure(message)
            }
        } finally {
            lock.current = false
            setSending(false)
        }
    }

    return (
        <Dialog open onOpenChange={(open) => { if (!open && !sending) onClose() }}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Reenviar contrato</DialogTitle>
                    <DialogDescription>{description}</DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-2">
                    {/* Tras un rechazo el reenvío se cobra; el backend lo dice en
                        `statusMessage`, y se repite acá antes de confirmar. */}
                    {signature.status === "rejected" && signature.statusMessage && (
                        <FeedbackBanner tone="warning" density="compact">{signature.statusMessage}</FeedbackBanner>
                    )}
                    <div className="space-y-1.5">
                        <Label htmlFor="contract-resend-email">Correo de quien firma</Label>
                        <Input
                            id="contract-resend-email"
                            type="email"
                            value={email}
                            onChange={(e) => { setEmail(e.target.value); setEmailError(null) }}
                            placeholder="huesped@correo.com"
                            aria-invalid={malformed || emailError ? true : undefined}
                        />
                        {malformed && <FieldError compact>Ingresa un correo válido.</FieldError>}
                        {!malformed && emailError && <FieldError compact>{emailError}</FieldError>}
                    </div>
                    {failure && (
                        <FeedbackBanner tone="danger" density="compact" mode="dynamic">{failure}</FeedbackBanner>
                    )}
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={onClose} disabled={sending}>Cancelar</Button>
                    <Button onClick={() => void submit()} disabled={malformed} loading={sending} loadingLabel="Reenviando…">
                        Reenviar
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
