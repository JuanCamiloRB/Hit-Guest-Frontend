/**
 * Captura de documento sin verificación — contrato 2026-09-27 §2.2.
 *
 * `DOCUMENT_NOT_DETECTED` señala en `failedFields` QUÉ LADO no muestra un
 * documento (`front` / `back`). Solo se limpia el lado señalado: obligar a
 * repetir las dos fotos por una sola mala es fricción que el contrato no pide.
 * La forma de `failedFields` ya llega unificada desde el servicio
 * (`normalizeFailedFields`), así que acá solo se leen los lados.
 *
 * La foto borrosa (`DOCUMENT_IMAGE_BLURRY`, nota de backend 2026-12-01) nombra
 * el lado como el campo del multipart: `front_image` / `back_image`. Se leen
 * igual.
 */

import type { CheckinFailedField } from "./checkin-error"

export type DocumentSide = "front" | "back"

export function readFailedSides(failedFields: readonly CheckinFailedField[] | undefined): DocumentSide[] {
    const sides = new Set<DocumentSide>()
    for (const { field } of failedFields ?? []) {
        if (field === "front" || field === "front_image") sides.add("front")
        else if (field === "back" || field === "back_image") sides.add("back")
    }
    return [...sides]
}

const SIDE_LABEL: Record<DocumentSide, string> = { front: "del frente", back: "del reverso" }

export function describeUndetectedSides(sides: DocumentSide[]): string {
    const where = sides.length === 1 ? ` ${SIDE_LABEL[sides[0]]}` : ""
    return `No detectamos un documento en la foto${where}. Toma otra con el documento completo y bien iluminado.`
}
