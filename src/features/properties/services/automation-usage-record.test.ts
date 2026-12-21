import { afterEach, describe, expect, it, vi } from "vitest"
import { apiClient } from "@/lib/api-client"
import { automationService } from "./automation-service"
import { attemptLines, latestLinkAttempts } from "@/features/reservations/lib/link-attempts"
import { readCheckinLinkDelivery } from "@/features/reservations/lib/checkin-link-delivery-status"
import { recordDetail } from "@/features/reservations/components/automations/AutomationHistoryModal"

describe("automationService.listUsageRecords", () => {
    afterEach(() => vi.restoreAllMocks())

    it("normaliza el recurso y descarta payload/body crudos de soporte", async () => {
        vi.spyOn(apiClient, "get").mockResolvedValue([{
            id: 9,
            status: "failed",
            triggered_by: "on_physical_checkout",
            automation_uuid: "automation-1",
            automation_name: "SIRE salida",
            provider_slug: "sire_colombia",
            guest_uuid: "guest-1",
            billable: true,
            unit_cost: "0.00",
            last_error: {
                message: "Falló",
                http_status: 500,
                http_body: "TOKEN=SECRETO",
            },
            response_payload: {
                skipped: true,
                reason: "no_recipients",
                access_token: "SECRETO",
            },
            created_at: "2026-08-13 10:00:00",
            updated_at: "2026-08-13 10:00:01",
        }])

        const [record] = await automationService.listUsageRecords("reservation-1")

        expect(record.triggeredBy).toBe("on_physical_checkout")
        expect(record.lastError).toEqual({ message: "Falló", httpStatus: 500, httpBody: null })
        expect(record.responsePayload).toEqual({ skipped: true, reason: "no_recipients" })
        expect(record.channel).toBeNull()
        expect(JSON.stringify(record)).not.toContain("SECRETO")
    })

    it("conserva el canal del envío del link (§13.6) de las dos formas del payload, y solo si es conocido", async () => {
        vi.spyOn(apiClient, "get").mockResolvedValue([
            { id: 1, status: "completed", provider_slug: "whatsapp_checkin_link", responsePayload: { channel: "ota_inbox", external_thread: "SECRETO" } },
            { id: 2, status: "completed", provider_slug: "whatsapp_checkin_link", response_payload: { channel: "whatsapp", wamid: "SECRETO" } },
            { id: 3, status: "completed", provider_slug: "whatsapp_checkin_link", response_payload: { channel: "telegram" } },
        ])

        const records = await automationService.listUsageRecords("reservation-1")

        expect(records.map((record) => record.channel)).toEqual(["ota_inbox", "whatsapp", null])
        // El canal es un campo tipado; el payload genérico sigue sin las claves crudas.
        expect(records[0].responsePayload).toEqual({})
        expect(JSON.stringify(records)).not.toContain("SECRETO")
    })

    it("el canal también se lee de `job_response` cuando no viene arriba; el de arriba manda", async () => {
        vi.spyOn(apiClient, "get").mockResolvedValue([
            { id: 1, status: "failed", provider_slug: "whatsapp_checkin_link", response_payload: { job_response: { channel: "ota_inbox" } } },
            { id: 2, status: "completed", provider_slug: "whatsapp_checkin_link", response_payload: { channel: "whatsapp", job_response: { channel: "ota_inbox" } } },
            { id: 3, status: "failed", provider_slug: "whatsapp_checkin_link", response_payload: { job_response: { channel: "telegram" } } },
            { id: 4, status: "failed", provider_slug: "whatsapp_checkin_link", response_payload: { job_response: "ota_inbox" } },
        ])

        const records = await automationService.listUsageRecords("reservation-1")

        expect(records.map((record) => record.channel)).toEqual(["ota_inbox", "whatsapp", null, null])
        // `job_response` no entra al payload genérico.
        expect(records[0].responsePayload).toEqual({})
    })
})

describe("ota_chat_not_enabled de punta a punta (nota backend 2026-12-17)", () => {
    afterEach(() => vi.restoreAllMocks())

    it("con el registro de la nota, el detalle dice «Mensaje en la OTA · falló» con el motivo, no WhatsApp", async () => {
        vi.spyOn(apiClient, "get").mockResolvedValue([{
            id: 51,
            status: "failed",
            provider_slug: "whatsapp_checkin_link",
            automation_name: "Check-in Link Delivery",
            billable: false,
            lastError: { message: "ota_chat_not_enabled", httpStatus: null, httpBody: null },
            responsePayload: {
                error: "ota_chat_not_enabled",
                job_response: { channel: "ota_inbox", reason: "ota_chat_not_enabled" },
            },
            created_at: "2026-12-17 10:00:00",
            updated_at: "2026-12-17 10:00:01",
        }])

        const records = await automationService.listUsageRecords("reservation-1")
        const attempts = latestLinkAttempts(records)

        expect(attempts.whatsapp).toBeUndefined()
        expect(attempts.ota_inbox).toMatchObject({ outcome: "failed" })
        const [line] = attemptLines(attempts, readCheckinLinkDelivery({}))
        expect(line.state).toBe("failed")
        expect(line.text).toMatch(/^Mensaje en la OTA · falló/)
        expect(line.text).toMatch(/esta propiedad no tiene ese chat habilitado en Kunas/)
    })
})

