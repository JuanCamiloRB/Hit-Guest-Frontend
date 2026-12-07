/**
 * Intentos de verificación de identidad de un huésped, para el PM — contrato
 * 2026-11-26 (skill `hitguest-api-contracts` §2c-quater).
 *
 * Dos fuentes con la misma forma:
 * - `latestRejection` en cada huésped de `GET /reservations/{r}/guests`;
 * - `GET /reservations/{r}/guests/{g}/verification/attempts` (`data` + `meta`).
 *
 * Solo lectura del contrato, sin React ni fetch. Todo llega por la red, así
 * que se acota en tiempo de ejecución (skill `untrusted-network-data`):
 * - un `outcome` que no conocemos es `"unknown"`, nunca «aprobado»;
 * - las fotos solo existen con `evidence.status === "retained"` (falla
 *   cerrada: otro estado, aunque traiga URLs, no muestra nada);
 * - los códigos (`code`, `failureReason`, `errorType`) se leen para decidir,
 *   pero ninguna pantalla los muestra: el texto para el PM es `meaning` y
 *   `action`, que el backend ya manda traducidos.
 */

export type AttemptOutcome = "passed" | "in_progress" | "rejected" | "reset" | "unknown"
export type EvidenceStatus = "retained" | "unavailable" | "purged" | "none"
export type EvidenceSide = "front" | "back" | "selfie"

export const EVIDENCE_SIDES: readonly EvidenceSide[] = ["front", "back", "selfie"]

/** Qué significa el motivo y qué hacer. Lista: Didit puede dar varios motivos. */
export interface AttemptExplanation {
    meaning: string | null
    action: string | null
}

/** El detalle del OCR propio (Textract + Rekognition). */
export interface OcrAttemptDetail {
    kind: "ocr"
    documentType: string | null
    /** La etiqueta impresa junto a la que se buscó el número («NÚMERO»). */
    numberLabel: string | null
    /** Escala 0–100 (Rekognition). `0` = sin coincidencia: es un dato. */
    faceSimilarity: number | null
    faceThreshold: number | null
    duplicateOf: "image" | "number" | null
    /** `null` cuando la evidencia se purgó. */
    documentNumber: { read: string | null; registered: string | null } | null
}

export type AttemptDetail =
    | OcrAttemptDetail
    /** Didit: solo sus códigos. No se muestran; las explicaciones ya los traducen. */
    | { kind: "provider"; codes: string[] }
    | { kind: "none" }

export interface AttemptEvidence {
    status: EvidenceStatus
    retainedUntil: string | null
    purgedAt: string | null
    /** Solo con `status: "retained"`; si no, todas `null`. */
    images: Record<EvidenceSide, string | null>
}

export interface VerificationAttempt {
    id: number
    createdAt: string | null
    /** Nombre visible del proveedor («Advanced Verification»). */
    provider: string | null
    method: string | null
    outcome: AttemptOutcome
    /** `null` = el backend no lo dijo. */
    countsAsAttempt: boolean | null
    errorType: string | null
    failureReason: string | null
    /** Lo que se le dijo al huésped en ese intento. */
    guestMessages: string[]
    explanations: AttemptExplanation[]
    detail: AttemptDetail
    evidence: AttemptEvidence
}

/**
 * Rechazo por foto borrosa que NO gastó intento (notas de backend 2026-12-01 y
 * 2026-12-08): el huésped solo tiene que repetir la foto. La verificación queda
 * en `ocr_rejected` / `rejected` igual, así que sin esto el panel lo pintaba
 * como «Verificación con incidencia». Solo con las dos señales explícitas: un
 * `countsAsAttempt` ausente (`null`) no se interpreta como «no contó».
 */
export function isBlurryRetry(attempt: VerificationAttempt | null | undefined): boolean {
    return attempt?.errorType === "DOCUMENT_IMAGE_BLURRY" && attempt.countsAsAttempt === false
}

export interface AttemptsMeta {
    attemptsUsed: number | null
    attemptsRemaining: number | null
    maxAttempts: number | null
    retentionDays: number | null
}

const NO_IMAGES: Record<EvidenceSide, null> = Object.freeze({ front: null, back: null, selfie: null })
const NO_EVIDENCE: AttemptEvidence = Object.freeze({
    status: "none" as const,
    retainedUntil: null,
    purgedAt: null,
    images: NO_IMAGES,
})

