import { afterEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { PhotoPreview } from "./photo-preview"

const photo = (name = "front.jpg") => new File(["x"], name, { type: "image/jpeg" })
const fileInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!

describe("PhotoPreview", () => {
    afterEach(() => vi.unstubAllGlobals())

    function stubObjectUrls() {
        let next = 0
        const revoke = vi.fn()
        vi.stubGlobal("URL", class extends URL {
            static createObjectURL = () => `blob:preview-${++next}`
            static revokeObjectURL = revoke
        })
        return revoke
    }

    it("muestra la foto local con su texto alternativo, el nombre y «Tomar otra»", () => {
        stubObjectUrls()
        render(<PhotoPreview file={photo()} alt="Foto del frente" onReplace={() => {}} />)
        const img = screen.getByRole("img", { name: "Foto del frente" })
        expect(img).toHaveAttribute("src", "blob:preview-1")
        expect(img).toHaveClass("object-contain")
        expect(screen.getByText("front.jpg")).toBeInTheDocument()
        expect(screen.getByRole("button", { name: "Tomar otra" })).toHaveAttribute("type", "button")
        expect(document.querySelector("[data-slot=photo-preview]")?.tagName).toBe("FIGURE")
    })

    it("«Tomar otra» abre su input (con accept y capture) y entrega la foto nueva; el input se vacía", async () => {
        stubObjectUrls()
        const onReplace = vi.fn()
        render(<PhotoPreview file={photo()} alt="Foto del frente" capture="environment" onReplace={onReplace} />)
        const input = fileInput()
        expect(input).toHaveAttribute("accept", "image/*")
        expect(input).toHaveAttribute("capture", "environment")
        // Un solo control con nombre: el botón, enlazado al input oculto.
        expect(screen.getByRole("button", { name: "Tomar otra" })).toHaveAttribute("aria-controls", input.id)
        expect(input).toHaveAccessibleName("")
        expect(screen.getAllByRole("button", { name: /Tomar otra/ })).toHaveLength(1)
        const open = vi.spyOn(input, "click").mockImplementation(() => {})
        await userEvent.setup().click(screen.getByRole("button", { name: "Tomar otra" }))
        expect(open).toHaveBeenCalledOnce()

        const next = photo("front-2.jpg")
        fireEvent.change(input, { target: { files: [next] } })
        expect(onReplace).toHaveBeenCalledWith(next)
        expect(input.value).toBe("")
    })

    it("una elección vacía (canceló la cámara) no reemplaza nada", () => {
        stubObjectUrls()
        const onReplace = vi.fn()
        render(<PhotoPreview file={photo()} alt="Selfie" onReplace={onReplace} />)
        fireEvent.change(fileInput(), { target: { files: [] } })
        expect(onReplace).not.toHaveBeenCalled()
    })

    it("libera la URL anterior al cambiar la foto y al desmontar", () => {
        const revoke = stubObjectUrls()
        const { rerender, unmount } = render(<PhotoPreview file={photo()} alt="Selfie" onReplace={() => {}} />)
        rerender(<PhotoPreview file={photo("selfie-2.jpg")} alt="Selfie" onReplace={() => {}} />)
        expect(revoke).toHaveBeenCalledWith("blob:preview-1")
        expect(screen.getByRole("img", { name: "Selfie" })).toHaveAttribute("src", "blob:preview-2")
        unmount()
        expect(revoke).toHaveBeenCalledWith("blob:preview-2")
    })

    it("sin createObjectURL se ve el hueco, sin romper", () => {
        // Un entorno sin `URL.createObjectURL` (SSR, jsdom viejo).
        vi.stubGlobal("URL", { createObjectURL: undefined, revokeObjectURL: undefined })
        render(<PhotoPreview file={photo()} alt="Foto del frente" onReplace={() => {}} />)
        expect(screen.getByRole("img", { name: "Foto del frente" })).not.toHaveAttribute("src")
        expect(document.querySelector("[data-slot=photo-preview-frame]")).toBeInTheDocument()
        expect(screen.getByRole("button", { name: "Tomar otra" })).toBeInTheDocument()
    })

    it("deshabilitada no abre la cámara", () => {
        stubObjectUrls()
        render(<PhotoPreview file={photo()} alt="Selfie" disabled onReplace={() => {}} />)
        expect(screen.getByRole("button", { name: "Tomar otra" })).toBeDisabled()
        expect(fileInput()).toBeDisabled()
    })
})
