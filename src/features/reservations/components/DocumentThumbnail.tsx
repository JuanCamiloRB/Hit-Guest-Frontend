"use client"

import { UnstyledButton } from "@/components/ui/unstyled-button"
import { AuthenticatedImage } from "./AuthenticatedImage"

/**
 * Miniatura de una foto de identidad que abre la vista ampliada: el documento
 * del huésped (`GuestDocumentsCard`) y la evidencia de un intento de
 * verificación (`VerificationAttemptDetail`). Vivía dentro de la tarjeta; se
 * sacó cuando la evidencia la necesitó (Regla 1 del manual de marca).
 *
 * `label` es la etiqueta visible («Frente»); `alt` describe la foto para el
 * lector y nunca lleva el número del documento.
 */
export function DocumentThumbnail({
    url,
    label,
    alt = label,
    requireApiOrigin = false,
    onClick,
}: {
    url: string
    label: string
    alt?: string
    /** Ver `AuthenticatedImage.requireApiOrigin`. */
    requireApiOrigin?: boolean
    onClick: () => void
}) {
    return (
        <UnstyledButton
            onClick={onClick}
            aria-label={`Ampliar: ${alt}`}
            className="group relative aspect-3/2 overflow-hidden rounded-lg border border-rule bg-sunk transition-colors hover:border-primary/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
            <AuthenticatedImage
                src={url}
                alt={alt}
                requireApiOrigin={requireApiOrigin}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
            />
            <div className="absolute inset-0 bg-transparent group-hover:bg-black/10 transition-colors" />
            <span className="absolute bottom-1.5 left-2 text-xs font-bold text-white bg-black/50 px-1.5 py-0.5 rounded-xs">
                {label}
            </span>
        </UnstyledButton>
    )
}
