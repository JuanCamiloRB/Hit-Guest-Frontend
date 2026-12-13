import { act, fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "@/types/api"
import { KunasConnectForm } from "./KunasConnectForm"
import { KunasCredentialsDialog } from "./KunasCredentialsDialog"

const mocks = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("sonner", () => ({ toast: mocks.toast }))

/**
 * Nota backend 2026-12-11: el token de KunasPMS es de HIT y el backend lo toma
 * de su configuración. El PM solo trae su correo y su contraseña de Kunas.
 */
function fillAndConnect() {
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: " pm@x.co " } })
    fireEvent.change(screen.getByLabelText(/Contraseña/), { target: { value: "secreto" } })
}

describe("KunasConnectForm — sin token (nota backend 2026-12-11)", () => {
    beforeEach(() => vi.clearAllMocks())

    it("no pide el token: solo correo, contraseña y nombre opcional", () => {
        render(<KunasConnectForm onConnect={vi.fn()} />)
        expect(screen.queryByLabelText(/Token/i)).toBeNull()
        expect(screen.queryByText(/Token/i)).toBeNull()
        expect(screen.getByLabelText(/Email/)).toBeInTheDocument()
        expect(screen.getByLabelText(/Contraseña/)).toBeInTheDocument()
        expect(screen.getByLabelText(/Nombre/)).toBeInTheDocument()
    })

    it("con correo y contraseña se puede conectar, y el cuerpo no lleva `token`", async () => {
        const onConnect = vi.fn().mockResolvedValue(undefined)
        render(<KunasConnectForm onConnect={onConnect} />)
        const submit = screen.getByRole("button", { name: /Conectar KunasPMS/ })
        expect(submit).toBeDisabled()
        fillAndConnect()
        expect(submit).toBeEnabled()
        await act(async () => { fireEvent.click(submit) })
        expect(onConnect).toHaveBeenCalledWith({ email: "pm@x.co", password: "secreto", name: undefined })
        expect(onConnect.mock.calls[0][0]).not.toHaveProperty("token")
    })

    it("un 500 «provider not configured» no muestra el texto técnico: dice que intente más tarde", async () => {
        const onConnect = vi.fn().mockRejectedValue(new ApiError(500, { message: "provider not configured" }))
        render(<KunasConnectForm onConnect={onConnect} />)
        fillAndConnect()
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Conectar KunasPMS/ })) })
        expect(mocks.toast.error).toHaveBeenCalledTimes(1)
        expect(mocks.toast.error.mock.calls[0][0]).toBe("No se pudo conectar con KunasPMS. Intenta más tarde.")
        expect(JSON.stringify(mocks.toast.error.mock.calls)).not.toMatch(/provider not configured/)
    })

    it("un 401 con `errors.credentials` se sigue mostrando en el formulario, sin toast", async () => {
        const onConnect = vi.fn().mockRejectedValue(
            new ApiError(401, { message: "Unauthorized", errors: { credentials: ["Usuario o contraseña incorrectos."] } }),
        )
        render(<KunasConnectForm onConnect={onConnect} />)
        fillAndConnect()
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Conectar KunasPMS/ })) })
        expect(screen.getByText("Usuario o contraseña incorrectos.")).toBeInTheDocument()
        expect(mocks.toast.error).not.toHaveBeenCalled()
    })

    it("cualquier otro error sin detalle por campo conserva el mensaje del backend", async () => {
        const onConnect = vi.fn().mockRejectedValue(new ApiError(429, { message: "Demasiados intentos." }))
        render(<KunasConnectForm onConnect={onConnect} />)
        fillAndConnect()
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Conectar KunasPMS/ })) })
        expect(mocks.toast.error.mock.calls[0][0]).toBe("Demasiados intentos.")
    })
})

describe("KunasCredentialsDialog — sin token (nota backend 2026-12-11)", () => {
    beforeEach(() => vi.clearAllMocks())

    async function openDialog(onSave = vi.fn().mockResolvedValue(undefined)) {
        render(<KunasCredentialsDialog currentEmail="pm@x.co" trigger={<button type="button">Editar</button>} onSave={onSave} />)
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Editar" })) })
        return onSave
    }

    it("no tiene campo de token ni lo menciona", async () => {
        await openDialog()
        expect(screen.getByRole("dialog")).toBeInTheDocument()
        expect(screen.queryByText(/token/i)).toBeNull()
        expect(screen.getByText(/Actualiza el email o la contraseña/)).toBeInTheDocument()
    })

    it("guarda solo correo y contraseña", async () => {
        const onSave = await openDialog()
        fireEvent.change(screen.getByPlaceholderText("••••••••"), { target: { value: "nueva" } })
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Guardar" })) })
        expect(onSave).toHaveBeenCalledWith({ email: "pm@x.co", password: "nueva" })
    })

    it("un 500 tampoco muestra el texto técnico", async () => {
        await openDialog(vi.fn().mockRejectedValue(new ApiError(500, { message: "provider not configured" })))
        fireEvent.change(screen.getByPlaceholderText("••••••••"), { target: { value: "nueva" } })
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Guardar" })) })
        expect(mocks.toast.error.mock.calls[0][0]).toBe("No se pudieron actualizar las credenciales. Intenta más tarde.")
        expect(JSON.stringify(mocks.toast.error.mock.calls)).not.toMatch(/provider not configured/)
    })
})
