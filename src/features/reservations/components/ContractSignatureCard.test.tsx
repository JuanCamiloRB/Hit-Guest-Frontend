import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "@/types/api"
import type { ContractSignature } from "../lib/contract-signature"

const mocks = vi.hoisted(() => ({
    resendContract: vi.fn(),
    toast: { success: vi.fn(), error: vi.fn() },
}))
vi.mock("../services/reservations-service", () => ({
    reservationsService: { resendContract: mocks.resendContract },
}))
vi.mock("sonner", () => ({ toast: mocks.toast }))

import { ContractSignatureCard } from "./ContractSignatureCard"

function block(over: Partial<ContractSignature> = {}): ContractSignature {
    return {
        provider: "tufirma",
        status: "pending",
        statusMessage: "Esperando la firma del huésped.",
        requestedAt: "2026-12-20T15:00:00Z",
        signedAt: null,
        cancelledAt: null,
        remindersSent: 1,
        lastReminderAt: "2026-12-21T15:00:00Z",
        nextReminderAt: "2026-12-22T15:00:00Z",
        pmNotifiedAt: null,
        signerEmail: "ana@example.com",
        canResend: true,
        resendBlockedMessage: null,
        ...over,
    }
}

function renderCard(signature: ContractSignature | null, onChanged = vi.fn()) {
    render(<ContractSignatureCard reservationUuid="r1" signature={signature} onChanged={onChanged} />)
    return onChanged
}

const openDialog = () => fireEvent.click(screen.getByRole("button", { name: /Reenviar contrato/ }))
const emailInput = () => screen.getByLabelText("Correo de quien firma") as HTMLInputElement
const confirm = () => fireEvent.click(screen.getByRole("button", { name: /^Reenviar$/ }))

