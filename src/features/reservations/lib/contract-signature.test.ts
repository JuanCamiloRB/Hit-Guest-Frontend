import { afterEach, describe, expect, it, vi } from "vitest"
import { apiClient } from "@/lib/api-client"
import { readContractSignature, readStatusReason } from "./contract-signature"
import { reservationsService } from "../services/reservations-service"

describe("readContractSignature (nota backend 2026-12-20)", () => {
    it("lee el bloque completo en camelCase", () => {
        expect(readContractSignature({
            provider: "tufirma",
            status: "pending",
            statusMessage: " Esperando la firma del huésped. ",
            requestedAt: "2026-12-20T10:00:00Z",
            signedAt: null,
            cancelledAt: null,
            remindersSent: 2,
            lastReminderAt: "2026-12-21T10:00:00Z",
            nextReminderAt: "2026-12-22T10:00:00Z",
            pmNotifiedAt: "2026-12-21T11:00:00Z",
            signerEmail: "ana@example.com",
            canResend: true,
            resendBlockedMessage: null,
        })).toEqual({
            provider: "tufirma",
            status: "pending",
            statusMessage: "Esperando la firma del huésped.",
            requestedAt: "2026-12-20T10:00:00Z",
            signedAt: null,
            cancelledAt: null,
            remindersSent: 2,
            lastReminderAt: "2026-12-21T10:00:00Z",
            nextReminderAt: "2026-12-22T10:00:00Z",
            pmNotifiedAt: "2026-12-21T11:00:00Z",
            signerEmail: "ana@example.com",
            canResend: true,
            resendBlockedMessage: null,
        })
    })

    it("tolera snake_case y no acepta valores desconocidos", () => {
        const block = readContractSignature({
            provider: "docusign", status: "expired", status_message: "x", signer_email: "a@b.co",
            reminders_sent: "3", can_resend: "true", resend_blocked_message: "  Espera 5 minutos.  ",
        })
        expect(block).toMatchObject({
            provider: null, status: null, statusMessage: "x", signerEmail: "a@b.co",
            remindersSent: 3, canResend: false, resendBlockedMessage: "Espera 5 minutos.",
        })
    })

    it("sin contrato o con algo que no es un objeto: null", () => {
        expect(readContractSignature(null)).toBeNull()
        expect(readContractSignature(undefined)).toBeNull()
        expect(readContractSignature("pending")).toBeNull()
        expect(readContractSignature([])).toBeNull()
    })
})

describe("readStatusReason", () => {
    it("necesita un message legible", () => {
        expect(readStatusReason({ code: "signature_pending", message: "El huésped principal no firmó el contrato antes de la salida." }))
            .toEqual({ code: "signature_pending", message: "El huésped principal no firmó el contrato antes de la salida." })
        expect(readStatusReason({ code: "signature_pending", message: " " })).toBeNull()
        expect(readStatusReason({ code: "x" })).toBeNull()
        expect(readStatusReason(null)).toBeNull()
    })
})

describe("reservationsService.resendContract", () => {
    afterEach(() => vi.restoreAllMocks())

    it("sin correo manda un cuerpo vacío; con correo, solo el correo; lee el bloque del 200", async () => {
        const post = vi.spyOn(apiClient, "post").mockResolvedValue({
            message: "Le recordamos al huésped que firme.",
            contractSignature: { provider: "tufirma", status: "pending", remindersSent: 1, canResend: false },
        })

        const result = await reservationsService.resendContract("r 1")
        expect(post).toHaveBeenLastCalledWith(expect.stringMatching(/\/reservations\/r%201\/contract\/resend$/), {}, { unwrapData: false })
        expect(result.message).toBe("Le recordamos al huésped que firme.")
        expect(result.contractSignature).toMatchObject({ status: "pending", remindersSent: 1, canResend: false })

        await reservationsService.resendContract("r1", "nuevo@example.com")
        expect(post).toHaveBeenLastCalledWith(expect.any(String), { email: "nuevo@example.com" }, { unwrapData: false })
    })
})
