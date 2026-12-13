import { describe, expect, it } from "vitest"
import { render, screen, within } from "@testing-library/react"

import { AccessCodes } from "./AccessCodes"
import type { AccessCode } from "../lib/access-codes"

const code = (over: Partial<AccessCode> = {}): AccessCode => ({
    name: "Entrada edificio",
    type: "building_entrance",
    code: "482915",
    validFrom: "2026-12-10 00:00:00",
    validUntil: "2026-12-15 23:59:59",
    ...over,
})

describe("AccessCodes", () => {
    it("muestra cada puerta con su código y su vigencia, en orden", () => {
        render(<AccessCodes codes={[code(), code({ name: "Suite Junior · 304", type: "unit_entrance", code: "771034" })]} />)
        expect(screen.getByRole("heading", { name: "Tus códigos de acceso" })).toBeInTheDocument()
        const items = screen.getAllByRole("listitem")
        expect(items).toHaveLength(2)
        expect(within(items[0]).getByText("Entrada edificio")).toBeInTheDocument()
        expect(within(items[0]).getByText("482915")).toBeInTheDocument()
        expect(within(items[0]).getByText("Del 10 dic al 15 dic")).toBeInTheDocument()
        expect(within(items[1]).getByText("Suite Junior · 304")).toBeInTheDocument()
        expect(within(items[1]).getByText("771034")).toBeInTheDocument()
    })

    it("ya no afirma «Activo»: el código se ve días antes de que abra", () => {
        render(<AccessCodes codes={[code()]} />)
        expect(screen.queryByText("Activo")).not.toBeInTheDocument()
    })

    it("sin vigencia legible no inventa una; un tipo desconocido igual se muestra", () => {
        render(<AccessCodes codes={[code({ type: null, validFrom: null, validUntil: null })]} />)
        const item = screen.getByRole("listitem")
        expect(within(item).getByText("482915")).toBeInTheDocument()
        expect(within(item).queryByText(/^Del |^Desde |^Hasta /)).not.toBeInTheDocument()
    })

    it("sin códigos no pinta nada", () => {
        const { container } = render(<AccessCodes codes={[]} />)
        expect(container).toBeEmptyDOMElement()
    })
})
