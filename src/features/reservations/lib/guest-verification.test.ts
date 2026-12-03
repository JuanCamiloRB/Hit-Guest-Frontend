import { describe, it, expect } from "vitest"
import {
    EMPTY_VERIFICATION_SIGNALS,
    readGuestVerificationSignals,
    readIdentityWaiver,
    resolveGuestVerificationActions,
    waiverReasonError,
    type GuestVerificationSignals,
    type IdentityWaiver,
    describeVerificationWait,
    guestNoticeFeedback,
    readGuestNotice,
} from "./guest-verification"

/**
 * Los escenarios del `describe` del árbol replican la tabla de QA del contrato
 * 2026-09-08/15 (§8): cada caso cita su número.
 */

const waiver: IdentityWaiver = {
    uuid: "01a08214-x",
    reason: "Documento ilegible para ambos proveedores; identidad confirmada en persona.",
    grantedAt: "2026-09-08T20:14:33.000000Z",
    grantedBy: "Ricardo Lombana",
}

function signals(over: Partial<GuestVerificationSignals> = {}): GuestVerificationSignals {
    return { ...EMPTY_VERIFICATION_SIGNALS, reported: true, ...over }
}

describe("readIdentityWaiver", () => {
    it("lee el bloque del contrato y conserva reason null (caso normal de staff, QA 9)", () => {
        const parsed = readIdentityWaiver({
            identityWaiver: { uuid: "w-1", status: "active", reason: null, grantedAt: "2026-09-08T20:14:33Z", grantedBy: "Dueño" },
        })
        expect(parsed).toEqual({ uuid: "w-1", reason: null, grantedAt: "2026-09-08T20:14:33Z", grantedBy: "Dueño" })
    })

    it("null cuando no hay exoneración — y también con backend anterior sin la clave", () => {
        expect(readIdentityWaiver({ identityWaiver: null })).toBeNull()
        expect(readIdentityWaiver({})).toBeNull()
        expect(readIdentityWaiver(undefined)).toBeNull()
    })

    it("un bloque sin uuid no es una exoneración utilizable", () => {
        expect(readIdentityWaiver({ identityWaiver: { reason: "x" } })).toBeNull()
    })
})

describe("readGuestVerificationSignals", () => {
    it("sin bloque `verification` reporta reported: false (backend anterior)", () => {
        expect(readGuestVerificationSignals({})).toEqual(EMPTY_VERIFICATION_SIGNALS)
        expect(readGuestVerificationSignals(undefined)).toEqual(EMPTY_VERIFICATION_SIGNALS)
    })

    it("lee el shape del contrato (§4.3, el mismo del portal)", () => {
        expect(readGuestVerificationSignals({
            verification: {
                status: "rejected",
                currentStep: "rejected",
                isStale: false,
                canRetry: false,
                attemptsRemaining: 0,
                failureReason: "document_unreadable",
            },
        })).toEqual({
            reported: true,
            status: "rejected",
            currentStep: "rejected",
            isStale: false,
            canRetry: false,
            attemptsRemaining: 0,
            failureReason: "document_unreadable",
            startedAt: null,
        })
    })

    it("canRetry no booleano queda en null: exonerar exigirá el false explícito", () => {
        const parsed = readGuestVerificationSignals({
            verification: { status: "rejected", canRetry: "no" },
        })
        expect(parsed.canRetry).toBeNull()
    })
})

