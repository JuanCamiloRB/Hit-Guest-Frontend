import { describe, expect, it } from "vitest"
import {
    documentNumberIssue,
    faceComparison,
    isBlurryRetry,
    readAttemptsResponse,
    readLatestRejection,
    readVerificationAttempt,
    retainedImages,
    type VerificationAttempt,
} from "./verification-attempts"

const EVIDENCE_URL = "https://guest.hit.tools/api/v1/reservations/r1/guests/g1/verification/attempts/41/evidence"

/** El intento del documento de backend (§3.2), con el `errorType` corregido (2026-11-30). */
const textract = (over: Record<string, unknown> = {}) => ({
    id: 41,
    createdAt: "2026-11-26T23:56:01Z",
    provider: "AWS Textract",
    method: "document_upload",
    sessionType: null,
    status: "ocr_rejected",
    outcome: "rejected",
    countsAsAttempt: true,
    errorType: "DOCUMENT_NUMBER_UNREADABLE",
    failureReason: "document_image_quality",
    guestMessages: [{ code: "document_number_unreadable", message: "No pudimos leer el número que aparece junto a «NÚMERO»." }],
    explanations: [{
        code: "document_number_unreadable",
        meaning: "HIT no encontró un número en el documento.",
        action: "Es un error de lectura de HIT: contacta a soporte.",
    }],
    detail: {
        documentType: "CC", strategy: "forms", failedFields: [],
        numberLabel: "NUMERO", numberSource: "above", layoutCorrected: true,
        faceSimilarity: null, faceThreshold: null, duplicateOf: null,
        documentNumber: { read: "CÉDULA DE CIUDADANÍA", registered: "1143877919" },
    },
    evidence: {
        status: "retained",
        retainedUntil: "2026-12-26T23:56:01Z",
        purgedAt: null,
        images: { front: `${EVIDENCE_URL}/front`, back: `${EVIDENCE_URL}/back`, selfie: null },
    },
    ...over,
})

/** El rechazo de Didit tal como llegó de guest.hit.tools el 2026-11-30. */
const didit = {
    id: 7,
    createdAt: "2026-11-20T15:00:00Z",
    provider: "Advanced Verification",
    method: "session",
    sessionType: "kyc",
    status: "in_review",
    outcome: "rejected",
    countsAsAttempt: true,
    errorType: null,
    failureReason: "document_not_approved",
    guestMessages: [{ code: "document_not_approved", message: "No pudimos validar tu documento." }],
    explanations: [{ code: "document_not_approved", meaning: "El proveedor no aprobó el documento.", action: "Pide al huésped repetir con el documento vigente." }],
    detail: { codes: ["DOCUMENT_NOT_APPROVED"] },
    evidence: { status: "none", retainedUntil: null, purgedAt: null, images: { front: null, back: null, selfie: null } },
}

describe("isBlurryRetry — foto borrosa que no gastó intento", () => {
    const base = { id: 1, createdAt: null, provider: null, method: null, outcome: "rejected", guestMessages: [], explanations: [], failureReason: null } as unknown as VerificationAttempt
    it("solo con las dos señales explícitas", () => {
        expect(isBlurryRetry({ ...base, errorType: "DOCUMENT_IMAGE_BLURRY", countsAsAttempt: false })).toBe(true)
        expect(isBlurryRetry({ ...base, errorType: "DOCUMENT_IMAGE_BLURRY", countsAsAttempt: null })).toBe(false)
        expect(isBlurryRetry({ ...base, errorType: "DOCUMENT_IMAGE_BLURRY", countsAsAttempt: true })).toBe(false)
        expect(isBlurryRetry({ ...base, errorType: "LOW_QUALITY_IMAGE", countsAsAttempt: false })).toBe(false)
        expect(isBlurryRetry(null)).toBe(false)
        expect(isBlurryRetry(undefined)).toBe(false)
    })
})