describe("códigos de Kunas con `displayMessage` (nota backend 2026-12-18)", () => {
    afterEach(() => vi.restoreAllMocks())

    const otaRecord = (code: string, extra: Record<string, unknown>) => ({
        id: 52,
        status: "failed",
        provider_slug: "whatsapp_checkin_link",
        automation_name: "Check-in Link Delivery",
        billable: false,
        lastError: { message: code, httpStatus: null, httpBody: null },
        responsePayload: { error: code, job_response: { channel: "ota_inbox", reason: code } },
        created_at: "2026-12-18 10:00:00",
        updated_at: "2026-12-18 10:00:01",
        ...extra,
    })

    it.each(["kunas_token_rejected", "ota_chat_not_enabled"])("%s: el detalle y el historial muestran el texto del backend tal cual", async (code) => {
        vi.spyOn(apiClient, "get").mockResolvedValue([otaRecord(code, { displayMessage: "  Texto redactado por el backend.  " })])

        const [record] = await automationService.listUsageRecords("reservation-1")

        expect(record.displayMessage).toBe("Texto redactado por el backend.")
        // El código sigue disponible para la lógica.
        expect(record.lastError).toEqual({ message: code, httpStatus: null, httpBody: null })
        expect(recordDetail(record)).toBe("Texto redactado por el backend.")
        const [line] = attemptLines(latestLinkAttempts([record]), readCheckinLinkDelivery({}))
        expect(line.text).toMatch(/^Mensaje en la OTA · falló/)
        expect(line.text).toMatch(/Texto redactado por el backend\./)
    })

    it("un `displayMessage` vacío o que no es texto no cuenta: se traduce el código", async () => {
        vi.spyOn(apiClient, "get").mockResolvedValue([
            otaRecord("kunas_token_rejected", { displayMessage: "   " }),
            otaRecord("kunas_token_rejected", { display_message: { es: "x" } }),
        ])

        const records = await automationService.listUsageRecords("reservation-1")

        expect(records.map((record) => record.displayMessage)).toEqual([null, null])
        expect(recordDetail(records[0])).toMatch(/^Kunas rechazó la conexión de HIT/)
    })
})

describe("TRA de punta a punta (nota backend 2026-12-17)", () => {
    afterEach(() => vi.restoreAllMocks())

    const traRecord = (responsePayload: Record<string, unknown>) => ({
        id: 61,
        status: "failed",
        provider_slug: "tra_colombia",
        automation_name: "TRA",
        billable: false,
        last_error: null,
        response_payload: responsePayload,
        created_at: "2026-12-17 10:00:00",
        updated_at: "2026-12-17 10:00:01",
    })

    it("tra_data_rejected: el historial explica el rechazo y agrega lo que dijo el Ministerio", async () => {
        vi.spyOn(apiClient, "get").mockResolvedValue([traRecord({
            error: "tra_data_rejected",
            job_response: {
                primary_guest: { residence_source: "city_of_origin", documento: "SECRETO" },
                primary_guest_error: { http_body: '{"cuidad_residencia":["Este campo no puede ser nulo."]}' },
            },
        })])

        const [record] = await automationService.listUsageRecords("reservation-1")

        // Solo el código y el mensaje ya legible: el resto de job_response no entra.
        expect(record.responsePayload).toEqual({
            error: "tra_data_rejected",
            ministry_message: "cuidad_residencia: Este campo no puede ser nulo.",
        })
        const detail = recordDetail(record)
        expect(detail).toMatch(/^El Ministerio rechazó los datos enviados a TRA/)
        expect(detail).toMatch(/Respuesta del Ministerio: cuidad_residencia: Este campo no puede ser nulo\.$/)
    })

    it("con `displayMessage`, la respuesta del Ministerio se agrega solo si el texto no la trae ya", async () => {
        const jobResponse = { primary_guest_error: { http_body: '{"cuidad_residencia":["Este campo no puede ser nulo."]}' } }
        vi.spyOn(apiClient, "get").mockResolvedValue([
            { ...traRecord({ error: "tra_data_rejected", job_response: jobResponse }), displayMessage: "El Ministerio rechazó los datos." },
            {
                ...traRecord({ error: "tra_data_rejected", job_response: jobResponse }),
                displayMessage: "El Ministerio dijo: cuidad_residencia: Este campo no puede ser nulo.",
            },
        ])

        const [plain, quoted] = await automationService.listUsageRecords("reservation-1")

        expect(recordDetail(plain)).toBe(
            "El Ministerio rechazó los datos. Respuesta del Ministerio: cuidad_residencia: Este campo no puede ser nulo.",
        )
        expect(recordDetail(quoted)).toBe("El Ministerio dijo: cuidad_residencia: Este campo no puede ser nulo.")
    })

    it("guest_residence_missing: solo la traducción, sin mensaje del Ministerio", async () => {
        vi.spyOn(apiClient, "get").mockResolvedValue([traRecord({ error: "guest_residence_missing" })])

        const [record] = await automationService.listUsageRecords("reservation-1")

        expect(record.responsePayload).toEqual({ error: "guest_residence_missing" })
        expect(recordDetail(record)).toMatch(/^Un huésped no tiene ciudad de residencia ni ciudad de procedencia/)
        expect(recordDetail(record)).not.toMatch(/Ministerio:/)
    })

    it("un cuerpo del Ministerio en otro error no se lee", async () => {
        vi.spyOn(apiClient, "get").mockResolvedValue([traRecord({
            error: "credentials_missing",
            job_response: { primary_guest_error: { http_body: '{"x":["y"]}' } },
        })])

        const [record] = await automationService.listUsageRecords("reservation-1")

        expect(record.responsePayload).toEqual({ error: "credentials_missing" })
    })
})
