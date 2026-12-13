import { describe, expect, it } from "vitest"

import { pmsCategoryLabel, readPmsCategory } from "./pms-category"

describe("readPmsCategory (nota backend 2026-12-07 §1)", () => {
    it("lee el ejemplo de la nota", () => {
        expect(readPmsCategory({ pmsCategory: { externalId: "33017", name: "Suite Junior" } }))
            .toEqual({ externalId: "33017", name: "Suite Junior" })
    })

    it("`null`, ausente o sin id = no es una habitación de un PMS", () => {
        expect(readPmsCategory({ pmsCategory: null })).toBeNull()
        expect(readPmsCategory({})).toBeNull()
        expect(readPmsCategory({ pmsCategory: { name: "Suite Junior" } })).toBeNull()
        expect(readPmsCategory(null)).toBeNull()
    })

    it("acepta id numérico y snake_case; sin nombre muestra el id, no inventa", () => {
        const category = readPmsCategory({ pms_category: { external_id: 33017 } })
        expect(category).toEqual({ externalId: "33017", name: null })
        expect(pmsCategoryLabel(category!)).toBe("Categoría 33017")
        expect(pmsCategoryLabel({ externalId: "1", name: "Suite Junior" })).toBe("Suite Junior")
    })

    it("no lee `extra.pmsRoomType` (no es el contrato)", () => {
        expect(readPmsCategory({ extra: { pmsRoomType: { externalId: "1", name: "x" } } })).toBeNull()
    })
})
