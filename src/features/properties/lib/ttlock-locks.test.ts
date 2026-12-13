import { describe, expect, it } from "vitest"

import { withIntegerLockIds } from "./ttlock-locks"

describe("withIntegerLockIds (nota backend 2026-12-07 §3: lock_id es entero)", () => {
    it("convierte el texto de dígitos que escribe el formulario a número", () => {
        const payload = { statusProviderId: 8, parameters: { username: "u", locks: [
            { lock_id: "123456", name: "Entrada edificio", type: "building_entrance" },
            { lock_id: " 77 ", name: "Suite 304", type: "unit_entrance" },
            { lock_id: 9, name: "Piscina", type: "amenity" },
        ] } }
        expect(withIntegerLockIds(payload)).toEqual({ statusProviderId: 8, parameters: { username: "u", locks: [
            { lock_id: 123456, name: "Entrada edificio", type: "building_entrance" },
            { lock_id: 77, name: "Suite 304", type: "unit_entrance" },
            { lock_id: 9, name: "Piscina", type: "amenity" },
        ] } })
    })

    it("no corrige en silencio lo que no es un entero: el 422 del backend lo dice", () => {
        const locks = [{ lock_id: "12a" }, { lock_id: "-3" }, { lock_id: "" }, { lock_id: "1.5" }, { lock_id: "12345678901234567" }, null]
        expect(withIntegerLockIds({ parameters: { locks } }).parameters?.locks).toEqual(locks)
    })

    it("sin lista de cerraduras devuelve el mismo objeto", () => {
        const noLocks = { parameters: { token: "t" } }
        expect(withIntegerLockIds(noLocks)).toBe(noLocks)
        const nullParams = { parameters: null }
        expect(withIntegerLockIds(nullParams)).toBe(nullParams)
        const noParams: { statusProviderId: number; parameters?: null } = { statusProviderId: 10 }
        expect(withIntegerLockIds(noParams)).toBe(noParams)
    })

    it("no muta el payload original", () => {
        const payload = { parameters: { locks: [{ lock_id: "5" }] } }
        withIntegerLockIds(payload)
        expect(payload.parameters.locks[0].lock_id).toBe("5")
    })
})