describe("readVerificationAttempt", () => {
    it("lee un rechazo de Textract completo", () => {
        const attempt = readVerificationAttempt(textract())!
        expect(attempt).toMatchObject({
            id: 41, provider: "AWS Textract", outcome: "rejected", countsAsAttempt: true,
            errorType: "DOCUMENT_NUMBER_UNREADABLE",
            guestMessages: ["No pudimos leer el número que aparece junto a «NÚMERO»."],
            explanations: [{ meaning: "HIT no encontró un número en el documento.", action: "Es un error de lectura de HIT: contacta a soporte." }],
        })
        expect(attempt.detail).toMatchObject({ kind: "ocr", documentType: "cc", numberLabel: "NUMERO" })
        expect(retainedImages(attempt.evidence)).toEqual([
            { side: "front", url: `${EVIDENCE_URL}/front` },
            { side: "back", url: `${EVIDENCE_URL}/back` },
        ])
    })

    it("lee el rechazo de Didit: solo códigos y sin fotos", () => {
        const attempt = readVerificationAttempt(didit)!
        expect(attempt.detail).toEqual({ kind: "provider", codes: ["DOCUMENT_NOT_APPROVED"] })
        expect(attempt.evidence.status).toBe("none")
        expect(retainedImages(attempt.evidence)).toEqual([])
        expect(documentNumberIssue(attempt)).toBeNull()
        expect(faceComparison(attempt)).toBeNull()
    })

    it("un `outcome` que no conocemos es `unknown`, nunca aprobado", () => {
        expect(readVerificationAttempt(textract({ outcome: "approved_by_magic" }))!.outcome).toBe("unknown")
        expect(readVerificationAttempt(textract({ outcome: undefined }))!.outcome).toBe("unknown")
    })

    it("fotos solo con `retained`: otro estado, aunque traiga URLs, no muestra nada", () => {
        for (const status of ["purged", "unavailable", "none", "algo_nuevo", undefined]) {
            const attempt = readVerificationAttempt(textract({
                evidence: { status, images: { front: `${EVIDENCE_URL}/front`, back: null, selfie: null } },
            }))!
            expect(retainedImages(attempt.evidence)).toEqual([])
            // La lectura misma las vacía: quien lea `images` directo tampoco las ve.
            expect(attempt.evidence.images).toEqual({ front: null, back: null, selfie: null })
        }
        expect(readVerificationAttempt(textract({ evidence: { status: "algo_nuevo" } }))!.evidence.status).toBe("none")
    })

    it("una URL que no es texto no cuenta como foto", () => {
        const attempt = readVerificationAttempt(textract({
            evidence: { status: "retained", images: { front: 42, back: { url: "x" }, selfie: "  " } },
        }))!
        expect(retainedImages(attempt.evidence)).toEqual([])
    })

    it("purgada: conserva la fecha y no hay número leído", () => {
        const attempt = readVerificationAttempt(textract({
            errorType: "DOCUMENT_NUMBER_MISMATCH",
            detail: { ...textract().detail, documentNumber: null },
            evidence: { status: "purged", retainedUntil: null, purgedAt: "2026-12-26T23:56:01Z", images: null },
        }))!
        expect(attempt.evidence).toMatchObject({ status: "purged", purgedAt: "2026-12-26T23:56:01Z" })
        expect(documentNumberIssue(attempt)).toBeNull()
    })

    it("una explicación se conserva con `meaning` o con `action`; vacía, no", () => {
        const attempt = readVerificationAttempt(textract({
            explanations: [{ code: "a", action: "Contacta a soporte." }, { code: "b", meaning: "", action: " " }, { code: "c", meaning: "Qué pasó." }, "x"],
        }))!
        expect(attempt.explanations).toEqual([
            { meaning: null, action: "Contacta a soporte." },
            { meaning: "Qué pasó.", action: null },
        ])
    })

    it("sin `id` entero no hay intento; un entero en texto sí cuenta", () => {
        expect(readVerificationAttempt({ ...textract(), id: "41" })?.id).toBe(41)
        expect(readVerificationAttempt({ ...textract(), id: "abc" })).toBeNull()
        expect(readVerificationAttempt({ ...textract(), id: 4.5 })).toBeNull()
        expect(readVerificationAttempt(null)).toBeNull()
        expect(readVerificationAttempt([textract()])).toBeNull()
    })

    it("lee snake_case", () => {
        const attempt = readVerificationAttempt({
            id: 3, created_at: "2026-11-26T10:00:00Z", outcome: "reset", counts_as_attempt: false,
            error_type: "FACE_MISMATCH", guest_messages: ["Tómate otra selfie."],
            detail: { document_type: "passport", face_similarity: 0, face_threshold: 60 },
            evidence: { status: "retained", retained_until: "2026-12-26T10:00:00Z", images: { selfie: `${EVIDENCE_URL}/selfie` } },
        })!
        expect(attempt).toMatchObject({ createdAt: "2026-11-26T10:00:00Z", outcome: "reset", countsAsAttempt: false, guestMessages: ["Tómate otra selfie."] })
        expect(faceComparison(attempt)).toEqual({ similarity: 0, threshold: 60 })
        expect(retainedImages(attempt.evidence)).toEqual([{ side: "selfie", url: `${EVIDENCE_URL}/selfie` }])
    })
})

