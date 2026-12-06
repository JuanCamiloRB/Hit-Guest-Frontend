import { describe, expect, it } from "vitest"
import { describeUndetectedSides, readFailedSides } from "./document-capture"

describe("readFailedSides", () => {
    it("lee los lados de la forma interna unificada", () => {
        expect(readFailedSides([{ field: "back", reason: null }])).toEqual(["back"])
        expect(readFailedSides([{ field: "front", reason: "NOT_FOUND" }])).toEqual(["front"])
    })

    it("lee también el nombre del campo del multipart (foto borrosa, nota 2026-12-01)", () => {
        expect(readFailedSides([{ field: "front_image", reason: "BLURRY" }])).toEqual(["front"])
        expect(readFailedSides([{ field: "back_image", reason: "BLURRY" }])).toEqual(["back"])
        expect(readFailedSides([{ field: "front_image", reason: "BLURRY" }, { field: "back_image", reason: "BLURRY" }])).toEqual(["front", "back"])
        expect(readFailedSides([{ field: "front", reason: null }, { field: "front_image", reason: "BLURRY" }])).toEqual(["front"])
        expect(readFailedSides([{ field: "selfie_image", reason: "BLURRY" }])).toEqual([])
    })

    it("ignora los campos que no son un lado y no duplica", () => {
        expect(readFailedSides([{ field: "identificationNumber", reason: "UNCLEAR" }])).toEqual([])
        expect(readFailedSides(undefined)).toEqual([])
        expect(readFailedSides([{ field: "front", reason: null }, { field: "front", reason: null }])).toEqual(["front"])
    })
})

describe("describeUndetectedSides", () => {
    it("nombra el lado cuando hay uno solo", () => {
        expect(describeUndetectedSides(["back"])).toContain("del reverso")
        expect(describeUndetectedSides(["front"])).toContain("del frente")
    })

    it("sin lado o con los dos, habla de la foto a secas", () => {
        expect(describeUndetectedSides([])).toBe("No detectamos un documento en la foto. Toma otra con el documento completo y bien iluminado.")
        expect(describeUndetectedSides(["front", "back"])).not.toContain("del ")
    })
})
