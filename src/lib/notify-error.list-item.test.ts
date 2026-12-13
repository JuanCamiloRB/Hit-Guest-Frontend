import { describe, expect, it } from "vitest"

import { listItemErrorMessage } from "./notify-error"

const err422 = (errors: Record<string, string[]>) => ({ status: 422, errors })

describe("listItemErrorMessage", () => {
    it("toma el error de un elemento y lo numera como el formulario (desde 1)", () => {
        expect(listItemErrorMessage(err422({ "parameters.locks.1.lock_id": ["Debe ser entero."] }), "parameters.locks"))
            .toBe("Elemento 2: Debe ser entero.")
    })

    it("no confunde un campo con prefijo parecido ni la clave de la lista entera", () => {
        expect(listItemErrorMessage(err422({ "parameters.locksmith.0.x": ["no"] }), "parameters.locks")).toBeNull()
        expect(listItemErrorMessage(err422({ "parameters.locks": ["Debe ser una lista."] }), "parameters.locks")).toBeNull()
        expect(listItemErrorMessage(err422({ "parametersXlocks.0": ["no"] }), "parameters.locks")).toBeNull()
    })

    it("solo con un 422", () => {
        expect(listItemErrorMessage({ status: 500, errors: { "parameters.locks.0.lock_id": ["x"] } }, "parameters.locks")).toBeNull()
        expect(listItemErrorMessage(null, "parameters.locks")).toBeNull()
    })
})