describe("resolveGuestVerificationActions — árbol §5", () => {
    it("completado: nada que hacer, ni siquiera revocar (QA 8: la acción se oculta)", () => {
        expect(resolveGuestVerificationActions({
            isCompleted: true,
            waiver,
            signals: signals({ status: "rejected", canRetry: false }),
            isOwner: true,
        })).toEqual({ showReset: false, showWaive: false, showRevoke: false })
    })

    it("exoneración activa: solo Revocar, y solo para el dueño", () => {
        expect(resolveGuestVerificationActions({
            isCompleted: false, waiver, signals: signals({ status: "waived" }), isOwner: true,
        })).toEqual({ showReset: false, showWaive: false, showRevoke: true })
        expect(resolveGuestVerificationActions({
            isCompleted: false, waiver, signals: signals({ status: "waived" }), isOwner: false,
        })).toEqual({ showReset: false, showWaive: false, showRevoke: false })
    })

    it("pending + isStale (webhook perdido): Reiniciar, para cualquiera (QA 2)", () => {
        expect(resolveGuestVerificationActions({
            isCompleted: false,
            waiver: null,
            signals: signals({ status: "pending", isStale: true }),
            isOwner: false,
        })).toEqual({ showReset: true, showWaive: false, showRevoke: false })
    })

    it("pending SIN isStale es espera legítima: nada", () => {
        expect(resolveGuestVerificationActions({
            isCompleted: false,
            waiver: null,
            signals: signals({ status: "pending", isStale: false }),
            isOwner: true,
        })).toEqual({ showReset: false, showWaive: false, showRevoke: false })
    })

    it("rechazado sin intentos: Reiniciar y, solo el dueño, Exonerar — EL caso del contrato (QA 1/4)", () => {
        const rejected = signals({ status: "rejected", currentStep: "rejected", canRetry: false, attemptsRemaining: 0 })
        expect(resolveGuestVerificationActions({
            isCompleted: false, waiver: null, signals: rejected, isOwner: true,
        })).toEqual({ showReset: true, showWaive: true, showRevoke: false })
        // QA 4: staff nunca ve Exonerar (el 403 no debería poder ocurrir desde la UI).
        expect(resolveGuestVerificationActions({
            isCompleted: false, waiver: null, signals: rejected, isOwner: false,
        })).toEqual({ showReset: true, showWaive: false, showRevoke: false })
    })

    it("rechazado con canRetry true: Reiniciar opcional, sin Exonerar (el huésped puede solo)", () => {
        expect(resolveGuestVerificationActions({
            isCompleted: false,
            waiver: null,
            signals: signals({ status: "rejected", currentStep: "rejected", canRetry: true }),
            isOwner: true,
        })).toEqual({ showReset: true, showWaive: false, showRevoke: false })
    })

    it("canRetry ausente en un rechazo: Exonerar NO se ofrece (fail-closed)", () => {
        expect(resolveGuestVerificationActions({
            isCompleted: false,
            waiver: null,
            signals: signals({ status: "rejected", currentStep: "rejected", canRetry: null }),
            isOwner: true,
        })).toEqual({ showReset: true, showWaive: false, showRevoke: false })
    })

    it("in_review/abandoned llegan con currentStep rejected y entran a la familia de rechazo", () => {
        expect(resolveGuestVerificationActions({
            isCompleted: false,
            waiver: null,
            signals: signals({ status: "abandoned", currentStep: "rejected", canRetry: false }),
            isOwner: true,
        })).toEqual({ showReset: true, showWaive: true, showRevoke: false })
    })

    it("aprobado o exonerado sin bloque waiver: nada que desatascar", () => {
        for (const status of ["approved", "verified", "completed", "waived"]) {
            expect(resolveGuestVerificationActions({
                isCompleted: false, waiver: null, signals: signals({ status }), isOwner: true,
            })).toEqual({ showReset: false, showWaive: false, showRevoke: false })
        }
    })

    it("backend anterior (sin bloque verification): sin acciones — los endpoints tampoco existirían", () => {
        expect(resolveGuestVerificationActions({
            isCompleted: false,
            waiver: null,
            signals: EMPTY_VERIFICATION_SIGNALS,
            isOwner: true,
        })).toEqual({ showReset: false, showWaive: false, showRevoke: false })
    })
})

describe("waiverReasonError — la regla del backend, validada en cliente (QA 5)", () => {
    it("rechaza corto, solo espacios y de más de 1000; acepta el válido", () => {
        expect(waiverReasonError("abc")).not.toBeNull()
        expect(waiverReasonError("            ")).not.toBeNull()
        expect(waiverReasonError("a".repeat(1001))).not.toBeNull()
        expect(waiverReasonError("Documento ilegible; identidad confirmada en persona.")).toBeNull()
    })
})

