import { describe, expect, it } from "vitest"
import { readTraRejectionMessage } from "./tra-rejection"

describe("readTraRejectionMessage (tra_data_rejected, nota backend 2026-12-17)", () => {
    it("convierte los errores por campo del Ministerio en una línea legible", () => {
        expect(readTraRejectionMessage({
            primary_guest_error: { http_body: '{"cuidad_residencia":["Este campo no puede ser nulo."]}' },
        })).toBe("cuidad_residencia: Este campo no puede ser nulo.")
    })

    it("acepta el cuerpo ya como objeto y junta varios campos", () => {
        expect(readTraRejectionMessage({
            primary_guest_error: { http_body: { nombre: ["Requerido."], edad: "Inválida." } },
        })).toBe("nombre: Requerido. · edad: Inválida.")
    })

    it("dice cuándo falló un acompañante", () => {
        expect(readTraRejectionMessage({
            secondary_guest_error: { http_body: '{"documento":["Inválido."]}' },
        })).toBe("Acompañante: documento: Inválido.")
        expect(readTraRejectionMessage({
            primary_guest_error: { http_body: "Fecha inválida" },
            secondary_guest_error: { http_body: '{"documento":["Inválido."]}' },
        })).toBe("Fecha inválida · Acompañante: documento: Inválido.")
    })

    it("no muestra HTML, formas desconocidas ni cuerpos vacíos", () => {
        expect(readTraRejectionMessage({ primary_guest_error: { http_body: "<html><body>400</body></html>" } })).toBeNull()
        expect(readTraRejectionMessage({ primary_guest_error: { http_body: "[1,2]" } })).toBeNull()
        expect(readTraRejectionMessage({ primary_guest_error: { http_body: { a: { b: "c" } } } })).toBeNull()
        expect(readTraRejectionMessage({ primary_guest_error: { http_body: "  " } })).toBeNull()
        expect(readTraRejectionMessage({ primary_guest_error: null })).toBeNull()
        expect(readTraRejectionMessage(null)).toBeNull()
        expect(readTraRejectionMessage("texto")).toBeNull()
    })

    it("acota el largo", () => {
        const text = readTraRejectionMessage({ primary_guest_error: { http_body: "x".repeat(1000) } })
        expect(text).toHaveLength(300)
        expect(text?.endsWith("…")).toBe(true)
    })
})
