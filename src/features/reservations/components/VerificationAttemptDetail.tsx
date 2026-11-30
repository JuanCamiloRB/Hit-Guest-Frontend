"use client"

import { Fragment, useState } from "react"
import { Image as ImageIcon } from "lucide-react"
import { DefinitionItem } from "@/components/ui/definition-list"
import { Disclosure } from "@/components/ui/disclosure"
import { Note } from "@/components/ui/note"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
    documentNumberIssue,
    faceComparison,
    retainedImages,
    type EvidenceSide,
    type VerificationAttempt,
} from "../lib/verification-attempts"
import { AuthenticatedImage } from "./AuthenticatedImage"
import { DocumentThumbnail } from "./DocumentThumbnail"
import { formatDateTime } from "./identity-document-meta"

const SIDE_LABEL: Record<EvidenceSide, string> = { front: "Frente", back: "Reverso", selfie: "Selfie" }

/** «42,37»: la similitud llega en 0–100 con hasta 2 decimales (Rekognition). */
const SCORE = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 })

/**
 * El cuerpo de UN intento de verificación (contrato 2026-11-26), sea cual sea su
 * resultado: lo usan la tarjeta del último rechazo y el historial de intentos.
 *
 * Todo el texto del motivo es del backend (`meaning`, `action`, ya traducidos):
 * acá no hay un diccionario propio por código, que sería una segunda verdad. Lo
 * que el front compone es solo el detalle con datos (número, rostro, duplicado,
 * fotos), y ninguna línea muestra un código interno.
 */
export function VerificationAttemptDetail({ attempt }: { attempt: VerificationAttempt }) {
    const numberIssue = documentNumberIssue(attempt)
    const face = faceComparison(attempt)
    const duplicateOf = attempt.detail.kind === "ocr" ? attempt.detail.duplicateOf : null
    const hasFacts = attempt.explanations.length > 0 || numberIssue || face || duplicateOf

    return (
        <div data-slot="verification-attempt-detail" className="space-y-3">
            {hasFacts && (
                <dl className="space-y-2.5">
                    {/* Un `<dl>` solo admite `div > dt/dd`: cada par va suelto, sin otro div. */}
                    {attempt.explanations.map((explanation, index) => (
                        <Fragment key={index}>
                            {explanation.meaning && <DefinitionItem label="Qué significa">{explanation.meaning}</DefinitionItem>}
                            {explanation.action && <DefinitionItem label="Qué hacer">{explanation.action}</DefinitionItem>}
                        </Fragment>
                    ))}

                    {numberIssue?.kind === "unreadable" && (
                        <DefinitionItem label="Número del documento">
                            HIT no encontró un número{numberIssue.label ? <> junto a «{numberIssue.label}»</> : null}.
                            {numberIssue.read && <> Se leyó: <span className="font-medium text-warning">«{numberIssue.read}»</span>.</>}
                            {/* No va en `hint`: ese texto se recorta a una línea. */}
                            <span className="mt-0.5 block text-xs text-ink-3">Es un error de lectura de HIT, no del huésped.</span>
                        </DefinitionItem>
                    )}
                    {numberIssue?.kind === "mismatch" && (
                        <DefinitionItem label="Número del documento">
                            Leído: <span className="font-mono font-medium text-warning">{numberIssue.read ?? "—"}</span>
                            {" · "}
                            Registrado: <span className="font-mono">{numberIssue.registered ?? "—"}</span>
                        </DefinitionItem>
                    )}

                    {face && (
                        <DefinitionItem label="Rostro">
                            Similitud {SCORE.format(face.similarity)} de {SCORE.format(face.threshold)} requerida
                        </DefinitionItem>
                    )}

                    {duplicateOf && (
                        <DefinitionItem label="Documento duplicado">
                            El mismo documento ya está registrado en otro huésped
                            {duplicateOf === "image" ? " (la misma imagen)." : " (el mismo número)."}
                        </DefinitionItem>
                    )}
                </dl>
            )}

            {attempt.guestMessages.length > 0 && (
                <Disclosure variant="inline" title="Mensaje que recibió el huésped">
                    <div className="mt-1.5 space-y-1 text-sm text-ink-2">
                        {attempt.guestMessages.map((message) => <p key={message}>{message}</p>)}
                    </div>
                </Disclosure>
            )}

            <AttemptEvidence attempt={attempt} />
        </div>
    )
}

/**
 * Las fotos del intento según `evidence.status`. Solo `retained` muestra
 * miniaturas, y solo de la URL de la API (`requireApiOrigin`): nunca se
 * descarga una foto de otro origen sin el Bearer. `none` no dice nada: Didit
 * no deja fotos y no hay nada que explicar.
 */
function AttemptEvidence({ attempt }: { attempt: VerificationAttempt }) {
    const [preview, setPreview] = useState<{ url: string; side: EvidenceSide } | null>(null)
    const { evidence } = attempt
    const when = formatDateTime(attempt.createdAt)
    const describe = (side: EvidenceSide) => `${when ? `Intento del ${when}` : "Intento"} — ${SIDE_LABEL[side]}`

    if (evidence.status === "purged") {
        const purgedAt = formatDateTime(evidence.purgedAt)
        return (
            <Note icon={ImageIcon}>
                {purgedAt ? `Las fotos de este intento se eliminaron el ${purgedAt}.` : "Las fotos de este intento ya se eliminaron."}
            </Note>
        )
    }
    if (evidence.status === "unavailable") {
        return <Note icon={ImageIcon}>No se pudieron guardar las fotos de este intento.</Note>
    }

    const images = retainedImages(evidence)
    if (images.length === 0) return null
    const retainedUntil = formatDateTime(evidence.retainedUntil)

    return (
        <div className="space-y-2">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {images.map(({ side, url }) => (
                    <DocumentThumbnail
                        key={side}
                        url={url}
                        label={SIDE_LABEL[side]}
                        alt={describe(side)}
                        requireApiOrigin
                        onClick={() => setPreview({ url, side })}
                    />
                ))}
            </div>
            {retainedUntil && <p className="text-xs text-ink-3">Fotos disponibles hasta el {retainedUntil}.</p>}

            <Dialog open={preview !== null} onOpenChange={(open) => { if (!open) setPreview(null) }}>
                <DialogContent className="sm:max-w-3xl">
                    {preview && (
                        <>
                            <DialogHeader>
                                <DialogTitle>{describe(preview.side)}</DialogTitle>
                                <DialogDescription>
                                    Foto de un intento de verificación. Se guarda solo como evidencia del rechazo.
                                </DialogDescription>
                            </DialogHeader>
                            <AuthenticatedImage
                                src={preview.url}
                                alt={describe(preview.side)}
                                requireApiOrigin
                                className="w-full h-auto max-h-[70vh] object-contain rounded-lg"
                            />
                        </>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    )
}
