/**
 * Copy de los fallos de verificación, indexado por el `failureReason` del
 * contrato 2026-09-02 (in_review reintentable). El backend emite códigos
 * estables; el texto es nuestro — misma división que `identity-document-meta`.
 *
 * Cubre TAMBIÉN los motivos legacy (`ocr_rejected`, `fail`, `expired`,
 * `rejected`) que el reconciliador sigue produciendo con un backend anterior:
 * un solo diccionario, no dos mundos de mensajes.
 */

const FAILURE_COPY: Record<string, string> = {
    // Códigos del contrato nuevo (§7 del documento de backend, 2026-09-02).
    document_image_quality:
        "La foto de tu documento salió borrosa o mal iluminada. Vuelve a intentarlo apoyando el "
        + "documento sobre una superficie plana, con buena luz y sin reflejos.",
    face_match_not_computed:
        "No pudimos comparar tu rostro con la foto del documento. Asegúrate de que la foto del "
        + "documento muestre la cara completa y sin brillos.",
    face_match_failed:
        "La selfie no coincide con la foto de tu documento. Tómate una nueva selfie de frente, "
        + "con buena luz y sin gafas ni gorra.",
    document_not_approved:
        "No pudimos validar tu documento. Verifica que sea un documento vigente y que se vea "
        + "completo en la foto.",
    // Contrato 2026-11-26: el vencido del OCR propio llega con el mismo código
    // que Didit (antes `document_not_approved`).
    document_expired:
        "Tu documento está vencido. Usa un documento de identidad vigente o contacta al anfitrión.",
    manual_review:
        "No pudimos completar tu verificación automáticamente. Por favor repite el proceso.",
    // Rechazos de la subida OCR con el vocabulario de Didit (contrato 2026-10-03).
    document_number_mismatch:
        "El número del documento no coincide con el que registraste. Contacta al anfitrión si necesitas ayuda.",
    duplicate_document:
        "Este documento ya está registrado para otro huésped de la reserva. Contacta al anfitrión.",
    service_unavailable:
        "El servicio de verificación no respondió. Intenta de nuevo en un momento; este intento no se descontó.",
    // Motivos legacy del reconciliador (backend anterior o rechazo de OCR).
    ocr_rejected: "No pudimos leer bien tu documento. Intenta de nuevo con fotos más claras y buena luz.",
    expired: "Tu documento está vencido.",
    fail: "La verificación no pudo completarse. Intenta de nuevo.",
}

/**
 * Mensaje del fallo. Un código que no conocemos (el catálogo del backend puede
 * crecer) cae al genérico según si hay reintento — nunca se muestra el código
 * crudo al huésped.
 */
export function describeVerificationFailure(
    failureReason: string | undefined,
    retryable: boolean,
): string {
    const known = failureReason ? FAILURE_COPY[failureReason] : undefined
    if (known) return known
    return retryable
        ? "No completaste la verificación. Vuelve a intentarlo."
        : "La verificación fue rechazada. Contacta al anfitrión si necesitas ayuda."
}

/**
 * Aviso de intentos restantes. Solo cuando el margen ya aprieta (≤ 2, regla del
 * documento de backend) y aún queda alguno — con 0 el backend manda
 * `canRetry: false` y el aviso sobraría junto al fallo definitivo. El máximo lo
 * define el backend: acá nunca se nombra el 3.
 */
export function attemptsRemainingNotice(attemptsRemaining: number | undefined): string | null {
    if (attemptsRemaining === undefined || attemptsRemaining <= 0 || attemptsRemaining > 2) return null
    return attemptsRemaining === 1
        ? "Te queda 1 intento."
        : `Te quedan ${attemptsRemaining} intentos.`
}

/** Tipos de documento para los que el backend sugiere el pasaporte (contrato 2026-11-29 §4.1). */
const PASSPORT_SUGGESTION_DOCUMENTS = new Set(["cc", "ti"])
const PASSPORT_SUGGESTION_MIN_QUALITY_REJECTIONS = 2

export const PASSPORT_SUGGESTION_MESSAGE =
    "Si tienes pasaporte, úsalo: suele leerse mejor que la cédula o la tarjeta de identidad."

/**
 * Regla del portal (contrato 2026-11-29 §4.1): cédula o tarjeta de identidad
 * con 2 o más rechazos por calidad de la foto → sugerir el pasaporte. Sin el
 * tipo, sin la cifra o sin reintento no se sugiere: el conteo lo lleva el
 * backend y el portal no guarda historial.
 */
export function shouldSuggestPassport(input: {
    documentSlug: string | null
    qualityRejections: number | undefined
    canRetry: boolean
}): boolean {
    return input.canRetry
        && input.documentSlug !== null
        && PASSPORT_SUGGESTION_DOCUMENTS.has(input.documentSlug)
        && input.qualityRejections !== undefined
        && input.qualityRejections >= PASSPORT_SUGGESTION_MIN_QUALITY_REJECTIONS
}