const OUTCOMES = new Set<AttemptOutcome>(["passed", "in_progress", "rejected", "reset"])
const EVIDENCE_STATUSES = new Set<EvidenceStatus>(["retained", "unavailable", "purged", "none"])

function asRecord(raw: unknown): Record<string, unknown> | null {
    return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null
}

/** Primer valor presente entre la clave camelCase y su snake_case. */
function pick(record: Record<string, unknown>, camel: string, snake: string): unknown {
    return record[camel] !== undefined ? record[camel] : record[snake]
}

function readText(raw: unknown): string | null {
    if (typeof raw !== "string") return null
    const trimmed = raw.trim()
    return trimmed === "" ? null : trimmed
}

function readNumber(raw: unknown): number | null {
    return typeof raw === "number" && Number.isFinite(raw) ? raw : null
}

function readTexts(raw: unknown, key: string): string[] {
    if (!Array.isArray(raw)) return []
    const out: string[] = []
    for (const item of raw) {
        const text = readText(typeof item === "string" ? item : asRecord(item)?.[key])
        if (text && !out.includes(text)) out.push(text)
    }
    return out
}

function readExplanations(raw: unknown): AttemptExplanation[] {
    if (!Array.isArray(raw)) return []
    const out: AttemptExplanation[] = []
    for (const item of raw) {
        const record = asRecord(item)
        if (!record) continue
        const meaning = readText(record.meaning)
        const action = readText(record.action)
        // Se conserva con cualquiera de los dos: una acción sola sigue siendo útil.
        if (meaning || action) out.push({ meaning, action })
    }
    return out
}

function readDetail(raw: unknown): AttemptDetail {
    const detail = asRecord(raw)
    if (!detail) return { kind: "none" }
    const ocrKeys = ["documentType", "document_type", "documentNumber", "document_number", "faceSimilarity", "face_similarity", "strategy", "numberLabel", "number_label", "duplicateOf", "duplicate_of"]
    if (ocrKeys.some((key) => key in detail)) {
        const number = asRecord(pick(detail, "documentNumber", "document_number"))
        const duplicate = readText(pick(detail, "duplicateOf", "duplicate_of"))
        return {
            kind: "ocr",
            documentType: readText(pick(detail, "documentType", "document_type"))?.toLowerCase() ?? null,
            numberLabel: readText(pick(detail, "numberLabel", "number_label")),
            faceSimilarity: readNumber(pick(detail, "faceSimilarity", "face_similarity")),
            faceThreshold: readNumber(pick(detail, "faceThreshold", "face_threshold")),
            duplicateOf: duplicate === "image" || duplicate === "number" ? duplicate : null,
            documentNumber: number
                ? { read: readText(number.read), registered: readText(number.registered) }
                : null,
        }
    }
    if (Array.isArray(detail.codes)) {
        return { kind: "provider", codes: readTexts(detail.codes, "code") }
    }
    return { kind: "none" }
}

function readEvidence(raw: unknown): AttemptEvidence {
    const evidence = asRecord(raw)
    if (!evidence) return NO_EVIDENCE
    const rawStatus = readText(evidence.status)?.toLowerCase()
    // Estado desconocido = sin evidencia: no se muestran URLs que el contrato no explica.
    const status = rawStatus && EVIDENCE_STATUSES.has(rawStatus as EvidenceStatus) ? (rawStatus as EvidenceStatus) : "none"
    const images = asRecord(evidence.images)
    return {
        status,
        retainedUntil: readText(pick(evidence, "retainedUntil", "retained_until")),
        purgedAt: readText(pick(evidence, "purgedAt", "purged_at")),
        images: status === "retained" && images
            ? { front: readText(images.front), back: readText(images.back), selfie: readText(images.selfie) }
            : NO_IMAGES,
    }
}

/** Entero, también si llega como texto («41»): un cambio de serialización no vacía la lista. */
function readId(raw: unknown): number | null {
    if (typeof raw === "string" && /^\d+$/.test(raw.trim())) return Number(raw.trim())
    return typeof raw === "number" && Number.isInteger(raw) ? raw : null
}

