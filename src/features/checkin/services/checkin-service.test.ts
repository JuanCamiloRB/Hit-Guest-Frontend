import { afterEach, describe, expect, it, vi } from "vitest"
import { checkinService, UPLOAD_RESPONSE_TIMEOUT_MS, UPLOAD_STALL_TIMEOUT_MS } from "./checkin-service"
import { asCheckinError, UPLOAD_NETWORK_ERROR, UPLOAD_TIMEOUT, UPLOAD_TRANSPORT_MESSAGES } from "../lib/checkin-error"

afterEach(() => vi.unstubAllGlobals())

/**
 * `XMLHttpRequest` falso: la subida usa XHR para medir el avance del envío
 * (`UPLOAD_STALL_TIMEOUT_MS`). Cada prueba decide qué hace la red con `script`.
 */
class FakeXHR {
    static script: (xhr: FakeXHR) => void = () => {}
    static last: FakeXHR | null = null
    upload: { onprogress: (() => void) | null; onload: (() => void) | null } = { onprogress: null, onload: null }
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    onabort: (() => void) | null = null
    status = 0
    responseText = ""
    rawHeaders = ""
    method = ""
    url = ""
    body: unknown = null
    requestHeaders: Record<string, string> = {}
    aborted = false
    open(method: string, url: string) { this.method = method; this.url = url }
    setRequestHeader(name: string, value: string) { this.requestHeaders[name] = value }
    getAllResponseHeaders() { return this.rawHeaders }
    send(body: unknown) {
        this.body = body
        FakeXHR.last = this
        queueMicrotask(() => FakeXHR.script(this))
    }
    abort() { this.aborted = true; this.onabort?.() }
    /** Termina de enviar el cuerpo y responde. */
    respond(status: number, text: string, rawHeaders = "") {
        this.upload.onload?.()
        this.status = status
        this.responseText = text
        this.rawHeaders = rawHeaders
        this.onload?.()
    }
}

function stubUpload(script: (xhr: FakeXHR) => void) {
    FakeXHR.script = script
    FakeXHR.last = null
    vi.stubGlobal("XMLHttpRequest", FakeXHR)
}
const json = (body: unknown) => JSON.stringify(body)
const upload = () => checkinService.uploadDocumentImages("reservation", "guest", new FormData())

describe("checkinService.uploadDocumentImages", () => {
    it("preserva UNSUPPORTED_DOCUMENT_LAYOUT aunque el backend use error_type", async () => {
        stubUpload((xhr) => xhr.respond(422, json({ message: "The given data was invalid.", error_type: "UNSUPPORTED_DOCUMENT_LAYOUT" })))
        const request = upload()
        await expect(request).rejects.toMatchObject({ status: 422, errorType: "UNSUPPORTED_DOCUMENT_LAYOUT" })
        await request.catch((raw) => {
            expect(asCheckinError(raw).errorType).toBe("UNSUPPORTED_DOCUMENT_LAYOUT")
        })
    })

    it("muestra el primer error de validación cuando Laravel omite message", async () => {
        stubUpload((xhr) => xhr.respond(422, json({ errors: { back_image: ["La foto del reverso es obligatoria."] } })))
        await expect(upload()).rejects.toMatchObject({ status: 422, message: "La foto del reverso es obligatoria." })
    })

    it("preserva el error OCR cuando un intermediario lo envuelve en data", async () => {
        stubUpload((xhr) => xhr.respond(422, json({ data: { success: false, errorType: "UNSUPPORTED_DOCUMENT_LAYOUT", message: "Usa tu pasaporte." } })))
        await expect(upload()).rejects.toMatchObject({ status: 422, errorType: "UNSUPPORTED_DOCUMENT_LAYOUT", message: "Usa tu pasaporte." })
    })

    it("envía el multipart por POST al proxy, con X-Locale, y devuelve `data` de un 200", async () => {
        stubUpload((xhr) => xhr.respond(200, json({ data: { success: true, extractedData: { firstName: "Ana" } } })))
        const result = await upload()
        expect(result).toMatchObject({ success: true, extractedData: { firstName: "Ana" } })
        expect(FakeXHR.last).toMatchObject({ method: "POST", url: "/api/guest/checkin/reservation/secondary/guest/documents" })
        expect(FakeXHR.last?.body).toBeInstanceOf(FormData)
        expect(FakeXHR.last?.requestHeaders).toMatchObject({ "X-Locale": "es", Accept: "application/json" })
        // Content-Type lo pone el navegador (boundary del multipart).
        expect(Object.keys(FakeXHR.last?.requestHeaders ?? {}).map((k) => k.toLowerCase())).not.toContain("content-type")
    })

    it("lee las cabeceras de la respuesta (Retry-After de un 429)", async () => {
        stubUpload((xhr) => xhr.respond(429, json({ message: "Espera." }), "content-type: application/json\r\nretry-after: 30\r\n"))
        await expect(upload()).rejects.toMatchObject({ status: 429, retryAfter: 30 })
    })
})