describe("ContractSignatureCard (nota backend 2026-12-20)", () => {
    beforeEach(() => vi.clearAllMocks())

    it("sin contrato no se pinta", () => {
        const { container } = render(<ContractSignatureCard reservationUuid="r1" signature={null} onChanged={vi.fn()} />)
        expect(container).toBeEmptyDOMElement()
    })

    it("muestra el statusMessage del backend, el estado, el correo y los recordatorios", () => {
        renderCard(block())
        expect(screen.getByText("Esperando la firma del huésped.")).toBeInTheDocument()
        expect(screen.getByText("Esperando firma")).toBeInTheDocument()
        expect(screen.getByText("ana@example.com")).toBeInTheDocument()
        expect(screen.getByText(/1 enviado · próximo:/)).toBeInTheDocument()
        expect(screen.getByRole("button", { name: /Reenviar contrato/ })).toBeEnabled()
    })

    it("sin canResend y con motivo: botón deshabilitado y el texto del backend al lado", () => {
        renderCard(block({ canResend: false, resendBlockedMessage: "Ya salió un recordatorio hace menos de 5 minutos." }))
        expect(screen.getByRole("button", { name: /Reenviar contrato/ })).toBeDisabled()
        expect(screen.getByText("Ya salió un recordatorio hace menos de 5 minutos.")).toBeInTheDocument()
    })

    it("firmado y sin motivo: no ofrece el botón", () => {
        renderCard(block({ status: "completed", canResend: false, statusMessage: "El huésped firmó el contrato." }))
        expect(screen.queryByRole("button", { name: /Reenviar contrato/ })).toBeNull()
        expect(screen.getByText("Firmado")).toBeInTheDocument()
    })

    it("reenvía con el correo precargado, muestra el bloque del 200 y relee la ficha", async () => {
        mocks.resendContract.mockResolvedValue({
            message: "Le recordamos al huésped que firme.",
            contractSignature: block({ remindersSent: 2, statusMessage: "Recordatorio enviado.", canResend: false, resendBlockedMessage: "Espera 5 minutos." }),
        })
        const onChanged = renderCard(block())

        openDialog()
        expect(emailInput().value).toBe("ana@example.com")
        confirm()

        await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Le recordamos al huésped que firme."))
        expect(mocks.resendContract).toHaveBeenCalledWith("r1", "ana@example.com")
        expect(onChanged).toHaveBeenCalled()
        expect(await screen.findByText("Recordatorio enviado.")).toBeInTheDocument()
        expect(screen.getByText("Espera 5 minutos.")).toBeInTheDocument()
    })

    it("un doble clic no reenvía dos veces", async () => {
        let resolve: (value: unknown) => void = () => {}
        mocks.resendContract.mockReturnValue(new Promise((r) => { resolve = r }))
        renderCard(block())

        openDialog()
        const button = screen.getByRole("button", { name: /^Reenviar$/ })
        fireEvent.click(button)
        fireEvent.click(button)
        resolve({ message: "ok", contractSignature: null })

        await waitFor(() => expect(mocks.toast.success).toHaveBeenCalled())
        expect(mocks.resendContract).toHaveBeenCalledTimes(1)
    })

    it("vacío: se omite el correo (va al de siempre); mal escrito: no se envía", async () => {
        mocks.resendContract.mockResolvedValue({ message: "ok", contractSignature: null })
        renderCard(block({ signerEmail: null }))

        openDialog()
        fireEvent.change(emailInput(), { target: { value: "no-es-correo" } })
        expect(screen.getByText("Ingresa un correo válido.")).toBeInTheDocument()
        expect(screen.getByRole("button", { name: /^Reenviar$/ })).toBeDisabled()

        fireEvent.change(emailInput(), { target: { value: "  " } })
        confirm()
        await waitFor(() => expect(mocks.resendContract).toHaveBeenCalledWith("r1", undefined))
    })

    it("contrato rechazado: el diálogo repite el statusMessage (el reenvío se cobra) antes de confirmar", () => {
        const message = "El huésped rechazó firmar. Reenviarlo se cobra como un contrato nuevo."
        renderCard(block({ status: "rejected", statusMessage: message }))
        openDialog()
        expect(screen.getAllByText(message)).toHaveLength(2)
    })

    it("422 de validación del correo: el error va bajo el campo", async () => {
        mocks.resendContract.mockRejectedValue(new ApiError(422, { message: "Datos inválidos.", errors: { email: ["El correo no es válido."] } }))
        const onChanged = renderCard(block())

        openDialog()
        confirm()

        expect(await screen.findByText("El correo no es válido.")).toBeInTheDocument()
        expect(onChanged).not.toHaveBeenCalled()
    })

    it("CONTRACT_NO_SIGNER_EMAIL: el mensaje va bajo el campo para escribir uno", async () => {
        mocks.resendContract.mockRejectedValue(new ApiError(422, { message: "El huésped principal no tiene correo. Escribe uno.", code: "CONTRACT_NO_SIGNER_EMAIL" }))
        const onChanged = renderCard(block({ signerEmail: null }))

        openDialog()
        confirm()

        expect(await screen.findByText("El huésped principal no tiene correo. Escribe uno.")).toBeInTheDocument()
        // Es para corregir en este mismo diálogo: no es un cambio de estado que releer.
        expect(onChanged).not.toHaveBeenCalled()
        expect(emailInput()).toHaveAttribute("aria-invalid", "true")
    })

    it("otro 422 (p. ej. sin saldo): el mensaje del backend en el diálogo y la ficha se relee", async () => {
        mocks.resendContract.mockRejectedValue(new ApiError(422, { message: "No tienes saldo para reenviar el contrato.", code: "CONTRACT_INSUFFICIENT_BALANCE" }))
        const onChanged = renderCard(block({ status: "rejected" }))

        openDialog()
        confirm()

        expect(await screen.findByText("No tienes saldo para reenviar el contrato.")).toBeInTheDocument()
        expect(onChanged).toHaveBeenCalled()
        expect(mocks.toast.success).not.toHaveBeenCalled()
    })
})
