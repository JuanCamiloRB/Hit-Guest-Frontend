import { describe, expect, it } from "vitest"
import { render, screen } from "@testing-library/react"

import { AccessInstructionsPanel } from "./AccessInstructionsPanel"
import type { CheckinPortalResponse } from "../types/checkin"

const portal = (over: Partial<CheckinPortalResponse> = {}) => ({
    reservation: { uuid: "res-1" },
    progress: { isFullyCompleted: true },
    registeredGuests: [],
    documents: [],
    accessCodes: [],
    ...over,
}) as unknown as CheckinPortalResponse

const CODE = { name: "Entrada edificio", type: "building_entrance" as const, code: "482915", validFrom: "2026-12-10 00:00:00", validUntil: "2026-12-15 23:59:59" }

describe("AccessInstructionsPanel — códigos de acceso (nota backend 2026-12-07 §5)", () => {
    it("con códigos y sin documentos: la tarjeta de códigos, sin aviso ni lista vacía", () => {
        const { container } = render(<AccessInstructionsPanel portal={portal({ accessCodes: [CODE] })} unlocked />)
        expect(screen.getByRole("heading", { name: "Tus códigos de acceso" })).toBeInTheDocument()
        expect(screen.queryByText(/todavía no ha publicado/)).toBeNull()
        expect(container.querySelector("[data-slot=access-instructions-list]")).toBeNull()
    })

    it("sin códigos ni documentos dice que el alojamiento no ha publicado nada", () => {
        const { container } = render(<AccessInstructionsPanel portal={portal()} unlocked />)
        expect(screen.getByText(/todavía no ha publicado instrucciones o códigos/)).toBeInTheDocument()
        expect(container.querySelector("[data-slot=access-instructions-list]")).not.toBeNull()
        expect(screen.queryByRole("heading", { name: "Tus códigos de acceso" })).toBeNull()
    })

    it("bloqueado (check-in incompleto) no muestra códigos aunque lleguen", () => {
        render(<AccessInstructionsPanel portal={portal({ accessCodes: [CODE] })} unlocked={false} />)
        expect(screen.queryByText("482915")).toBeNull()
    })

    it("con documentos y códigos: los dos", () => {
        render(<AccessInstructionsPanel portal={portal({ accessCodes: [CODE], documents: [{ uuid: "d1", type: "Instrucciones", renderUrl: "/r", pdfUrl: "/p" }] })} unlocked />)
        expect(screen.getByRole("link", { name: /Instrucciones/ })).toBeInTheDocument()
        expect(screen.getByText("482915")).toBeInTheDocument()
    })
})