describe("número del documento: lo decide el errorType, nunca el texto leído", () => {
    it("UNREADABLE: HIT no encontró un número, con lo que se leyó y la etiqueta", () => {
        expect(documentNumberIssue(readVerificationAttempt(textract())!)).toEqual({
            kind: "unreadable", read: "CÉDULA DE CIUDADANÍA", label: "NUMERO",
        })
    })

    it("MISMATCH: leído frente a registrado, aunque lo leído traiga signos", () => {
        const attempt = readVerificationAttempt(textract({
            errorType: "DOCUMENT_NUMBER_MISMATCH",
            detail: { ...textract().detail, documentNumber: { read: "1.143.877.910", registered: "1143877919" } },
        }))!
        expect(documentNumberIssue(attempt)).toEqual({ kind: "mismatch", read: "1.143.877.910", registered: "1143877919" })
    })

    it("otro errorType no habla del número aunque `documentNumber` venga", () => {
        expect(documentNumberIssue(readVerificationAttempt(textract({ errorType: "LOW_QUALITY_IMAGE" }))!)).toBeNull()
    })
})

describe("rostro", () => {
    it("FACE_MISMATCH con 0 es un dato (sin coincidencia)", () => {
        const attempt = readVerificationAttempt(textract({
            errorType: "FACE_MISMATCH", detail: { ...textract().detail, faceSimilarity: 0, faceThreshold: 60 },
        }))!
        expect(faceComparison(attempt)).toEqual({ similarity: 0, threshold: 60 })
    })

    it("NO_FACE_DETECTED llega en null: no hay comparación", () => {
        expect(faceComparison(readVerificationAttempt(textract({ errorType: "NO_FACE_DETECTED" }))!)).toBeNull()
    })
})

describe("readLatestRejection y readAttemptsResponse", () => {
    it("latestRejection de la fila del huésped; null cuando no vino", () => {
        expect(readLatestRejection({ uuid: "g1", latestRejection: didit })?.id).toBe(7)
        expect(readLatestRejection({ uuid: "g1", latest_rejection: didit })?.id).toBe(7)
        expect(readLatestRejection({ uuid: "g1", latestRejection: null })).toBeNull()
        expect(readLatestRejection({ uuid: "g1" })).toBeNull()
    })

    it("la lista conserva el orden del backend y descarta lo ilegible; `meta` tal cual", () => {
        const out = readAttemptsResponse({
            data: [didit, { id: "x" }, textract()],
            meta: { attemptsUsed: 1, attemptsRemaining: 2, maxAttempts: 3, retentionDays: 30 },
        })
        expect(out.attempts.map((a) => a.id)).toEqual([7, 41])
        expect(out.meta).toEqual({ attemptsUsed: 1, attemptsRemaining: 2, maxAttempts: 3, retentionDays: 30 })
    })

    it("sin `meta` no inventa números", () => {
        expect(readAttemptsResponse({ data: [] })).toEqual({
            attempts: [],
            meta: { attemptsUsed: null, attemptsRemaining: null, maxAttempts: null, retentionDays: null },
        })
        expect(readAttemptsResponse(null).attempts).toEqual([])
    })
})