describe("checkinService.uploadDocumentImages — subida sin respuesta (nota backend 2026-12-01, P0-1)", () => {
    afterEach(() => vi.useRealTimers())

    it("un corte de red no deja el texto del navegador («Load failed»): código propio y mensaje en español", async () => {
        stubUpload((xhr) => xhr.onerror?.())
        const error = await upload().catch((e) => e)
        expect(error).toMatchObject({ code: UPLOAD_NETWORK_ERROR, message: UPLOAD_TRANSPORT_MESSAGES[UPLOAD_NETWORK_ERROR] })
        expect(error.status).toBeUndefined()
    })

    it(`si el envío no avanza en ${UPLOAD_STALL_TIMEOUT_MS / 1000} s se corta (UPLOAD_TIMEOUT), no antes`, async () => {
        vi.useFakeTimers()
        stubUpload((xhr) => xhr.upload.onprogress?.())
        let settled: unknown = "pending"
        const request = upload().catch((e) => { settled = e })
        await vi.advanceTimersByTimeAsync(UPLOAD_STALL_TIMEOUT_MS - 1)
        expect(settled).toBe("pending")
        await vi.advanceTimersByTimeAsync(1)
        await request
        expect(FakeXHR.last?.aborted).toBe(true)
        expect(settled).toMatchObject({ code: UPLOAD_TIMEOUT, message: UPLOAD_TRANSPORT_MESSAGES[UPLOAD_TIMEOUT] })
        expect(UPLOAD_STALL_TIMEOUT_MS).toBe(30_000)
    })

    it("una red lenta que sigue avanzando no se corta aunque tarde minutos", async () => {
        vi.useFakeTimers()
        stubUpload(() => {})
        const request = upload()
        await vi.advanceTimersByTimeAsync(0)
        const xhr = FakeXHR.last!
        for (let i = 0; i < 10; i++) {
            xhr.upload.onprogress?.()
            await vi.advanceTimersByTimeAsync(UPLOAD_STALL_TIMEOUT_MS - 1_000)
        }
        expect(xhr.aborted).toBe(false)
        xhr.respond(200, json({ success: true }))
        await expect(request).resolves.toMatchObject({ success: true })
    })

    it("con las fotos ya enviadas, espera la respuesta más que la función de Vercel (300 s) y no antes corta", async () => {
        vi.useFakeTimers()
        stubUpload(() => {})
        const request = upload()
        await vi.advanceTimersByTimeAsync(0)
        const xhr = FakeXHR.last!
        xhr.upload.onload?.()
        // El OCR puede tardar: pasado el límite de Vercel sigue esperando (Vercel responde primero).
        await vi.advanceTimersByTimeAsync(300_000)
        expect(xhr.aborted).toBe(false)
        xhr.respond(200, json({ success: true }))
        await expect(request).resolves.toMatchObject({ success: true })
        expect(vi.getTimerCount()).toBe(0)
        expect(UPLOAD_RESPONSE_TIMEOUT_MS).toBeGreaterThan(300_000)
    })

    it("si la conexión murió después de enviar, corta a los UPLOAD_RESPONSE_TIMEOUT_MS con UPLOAD_TIMEOUT", async () => {
        vi.useFakeTimers()
        stubUpload((xhr) => xhr.upload.onload?.())
        let settled: unknown = "pending"
        const request = upload().catch((e) => { settled = e })
        await vi.advanceTimersByTimeAsync(UPLOAD_RESPONSE_TIMEOUT_MS - 1)
        expect(settled).toBe("pending")
        await vi.advanceTimersByTimeAsync(1)
        await request
        expect(settled).toMatchObject({ code: UPLOAD_TIMEOUT })
    })

    it("un 504 de Vercel sin JSON (FUNCTION_INVOCATION_TIMEOUT) es un fallo de conexión, con su status", async () => {
        stubUpload((xhr) => xhr.respond(504, "An error occurred with your deployment\n\nFUNCTION_INVOCATION_TIMEOUT"))
        await expect(upload()).rejects.toMatchObject({ status: 504, code: UPLOAD_NETWORK_ERROR })
    })

    it("un 5xx del backend con JSON conserva su errorType y su mensaje", async () => {
        stubUpload((xhr) => xhr.respond(503, json({ errorType: "SERVICE_UNAVAILABLE", message: "Servicio no disponible." })))
        const error = await upload().catch((e) => e)
        expect(error).toMatchObject({ status: 503, errorType: "SERVICE_UNAVAILABLE", message: "Servicio no disponible." })
        expect(error.code).toBeUndefined()
    })

    it("el 413 del borde (sin JSON) sigue siendo un 413, no un fallo de conexión", async () => {
        stubUpload((xhr) => xhr.respond(413, "Request Entity Too Large"))
        const error = await upload().catch((e) => e)
        expect(error.status).toBe(413)
        expect(error.code).toBeUndefined()
    })

    it("un 2xx que no es JSON no revienta con el texto del navegador", async () => {
        stubUpload((xhr) => xhr.respond(200, "<html>oops</html>"))
        await expect(upload()).rejects.toMatchObject({ code: UPLOAD_NETWORK_ERROR, status: 200 })
    })
})

