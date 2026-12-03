"use client"

import { BookOpen, IdCard, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
import { IconBadge } from "@/components/ui/icon-badge"
import { Overline } from "@/components/ui/overline"

/**
 * Los únicos documentos con los que el huésped puede registrarse. Un huésped
 * intentó registrarse con su licencia de conducción (2026-12-04): no se valida,
 * así que se dice antes de que tome las fotos, no después de un rechazo.
 */
export const ACCEPTED_DOCUMENTS_SUMMARY = "Aceptamos cédula o pasaporte, originales y vigentes."

const ACCEPTED = [
    { icon: IdCard, label: "Cédula", detail: "Foto del frente y del reverso." },
    { icon: BookOpen, label: "Pasaporte", detail: "Solo la página con tu foto y tus datos." },
] as const

const NOT_ACCEPTED = [
    "Licencia de conducción",
    "Carné de estudiante, de trabajo o de salud",
    "Fotocopias o fotos tomadas de una pantalla",
] as const

interface AcceptedDocumentsDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
}

export function AcceptedDocumentsDialog({ open, onOpenChange }: AcceptedDocumentsDialogProps) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Documentos que aceptamos</DialogTitle>
                    <DialogDescription>
                        Ten a mano tu documento original y vigente. Con otro documento no podemos
                        validar tu identidad.
                    </DialogDescription>
                </DialogHeader>

                <section className="space-y-3" aria-labelledby="accepted-documents-yes">
                    <Overline id="accepted-documents-yes">Puedes usar</Overline>
                    <ul className="space-y-3">
                        {ACCEPTED.map((doc) => (
                            <li key={doc.label} className="flex items-start gap-3">
                                <IconBadge icon={doc.icon} tone="success" size="sm" shape="square" />
                                <div>
                                    <p className="text-sm font-semibold text-ink">{doc.label}</p>
                                    <p className="text-xs text-ink-3 mt-0.5">{doc.detail}</p>
                                </div>
                            </li>
                        ))}
                    </ul>
                </section>

                <section className="space-y-3" aria-labelledby="accepted-documents-no">
                    <Overline id="accepted-documents-no">No aceptamos</Overline>
                    <ul className="space-y-2">
                        {NOT_ACCEPTED.map((label) => (
                            <li key={label} className="flex items-center gap-3">
                                <IconBadge icon={X} tone="danger" size="sm" />
                                <p className="text-sm text-ink-2">{label}</p>
                            </li>
                        ))}
                    </ul>
                </section>

                <DialogFooter>
                    <DialogClose asChild>
                        <Button className="w-full sm:w-auto">Entendido</Button>
                    </DialogClose>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
