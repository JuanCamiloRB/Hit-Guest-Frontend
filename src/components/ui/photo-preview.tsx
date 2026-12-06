"use client"

import * as React from "react"
import { Camera } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "./button"
import { FileInput } from "./file-input"
import { Icon } from "./icon"

interface PhotoPreviewProps {
    /** La foto elegida (local: todavía no se subió). */
    file: File
    /** Qué es la foto, para el lector de pantalla («Foto del frente»). */
    alt: string
    /** La foto nueva que eligió con «Tomar otra». */
    onReplace: (file: File) => void
    replaceLabel?: string
    /** Como el atributo nativo del input que abre «Tomar otra». */
    accept?: string
    /** `environment` = cámara trasera (documento), `user` = frontal (selfie). */
    capture?: "user" | "environment"
    disabled?: boolean
    /** Solo layout. */
    className?: string
}

/**
 * La foto que se acaba de tomar, antes de enviarla (nota de backend
 * 2026-12-01, foto borrosa): verla grande le deja al huésped notar si salió
 * movida y repetirla sin gastar un intento. Antes solo se veía el nombre del
 * archivo.
 *
 * «Tomar otra» es un botón real que abre su propio `FileInput` oculto (mismo
 * `accept`/`capture`), enlazado por `aria-controls` como en `UploadZone`: el
 * toque es el gesto que el navegador exige para abrir la cámara, y el input no
 * lleva nombre propio para que no se oigan dos «Tomar otra». El input se vacía tras cada elección para poder repetir la misma
 * foto. La vista previa es una URL `blob:` local que se libera al cambiar la
 * foto o desmontar; sin `URL.createObjectURL` (entornos sin DOM completo) la
 * imagen queda sin `src` sobre el hueco, nunca un error.
 */
function PhotoPreview({
    file,
    alt,
    onReplace,
    replaceLabel = "Tomar otra",
    accept = "image/*",
    capture,
    disabled = false,
    className,
}: PhotoPreviewProps) {
    const inputRef = React.useRef<HTMLInputElement>(null)
    const inputId = `${React.useId()}-photo`
    // La URL `blob:` vive con el nodo de la imagen: se crea al montarlo (o al
    // cambiar la foto) y se libera en la limpieza del ref (React 19). Sin estado
    // ni efecto: no hay un render extra para mostrarla.
    const attachPreview = React.useCallback(
        (node: HTMLImageElement | null) => {
            if (!node || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return
            const objectUrl = URL.createObjectURL(file)
            node.src = objectUrl
            return () => URL.revokeObjectURL(objectUrl)
        },
        [file],
    )

    return (
        <figure
            data-slot="photo-preview"
            className={cn("flex flex-col gap-2 rounded-lg border border-rule bg-card p-2", className)}
        >
            <div data-slot="photo-preview-frame" className="flex h-44 items-center justify-center overflow-hidden rounded-md bg-sunk">
                {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:), no pasa por next/image */}
                <img ref={attachPreview} alt={alt} className="h-full w-full object-contain" />
            </div>
            <figcaption className="flex items-center justify-between gap-2">
                <span data-slot="photo-preview-name" className="min-w-0 truncate text-xs text-ink-3">
                    {file.name}
                </span>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    disabled={disabled}
                    aria-controls={inputId}
                    onClick={() => inputRef.current?.click()}
                >
                    <Icon icon={Camera} />
                    {replaceLabel}
                </Button>
            </figcaption>
            <FileInput
                ref={inputRef}
                id={inputId}
                accept={accept}
                capture={capture}
                disabled={disabled}
                tabIndex={-1}
                onChange={(event) => {
                    const next = event.target.files?.[0]
                    if (next) onReplace(next)
                    // Para que la misma foto se pueda volver a elegir.
                    event.target.value = ""
                }}
            />
        </figure>
    )
}

export { PhotoPreview }
export type { PhotoPreviewProps }