describe("checkinService.identify", () => {
    const payload = {
        identificationTypeId: 5,
        identificationNumber: "123",
        nationalityId: 48,
        name: "Ada",
        lastname: "Lovelace",
        isMainGuest: true,
    }

    it("conserva sessionType=kyc como etapa canónica de Didit", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
            guest: { uuid: "guest", name: "Ada", lastname: "Lovelace" },
            reservationGuest: { isMainGuest: true, isCheckinCompleted: false },
            verification: { type: "session", sessionType: "kyc", url: "https://didit/kyc" },
            formSchema: {},
        }), { status: 200, headers: { "Content-Type": "application/json" } })))

        await expect(checkinService.identify("reservation", payload)).resolves.toMatchObject({
            verification: { type: "session", sessionType: "kyc", url: "https://didit/kyc" },
        })
    })

    it("tolera session_type durante el despliegue sin degradarlo a biometric", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
            guest: { uuid: "guest", name: "Ada", lastname: "Lovelace" },
            reservationGuest: { isMainGuest: true, isCheckinCompleted: false },
            verification: { type: "session", session_type: "kyc", url: "https://didit/kyc" },
            formSchema: {},
        }), { status: 200, headers: { "Content-Type": "application/json" } })))

        await expect(checkinService.identify("reservation", payload)).resolves.toMatchObject({
            verification: { type: "session", sessionType: "kyc", url: "https://didit/kyc" },
        })
    })
})

describe("checkinService.checkVerificationResult", () => {
    it("respeta el contrato y consulta solamente por guest_uuid", async () => {
        const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
            verification: { status: "pending", currentStep: "verification" },
        }), { status: 200, headers: { "Content-Type": "application/json" } }))
        vi.stubGlobal("fetch", fetchMock)

        await checkinService.checkVerificationResult("reservation", "guest")

        const requestedUrl = String(fetchMock.mock.calls[0]?.[0])
        expect(requestedUrl).toContain("/checkin/reservation/verify/result?guest_uuid=guest")
        expect(requestedUrl).not.toContain("session_id")
    })
})

