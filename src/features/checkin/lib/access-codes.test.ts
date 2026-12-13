import { describe, expect, it } from "vitest"

import { formatAccessValidity, readAccessCodes } from "./access-codes"

const NOTE_EXAMPLE = {
    accessCodes: [
        { name: "Entrada edificio", type: "building_entrance", code: "482915", validFrom: "2026-12-10 00:00:00", validUntil: "2026-12-15 23:59:59" },
        { name: "Suite Junior · 304", type: "unit_entrance", code: "771034", validFrom: "2026-12-10 00:00:00", validUntil: "2026-12-15 23:59:59" },
    ],
}

describe("readAccessCodes", () => {
    it("lee el ejemplo de la nota en el orden en que llega", () => {
        expect(readAccessCodes(NOTE_EXAMPLE)).toEqual([
            { name: "Entrada edificio", type: "building_entrance", code: "482915", validFrom: "2026-12-10 00:00:00", validUntil: "2026-12-15 23:59:59" },
            { name: "Suite Junior · 304", type: "unit_entrance", code: "771034", validFrom: "2026-12-10 00:00:00", validUntil: "2026-12-15 23:59:59" },
        ])
    })

    it("ya no lee `smartlockCodes`: el backend nunca mandó ese nombre", () => {
        expect(readAccessCodes({ smartlockCodes: NOTE_EXAMPLE.accessCodes })).toEqual([])
    })

    it("acepta snake_case y un código numérico sin perderlo", () => {
        expect(readAccessCodes({ access_codes: [{ name: "Piscina", type: "amenity", code: 4821, valid_from: "2026-12-10 00:00:00", valid_until: null }] }))
            .toEqual([{ name: "Piscina", type: "amenity", code: "4821", validFrom: "2026-12-10 00:00:00", validUntil: null }])
    })

    it("descarta entradas sin código y no inventa un tipo desconocido", () => {
        const codes = readAccessCodes({
            accessCodes: [
                { name: "Sin código", type: "unit_entrance", code: "" },
                null,
                "texto",
                { type: "garage", code: " 55 " },
            ],
        })
        expect(codes).toEqual([{ name: "Acceso", type: null, code: "55", validFrom: null, validUntil: null }])
    })

    it("sin lista, o con un cuerpo que no es objeto, devuelve []", () => {
        expect(readAccessCodes({})).toEqual([])
        expect(readAccessCodes({ accessCodes: {} })).toEqual([])
        expect(readAccessCodes(null)).toEqual([])
        expect(readAccessCodes("x")).toEqual([])
    })
})

describe("formatAccessValidity", () => {
    it("la vigencia del contrato (00:00 → 23:59:59) se lee solo con fechas", () => {
        expect(formatAccessValidity("2026-12-10 00:00:00", "2026-12-15 23:59:59")).toBe("Del 10 dic al 15 dic")
    })

    it("no mueve el día por la zona del teléfono: la fecha se lee como texto", () => {
        // El formateador fija `timeZone: "UTC"` sobre una fecha armada con Date.UTC: la
        // zona del proceso no entra. (Corrido a mano con TZ=Pacific/Kiritimati,
        // America/Bogota y Pacific/Pago_Pago el 2026-12-10; esta prueba no fija la zona.)
        expect(formatAccessValidity("2026-01-01 00:00:00", "2026-01-02 23:59:59")).toBe("Del 1 ene al 2 ene")
        expect(formatAccessValidity("2026-12-31 00:00:00", "2026-12-31 23:59:59")).toBe("El 31 dic")
    })

    it("una hora distinta del límite sí se muestra", () => {
        expect(formatAccessValidity("2026-12-10 15:00:00", "2026-12-15 11:30:00")).toBe("Del 10 dic, 15:00 al 15 dic, 11:30")
    })

    it("si la estadía cruza de año, lleva el año", () => {
        expect(formatAccessValidity("2026-12-30 00:00:00", "2027-01-02 23:59:59")).toBe("Del 30 dic 2026 al 2 ene 2027")
    })

    it("con una sola fecha legible lo dice; sin ninguna no inventa", () => {
        expect(formatAccessValidity("2026-12-10 00:00:00", null)).toBe("Desde el 10 dic")
        expect(formatAccessValidity(null, "2026-12-15 23:59:59")).toBe("Hasta el 15 dic")
        expect(formatAccessValidity("mañana", "2026-02-31 23:59:59")).toBeNull()
        expect(formatAccessValidity(null, null)).toBeNull()
    })

    it("acepta fecha sola y la forma ISO con T", () => {
        expect(formatAccessValidity("2026-12-10", "2026-12-15T23:59:59")).toBe("Del 10 dic al 15 dic")
    })
})