/** Un intento. `null` sin `id` entero: sin él no se puede pedir su evidencia. */
export function readVerificationAttempt(raw: unknown): VerificationAttempt | null {
    const attempt = asRecord(raw)
    const id = readId(attempt?.id)
    if (!attempt || id === null) return null
    const outcome = readText(attempt.outcome)?.toLowerCase()
    const counts = pick(attempt, "countsAsAttempt", "counts_as_attempt")
    return {
        id,
        createdAt: readText(pick(attempt, "createdAt", "created_at")),
        provider: readText(attempt.provider),
        method: readText(attempt.method),
        outcome: outcome && OUTCOMES.has(outcome as AttemptOutcome) ? (outcome as AttemptOutcome) : "unknown",
        countsAsAttempt: typeof counts === "boolean" ? counts : null,
        errorType: readText(pick(attempt, "errorType", "error_type")),
        failureReason: readText(pick(attempt, "failureReason", "failure_reason")),
        guestMessages: readTexts(pick(attempt, "guestMessages", "guest_messages"), "message"),
        explanations: readExplanations(attempt.explanations),
        detail: readDetail(attempt.detail),
        evidence: readEvidence(attempt.evidence),
    }
}

/** `latestRejection` de una fila cruda de huésped del panel. */
export function readLatestRejection(rawGuest: unknown): VerificationAttempt | null {
    const guest = asRecord(rawGuest)
    return guest ? readVerificationAttempt(pick(guest, "latestRejection", "latest_rejection")) : null
}

/** El cuerpo ENTERO de `GET …/verification/attempts` (sin desenvolver). */
export function readAttemptsResponse(raw: unknown): { attempts: VerificationAttempt[]; meta: AttemptsMeta } {
    const body = asRecord(raw)
    const list = Array.isArray(body?.data) ? body.data : []
    const meta = asRecord(body?.meta) ?? {}
    return {
        attempts: list.map(readVerificationAttempt).filter((a): a is VerificationAttempt => a !== null),
        meta: {
            attemptsUsed: readNumber(pick(meta, "attemptsUsed", "attempts_used")),
            attemptsRemaining: readNumber(pick(meta, "attemptsRemaining", "attempts_remaining")),
            maxAttempts: readNumber(pick(meta, "maxAttempts", "max_attempts")),
            retentionDays: readNumber(pick(meta, "retentionDays", "retention_days")),
        },
    }
}

/**
 * Qué pasó con el número del documento. Lo decide el `errorType`, nunca el
 * texto leído (backend 2026-11-30: acepta cualquier texto y compara sin
 * signos). `unreadable` = HIT no encontró un número: error de lectura de HIT,
 * no del huésped.
 */
export type DocumentNumberIssue =
    | { kind: "unreadable"; read: string | null; label: string | null }
    | { kind: "mismatch"; read: string | null; registered: string | null }

export function documentNumberIssue(attempt: VerificationAttempt): DocumentNumberIssue | null {
    if (attempt.detail.kind !== "ocr") return null
    const { documentNumber, numberLabel } = attempt.detail
    if (attempt.errorType === "DOCUMENT_NUMBER_UNREADABLE") {
        return { kind: "unreadable", read: documentNumber?.read ?? null, label: numberLabel }
    }
    if (attempt.errorType === "DOCUMENT_NUMBER_MISMATCH" && documentNumber) {
        return { kind: "mismatch", read: documentNumber.read, registered: documentNumber.registered }
    }
    return null
}

/** Similitud del rostro frente al umbral. Solo con los dos números (0 cuenta). */
export function faceComparison(attempt: VerificationAttempt): { similarity: number; threshold: number } | null {
    if (attempt.detail.kind !== "ocr") return null
    const { faceSimilarity, faceThreshold } = attempt.detail
    return faceSimilarity !== null && faceThreshold !== null ? { similarity: faceSimilarity, threshold: faceThreshold } : null
}

/** Las fotos que de verdad hay, en orden frente, reverso, selfie. */
export function retainedImages(evidence: AttemptEvidence): { side: EvidenceSide; url: string }[] {
    if (evidence.status !== "retained") return []
    return EVIDENCE_SIDES.flatMap((side) => {
        const url = evidence.images[side]
        return url ? [{ side, url }] : []
    })
}