describe("checkinService.getReservationDocuments — pantalla final (reporte y auditoría 2026-10-14)", () => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
    const DOCUMENTS = ["ag-directo", "ag-airbnb", "ag-booking", "ag-expedia"].map((uuid) => ({
        uuid, type: "Agreement", renderUrl: `/x/${uuid}/render`, pdfUrl: `/x/${uuid}/pdf`,
    })).concat([{ uuid: "rules", type: "Rules", renderUrl: "/x/rules/render", pdfUrl: "/x/rules/pdf" }])

    /** El portal como llega a la pantalla final: titular completado, contrato con TuFirma. */
    function finalPortal(contract: Record<string, unknown>) {
        return {
            reservation: { uuid: "r-1", arrivalDate: "2026-10-13", departureDate: "2026-10-14", totalGuestsAllowed: 2, checkinAllowed: true },
            progress: { registered: 2, completed: 2, isFullyCompleted: true },
            registeredGuests: [],
            documents: DOCUMENTS,
            contract: { signingProvider: "tufirma", status: "pending", hasNativeSignature: false, signedAt: null, signedContractUrl: null, ...contract },
        }
    }

    function stubBackend(preview: () => Response) {
        const fetchMock = vi.fn().mockImplementation(async (url: string) =>
            url.endsWith("/contract/preview") ? preview() : json({ data: { rendered: "<p>doc</p>" } }))
        vi.stubGlobal("fetch", fetchMock)
        return fetchMock
    }
    const previewCalls = (fetchMock: ReturnType<typeof vi.fn>) =>
        fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/contract/preview")).length
    const rendered = (fetchMock: ReturnType<typeof vi.fn>) =>
        fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/render")).length

    it("firma pendiente: solo el contrato que eligió el backend, sin renderizar los demás", async () => {
        const fetchMock = stubBackend(() => json({ data: { contractType: "agreement_only", providerSlug: "tufirma", agreement: { uuid: "ag-airbnb", rendered: "" }, guarantee: null } }))
        const docs = await checkinService.getReservationDocuments("r-1", finalPortal({}) as never)
        expect(docs.map((d) => d.uuid)).toEqual(["ag-airbnb", "rules"])
        expect(rendered(fetchMock)).toBe(2)
    })

    it("guarantee_only (agreement: null): ningún contrato de la propiedad", async () => {
        stubBackend(() => json({ data: { contractType: "guarantee_only", providerSlug: "tufirma", agreement: null, guarantee: { rendered: "" } } }))
        const docs = await checkinService.getReservationDocuments("r-1", finalPortal({}) as never)
        expect(docs.map((d) => d.uuid)).toEqual(["rules"])
    })

    it("preview 422 en una reserva ya cerrada: no vuelven los cuatro contratos", async () => {
        stubBackend(() => json({ message: "Check-in is not available for this reservation" }, 422))
        const docs = await checkinService.getReservationDocuments("r-1", finalPortal({}) as never)
        expect(docs.map((d) => d.uuid)).toEqual(["rules"])
    })

    it("contrato firmado disponible: no lista la copia sin firma ni consulta el preview", async () => {
        const fetchMock = stubBackend(() => json({ data: { agreement: { uuid: "ag-airbnb" } } }))
        const docs = await checkinService.getReservationDocuments("r-1", finalPortal({
            status: "completed", signedContractUrl: "/api/v1/checkin/r-1/contract/signed",
        }) as never)
        expect(docs.map((d) => d.uuid)).toEqual(["rules"])
        expect(previewCalls(fetchMock)).toBe(0)
    })

    it("sin contrato digital (signingProvider null): ni contratos ni consulta al preview", async () => {
        const fetchMock = stubBackend(() => json({}))
        const docs = await checkinService.getReservationDocuments("r-1", finalPortal({ signingProvider: null }) as never)
        expect(docs.map((d) => d.uuid)).toEqual(["rules"])
        expect(previewCalls(fetchMock)).toBe(0)
    })

    it("si el portal ya dice cuál es (contract.documentUuid), no consulta el preview", async () => {
        const fetchMock = stubBackend(() => json({}))
        const docs = await checkinService.getReservationDocuments("r-1", finalPortal({ documentUuid: "ag-booking" }) as never)
        expect(docs.map((d) => d.uuid)).toEqual(["ag-booking", "rules"])
        expect(previewCalls(fetchMock)).toBe(0)
    })
})

describe("checkinService.getPortal — códigos de acceso (nota backend 2026-12-07 §5)", () => {
    const portalBody = (extra: Record<string, unknown>) => new Response(JSON.stringify({
        data: {
            reservation: { uuid: "res-1" },
            progress: { isFullyCompleted: true },
            registeredGuests: [],
            ...extra,
        },
    }), { status: 200, headers: { "Content-Type": "application/json" } })

    it("lee `accessCodes` del portal", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(portalBody({
            accessCodes: [{ name: "Entrada edificio", type: "building_entrance", code: "482915", validFrom: "2026-12-10 00:00:00", validUntil: "2026-12-15 23:59:59" }],
        })))
        const portal = await checkinService.getPortal("res-1")
        expect(portal.accessCodes).toEqual([
            { name: "Entrada edificio", type: "building_entrance", code: "482915", validFrom: "2026-12-10 00:00:00", validUntil: "2026-12-15 23:59:59" },
        ])
    })

    it("sin la lista queda vacía y el portal sigue cargando", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(portalBody({})))
        const portal = await checkinService.getPortal("res-1")
        expect(portal.accessCodes).toEqual([])
        expect(portal.reservation.uuid).toBe("res-1")
    })
})

describe("getGuestFormSchema — user_fields con `max` (nota backend 2026-12-17)", () => {
    it("lee el tope de un campo de texto y lo ignora en los demás tipos", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
            formSchema: {
                required_fields: [], optional_fields: [], prefilledData: { cityOfResidence: "Medellín" },
                user_fields: [
                    { key: "city_of_residence", type: "text", required: false, max: 100 },
                    { key: "city_of_origin", type: "text", required: false },
                    { key: "reason_for_trip_id", type: "select", required: true, catalog_category_id: 5, max: 10 },
                    { key: "rare", type: "text", required: false, max: "100" },
                ],
            },
        }), { status: 200, headers: { "Content-Type": "application/json" } })))

        const schema = await checkinService.getGuestFormSchema("reservation", "guest")

        expect(schema.userFields).toEqual([
            { key: "city_of_residence", type: "text", required: false, catalogCategoryId: undefined, label: undefined, maxLength: 100 },
            { key: "city_of_origin", type: "text", required: false, catalogCategoryId: undefined, label: undefined },
            { key: "reason_for_trip_id", type: "select", required: true, catalogCategoryId: 5, label: undefined },
            { key: "rare", type: "text", required: false, catalogCategoryId: undefined, label: undefined },
        ])
    })
})
