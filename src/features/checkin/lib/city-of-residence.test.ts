import { describe, expect, it } from "vitest"
import type { CheckinUserField } from "../types/checkin"
import { findCityOfResidenceField, isCityOfResidenceKey, syncCityOfResidence } from "./city-of-residence"
import { buildSecondaryCompletionPayload } from "./secondary-completion"

const CITY: CheckinUserField = { key: "city_of_residence", type: "text", required: false, maxLength: 100 }
const ORIGIN: CheckinUserField = { key: "city_of_origin", type: "text", required: false }

describe("ciudad de residencia para TRA (nota backend 2026-12-17)", () => {
    it("reconoce la clave del campo dinámico y la del campo fijo, nada más", () => {
        expect(isCityOfResidenceKey("city_of_residence")).toBe(true)
        expect(isCityOfResidenceKey("cityOfResidence")).toBe(true)
        expect(isCityOfResidenceKey("city_of_origin")).toBe(false)
        expect(findCityOfResidenceField([ORIGIN, CITY])).toBe(CITY)
        expect(findCityOfResidenceField([ORIGIN])).toBeUndefined()
    })

    it("el pre-llenado del huésped recurrente llega al campo visible", () => {
        const form = syncCityOfResidence({ cityOfResidence: "Medellín", dynamicExtra: {} }, [CITY, ORIGIN])
        expect(form).toEqual({ cityOfResidence: "Medellín", dynamicExtra: { city_of_residence: "Medellín" } })
    })

    it("lo que el huésped ya escribió gana sobre el pre-llenado, en los dos lugares", () => {
        const form = syncCityOfResidence(
            { cityOfResidence: "Medellín", dynamicExtra: { city_of_residence: "Cali" } },
            [CITY],
        )
        expect(form).toEqual({ cityOfResidence: "Cali", dynamicExtra: { city_of_residence: "Cali" } })
    })

    it("sin campo dinámico, o sin nada que copiar, no toca el formulario", () => {
        const withoutField = { cityOfResidence: "Medellín", dynamicExtra: {} }
        expect(syncCityOfResidence(withoutField, [ORIGIN])).toBe(withoutField)
        expect(syncCityOfResidence(withoutField, undefined)).toBe(withoutField)
        const empty = { cityOfResidence: "", dynamicExtra: {} }
        expect(syncCityOfResidence(empty, [CITY])).toBe(empty)
    })

    it("el acompañante manda la MISMA ciudad en profile y en extra (profile gana en el backend)", () => {
        const form = syncCityOfResidence(
            { name: "Ana", cityOfResidence: "Medellín", dynamicExtra: { city_of_residence: "Cali" } },
            [CITY],
        )
        const payload = buildSecondaryCompletionPayload(form)
        expect(payload.profile.cityOfResidence).toBe("Cali")
        expect(payload.extra).toMatchObject({ city_of_residence: "Cali" })
    })
})