describe("describeVerificationWait — por qué no hay botón mientras se espera", () => {
    const base = { reported: true, currentStep: "verification", isStale: false, canRetry: null, attemptsRemaining: null, failureReason: null }

    it("una espera en curso explica que el reinicio depende de que el backend la dé por vencida, con la hora de inicio", () => {
        const text = describeVerificationWait({ ...base, status: "pending", startedAt: "2026-10-09T15:42:00Z" })
        expect(text).toMatch(/Esperando la respuesta del proveedor desde las \d{2}:\d{2}/)
        expect(text).toMatch(/Reiniciar verificación/)
        // El plazo lo pone el backend: acá no se nombra ningún número de minutos.
        expect(text).not.toMatch(/\d+ minutos/)
    })

    it("sin hora de inicio no inventa una", () => {
        expect(describeVerificationWait({ ...base, status: "in_progress", startedAt: null })).toMatch(/^Esperando la respuesta del proveedor\. /)
    })

    it("no habla cuando ya hay botón (stale), en un estado terminal, o sin bloque del backend", () => {
        expect(describeVerificationWait({ ...base, status: "pending", isStale: true })).toBeNull()
        expect(describeVerificationWait({ ...base, status: "approved" })).toBeNull()
        expect(describeVerificationWait({ ...base, reported: false, status: null })).toBeNull()
    })
})

describe("aviso al huésped destrabado (nota de backend 2026-12-01)", () => {
    it("lee los campos en la raíz o dentro de data, y nada si el backend no los manda", () => {
        expect(readGuestNotice({ guestNoticeQueued: true, guestNoticeSkipReason: null }))
            .toEqual({ queued: true, skipReason: null })
        expect(readGuestNotice({ message: "ok", data: { guestNoticeQueued: false, guestNoticeSkipReason: "NO_GUEST_CONTACT" } }))
            .toEqual({ queued: false, skipReason: "NO_GUEST_CONTACT" })
        expect(readGuestNotice({ data: { retiredAttempts: 1, attemptsRemaining: 3 } })).toBeNull()
        expect(readGuestNotice({ guestNoticeQueued: "true" })).toBeNull()
        expect(readGuestNotice(null)).toBeNull()
    })

    it("dice al PM qué pasó con el aviso, motivo por motivo", () => {
        const notSent = (skipReason: string) => guestNoticeFeedback({ queued: false, skipReason })
        expect(guestNoticeFeedback({ queued: true, skipReason: null }))
            .toEqual({ tone: "success", message: "Le avisamos al huésped que ya puede continuar." })
        for (const reason of ["NO_GUEST_CONTACT", "CHANNEL_UNAVAILABLE", "NOTICE_FAILED"]) {
            expect(notSent(reason)).toEqual({
                tone: "warning",
                message: "No pudimos avisarle al huésped. Avísale tú que ya puede continuar.",
            })
        }
        expect(notSent("OTA_CHANNEL_OFF")?.message).toMatch(/canal .* está apagado/)
        expect(notSent("WHATSAPP_CHANNEL_OFF")?.message).toMatch(/canal .* está apagado/)
        expect(notSent("LINK_DELIVERY_NOT_CONFIGURED")?.message).toMatch(/no tiene «Check-in Link Delivery»/)
    })

    it("calla lo que la ficha ya muestra o no aplica, y sin datos no promete nada", () => {
        for (const reason of ["PROPERTY_INACTIVE", "LISTING_INACTIVE", "CHECKIN_NOT_ALLOWED"]) {
            expect(guestNoticeFeedback({ queued: false, skipReason: reason })).toBeNull()
        }
        expect(guestNoticeFeedback(null)).toBeNull()
    })

    it("un motivo desconocido o ausente falla cerrado: nunca dice que avisó", () => {
        expect(guestNoticeFeedback({ queued: false, skipReason: "ALGO_NUEVO" })?.tone).toBe("warning")
        expect(guestNoticeFeedback({ queued: false, skipReason: null })?.tone).toBe("warning")
    })
})
