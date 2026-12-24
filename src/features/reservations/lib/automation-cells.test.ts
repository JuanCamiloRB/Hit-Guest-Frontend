import { describe, expect, it } from "vitest"
import type { AutomationStatusItem } from "@/features/properties/types/automation"
import {
    CELL_SEVERITY,
    buildAutomationCells,
    cellAccessibleName,
    classifyItem,
    formatMoment,
    readDigitalContract,
    visibleCellKeys,
    type CellSources,
} from "./automation-cells"
import { readCheckinLinkDelivery } from "./checkin-link-delivery-status"

function item(overrides: Partial<AutomationStatusItem>): AutomationStatusItem {
    return {
        automationUuid: "a",
        automationName: "TRA Colombia",
        providerSlug: "tra_colombia",
        status: "not_started",
        lastError: null,
        lastErrorMessage: null,
        lastRunAt: null,
        usageRecordId: null,
        contractPdfPath: null,
        wasSuccessful: false,
        lastSuccessAt: null,
        requiresCheckin: null,
        redispatchRequiresCheckin: null,
        canManualDispatch: true,
        isPerGuest: false,
        guests: [],
        reservationCheckinCompleted: false,
        mainGuestCheckinCompleted: false,
        canDispatch: false,
        canRedispatch: false, dispatchBlockedMessage: null,
        ...overrides,
    }
}

const NO_COUNT = { completed: undefined, total: undefined, isCheckinCompleted: false }
const src = (overrides: Partial<CellSources> = {}): CellSources => ({
    items: [],
    delivery: readCheckinLinkDelivery({}),
    contract: null,
    checkin: NO_COUNT,
    ...overrides,
})

describe("classifyItem — a qué columna va cada automatización", () => {
    it("el envío del link NO cuenta como check-in aunque su nombre diga «Check-in»", () => {
        expect(classifyItem({ providerSlug: "whatsapp_checkin_link", automationName: "Check-in Link Delivery" })).toBe("link")
        expect(classifyItem({ providerSlug: "otro", automationName: "Check-in Link Delivery" })).toBe("link")
    })

    it("identidad, firma, acceso, TRA, SIRE in/out y reporte PDF por slug; desconocidos sin columna", () => {
        expect(classifyItem({ providerSlug: "didit", automationName: "Identity Verification - Main Guest" })).toBe("identity")
        expect(classifyItem({ providerSlug: "textract", automationName: "Identity Verification - Secondary Guests" })).toBe("identity")
        expect(classifyItem({ providerSlug: "hitguest_signature", automationName: "Digital Signature for Contract" })).toBe("contract")
        expect(classifyItem({ providerSlug: "tufirma", automationName: "Digital Signature for Contract" })).toBe("contract")
        expect(classifyItem({ providerSlug: "ttlock", automationName: "Smart Lock Codes" })).toBe("code")
        expect(classifyItem({ providerSlug: "tra_colombia", automationName: "TRA Colombia" })).toBe("tra")
        expect(classifyItem({ providerSlug: "sire_colombia", automationName: "SIRE Colombia — Check-in" })).toBe("sireIn")
        expect(classifyItem({ providerSlug: "sire_colombia", automationName: "SIRE Colombia — Check-out" })).toBe("sireOut")
        expect(classifyItem({ providerSlug: "pdf_report", automationName: "Guest Report PDF" })).toBe("pdf")
        expect(classifyItem({ providerSlug: "nuevo", automationName: "Algo nuevo" })).toBeNull()
    })
})

describe("estados de una automatización", () => {
    it("«no_started» es «todavía no corre» (idle), distinto de no configurada («—»)", () => {
        const cells = buildAutomationCells(src({ items: [item({ status: "not_started" })] }))
        expect(cells.tra).toMatchObject({ state: "idle", summary: "todavía no corre" })
        expect(cells.code).toMatchObject({ state: "none" })
        expect(cells.code!.lines[0].text).toBe("El acceso no está configurado")
    })

    it("un fallo es «failed» (rojo), no pendiente; con la frase de error si la hay", () => {
        const cells = buildAutomationCells(src({ items: [item({ status: "failed", lastRunAt: "2026-11-18 10:42:00", lastError: "El RNT no coincide con la propiedad" })] }))
        expect(cells.tra!.state).toBe("failed")
        expect(cells.tra!.lines[0].text).toBe("Falló · 18 nov, 10:42: El RNT no coincide con la propiedad")
    })

    it("un código de error suelto no se muestra; «identity_not_verified» sí, en palabras", () => {
        const tra = buildAutomationCells(src({ items: [item({ status: "failed", lastError: "rnt_mismatch" })] })).tra!
        expect(tra.lines[0].text).toBe("Falló")
        const checkin = buildAutomationCells(src({ items: [item({ providerSlug: "didit", automationName: "Identity Verification - Main Guest", status: "failed", lastError: "identity_not_verified" })] })).checkin!
        // Decisión 2026-11-19 (Didier): una verificación fallida pone Check-in en rojo.
        expect(checkin.state).toBe("failed")
        expect(checkin.lines[1].state).toBe("failed")
        expect(checkin.lines[1].text).toMatch(/falló: La identidad no se verificó$/)
    })

    it("abandoned_timeout (nota backend 2026-12-08): el huésped no completó, no es rojo ni «falló»", () => {
        const checkin = buildAutomationCells(src({ items: [item({ providerSlug: "textract", automationName: "Identity Verification - Main Guest", status: "failed", lastError: "abandoned_timeout" })] })).checkin!
        expect(checkin.state).not.toBe("failed")
        expect(checkin.lines[1].state).toBe("idle")
        expect(checkin.lines[1].text).toMatch(/el huésped no completó la verificación/)
        expect(checkin.lines[1].text).not.toMatch(/falló|abandoned_timeout/)
    })

    it("falló después de un envío correcto: degradado (pending), no un fallo de cero", () => {
        const cells = buildAutomationCells(src({ items: [item({ status: "failed", wasSuccessful: true })] }))
        expect(cells.tra!.state).toBe("pending")
        expect(cells.tra!.lines[0].text).toMatch(/^Falló después de un envío correcto/)
    })

    it("credenciales rechazadas: en pausa (pending) con qué hacer, mande lo que mande el status", () => {
        const cells = buildAutomationCells(src({ items: [item({ status: "failed", lastError: "credentials_rejected" })] }))
        expect(cells.tra!).toMatchObject({ state: "pending", note: "Actualiza las credenciales en la propiedad" })
        expect(cells.tra!.lines[0].text).toBe("En pausa: el proveedor rechazó las credenciales")
    })

    it("completado usa la fecha del último éxito", () => {
        const cells = buildAutomationCells(src({ items: [item({ status: "completed", lastSuccessAt: "2026-11-16 12:31:00", lastRunAt: "2026-11-17 09:00:00" })] }))
        expect(cells.tra!.lines[0]).toEqual({ state: "success", text: "Completado · 16 nov, 12:31" })
    })

    it("por huésped (SIRE): contador de los que aplican y una línea por huésped", () => {
        const sire = item({
            providerSlug: "sire_colombia", automationName: "SIRE Colombia — Check-in", status: "pending", isPerGuest: true,
            guests: [
                { guestUuid: "g1", name: "Ana", isMainGuest: true, checkinCompleted: true, status: "completed", usageRecordId: 1, lastError: null, lastErrorMessage: null, statusMessage: null, lastRunAt: null, canDispatch: false, canRedispatch: false },
                { guestUuid: "g2", name: "", isMainGuest: false, checkinCompleted: false, status: "not_started", usageRecordId: null, lastError: null, lastErrorMessage: null, statusMessage: null, lastRunAt: null, canDispatch: false, canRedispatch: false },
                { guestUuid: "g3", name: "Luis", isMainGuest: false, checkinCompleted: true, status: "skipped", usageRecordId: null, lastError: null, lastErrorMessage: null, statusMessage: null, lastRunAt: null, canDispatch: false, canRedispatch: false },
            ],
        })
        const cell = buildAutomationCells(src({ items: [sire] })).sireIn!
        expect(cell.count).toEqual({ done: 1, total: 2 })
        // Un huésped ya reportado y otro sin empezar: EN CURSO, no «todavía no corre».
        expect(cell.state).toBe("pending")
        // Luis (no aplica) no se lista: en el detalle solo van los que se reportan.
        expect(cell.lines.map((l) => l.text)).toEqual(["Ana · reportado", "Acompañante · todavía no"])
    })

    it("sin el estado todavía (items undefined), las celdas que dependen de él son null (cargando)", () => {
        const cells = buildAutomationCells(src({ items: undefined }))
        expect(cells.tra).toBeNull()
        expect(cells.code).toBeNull()
        expect(cells.link).toBeNull()
        expect(cells.contract).toBeNull()
        expect(cells.checkin).toBeNull()
    })
})

describe("Link — el envío real por canal, no «corrió algo»", () => {
    it("antes era verde si corría CUALQUIER automatización: ahora sin envío registrado es «todavía no se envía», nunca «no configurado» (el link sale por correo siempre)", () => {
        const cells = buildAutomationCells(src({ items: [item({ status: "completed" })] }))
        expect(cells.link).toMatchObject({ state: "idle", summary: "todavía no se envía" })
        expect(cells.link!.lines[0].text).toBe("Sin envío registrado todavía")
    })

    it("WhatsApp y correo con su estado y fecha; canales en orden fijo", () => {
        const delivery = readCheckinLinkDelivery({
            checkinLinkSentAt: "2026-11-18T15:42:00Z", mailDeliveryStatus: "delivered",
            checkinLinkWhatsappSentAt: "2026-11-18T15:42:00Z", whatsappDeliveryStatus: "read",
        })
        const cell = buildAutomationCells(src({ delivery, items: undefined })).link!
        expect(cell.state).toBe("success")
        expect(cell.channels).toEqual(["whatsapp", "email"])
        expect(cell.lines.map((l) => l.text.split(" · ")[0] + " · " + l.text.split(" · ")[1])).toEqual(["WhatsApp · leído", "Correo · entregado"])
        // El envío del link está listo aunque el estado de automatizaciones no haya llegado.
        expect(cellAccessibleName("link", cell)).toBe("Link: enviado por WhatsApp y correo")
    })

    it("un canal falló y otro llegó: pide atención (pending), no es un fallo total", () => {
        const delivery = readCheckinLinkDelivery({
            checkinLinkSentAt: "2026-11-18T15:42:00Z",
            checkinLinkWhatsappSentAt: "2026-11-18T15:42:00Z", whatsappDeliveryStatus: "failed", whatsappDeliveryReason: "El número no tiene WhatsApp",
        })
        const cell = buildAutomationCells(src({ delivery })).link!
        expect(cell.state).toBe("pending")
        expect(cell.summary).toBe("un canal necesita revisión")
        expect(cell.lines[0]).toMatchObject({ state: "failed" })
        expect(cell.lines[0].text).toMatch(/El número no tiene WhatsApp · No se cobró este mensaje\.$/)
        expect(cell.lines[1]).toMatchObject({ state: "success" })
    })

    it("todos los canales fallaron: failed", () => {
        const delivery = readCheckinLinkDelivery({ checkinLinkSentAt: "2026-11-18T15:42:00Z", mailDeliveryStatus: "failed" })
        expect(buildAutomationCells(src({ delivery })).link).toMatchObject({ state: "failed", summary: "no se pudo entregar" })
    })

    it("OTA: publicado, con la nota de que no confirma lectura", () => {
        const delivery = readCheckinLinkDelivery({ checkinLinkOtaSentAt: "2026-11-16T14:15:00Z", checkinLinkOtaVia: "kunas_pms" })
        const cell = buildAutomationCells(src({ delivery })).link!
        expect(cell).toMatchObject({ state: "success", channels: ["ota"], note: "La OTA no confirma si el huésped leyó el mensaje" })
    })

    it("sin envío todavía, con la automatización de link sin correr: idle", () => {
        const cells = buildAutomationCells(src({ items: [item({ providerSlug: "whatsapp_checkin_link", automationName: "Check-in Link Delivery", status: "not_started" })] }))
        expect(cells.link).toMatchObject({ state: "idle", channels: [] })
    })
})

describe("Check-in — cuenta check-ins completos; una verificación fallida es rojo (decisión 2026-11-19)", () => {
    it("1 de 2 sin fallos: pendiente con contador", () => {
        const items = [item({ providerSlug: "didit", automationName: "Identity Verification - Main Guest", status: "pending" })]
        expect(buildAutomationCells(src({ items, checkin: { completed: 1, total: 2, isCheckinCompleted: false } })).checkin)
            .toMatchObject({ state: "pending", count: { done: 1, total: 2 } })
    })

    it("1 de 2 con una verificación fallida: ROJO, con el contador, qué falló y qué hacer", () => {
        const items = [item({ providerSlug: "didit", automationName: "Identity Verification - Main Guest", status: "failed", lastError: "identity_not_verified" })]
        const cell = buildAutomationCells(src({ items, checkin: { completed: 1, total: 2, isCheckinCompleted: false } })).checkin!
        expect(cell.state).toBe("failed")
        expect(cell.summary).toBe("1 de 2 huéspedes completaron el check-in; una verificación de identidad falló")
        expect(cell.note).toBe("Revisa la verificación en la ficha de la reserva")
        expect(cell.count).toEqual({ done: 1, total: 2 })
        expect(cell.lines[0].text).toBe("1 de 2 huéspedes completaron su check-in")
        expect(cell.lines[1].state).toBe("failed")
        expect(cell.lines[1].text).toMatch(/^Verificación .* · falló: La identidad no se verificó$/)
    })

    it("con TODOS completos (p. ej. exonerado) es verde aunque una verificación haya fallado: la reserva está lista", () => {
        const items = [item({ providerSlug: "didit", automationName: "Identity Verification - Main Guest", status: "failed" })]
        expect(buildAutomationCells(src({ items, checkin: { completed: 2, total: 2, isCheckinCompleted: false } })).checkin!.state).toBe("success")
    })

    it("todos completos o el flag de la reserva: verde con total/total", () => {
        expect(buildAutomationCells(src({ checkin: { completed: 2, total: 2, isCheckinCompleted: false } })).checkin).toMatchObject({ state: "success", count: { done: 2, total: 2 } })
        expect(buildAutomationCells(src({ checkin: { completed: 0, total: 3, isCheckinCompleted: true } })).checkin).toMatchObject({ state: "success", count: { done: 3, total: 3 } })
    })

    it("un backend que reporta más completos que el total no pinta 3 de 2", () => {
        expect(buildAutomationCells(src({ checkin: { completed: 3, total: 2, isCheckinCompleted: false } })).checkin!.count).toEqual({ done: 2, total: 2 })
    })

    it("sin conteo: el flag dice que NO está completo, así que nunca es verde; rojo si una verificación falló; en curso o sin empezar; sin identidad, «—»", () => {
        const done = [item({ providerSlug: "textract", automationName: "Identity Verification - Main Guest", status: "completed" })]
        expect(buildAutomationCells(src({ items: done })).checkin).toMatchObject({ state: "pending", summary: "check-in en curso" })
        const failed = [item({ providerSlug: "didit", automationName: "Identity Verification - Main Guest", status: "failed" })]
        expect(buildAutomationCells(src({ items: failed })).checkin).toMatchObject({ state: "failed", summary: "una verificación de identidad falló" })
        const notStarted = [item({ providerSlug: "textract", automationName: "Identity Verification - Main Guest", status: "not_started" })]
        expect(buildAutomationCells(src({ items: notStarted })).checkin!.state).toBe("idle")
        expect(buildAutomationCells(src({ items: [] })).checkin!.state).toBe("none")
    })
})

describe("Contrato — qué se firmó, con quién y cuándo", () => {
    it("readDigitalContract lee la forma observada; un tipo desconocido queda null", () => {
        expect(readDigitalContract({ digitalContract: { provider: "tufirma", status: "completed", signedAt: "2026-11-07T21:40:00Z", contractType: "guarantee_only" } }))
            .toMatchObject({ provider: "tufirma", status: "completed", contractType: "guarantee_only", notIssued: null })
        expect(readDigitalContract({ digitalContract: { contractType: "otro" } })!.contractType).toBeNull()
        expect(readDigitalContract({ digitalContract: { notIssued: { reason: "missing_document", detectedAt: "x" } } })!.notIssued).toEqual({ reason: "missing_document" })
        expect(readDigitalContract({})).toBeNull()
        expect(readDigitalContract(null)).toBeNull()
    })

    it("firmado: el tipo de contrato y el proveedor, aunque el estado de automatizaciones no haya llegado", () => {
        const contract = readDigitalContract({ digitalContract: { provider: "hitguest", status: "completed", signedAt: "2026-11-18 11:05:00", contractType: "agreement_only" } })
        const cell = buildAutomationCells(src({ contract, items: undefined })).contract!
        expect(cell).toMatchObject({ state: "success", note: "Firma nativa de HitGuest" })
        expect(cell.lines[0].text).toBe("Contrato de alquiler · firmado · 18 nov, 11:05")
    })

    it("sin tipo: «Contrato» a secas, nunca uno inventado", () => {
        const contract = readDigitalContract({ digitalContract: { provider: "hitguest", status: "completed", signedAt: null } })
        expect(buildAutomationCells(src({ contract })).contract!.lines[0].text).toBe("Contrato · firmado")
    })

    it("no se emitió: failed con qué revisar", () => {
        const contract = readDigitalContract({ digitalContract: { notIssued: { reason: "missing_document" } } })
        expect(buildAutomationCells(src({ contract })).contract).toMatchObject({ state: "failed", note: "Revisa el texto del contrato en la propiedad" })
    })

    it("enviado a firmar (requestedAt) con la firma sin correr: pendiente", () => {
        const contract = readDigitalContract({ digitalContract: { provider: "tufirma", requestedAt: "2026-11-18 09:00:00" } })
        const items = [item({ providerSlug: "tufirma", automationName: "Digital Signature for Contract", status: "pending" })]
        expect(buildAutomationCells(src({ contract, items })).contract).toMatchObject({ state: "pending", summary: "enviado a firmar", note: "TuFirma" })
    })

    it("sin contrato y sin firma configurada: «—»", () => {
        expect(buildAutomationCells(src({ items: [] })).contract!.state).toBe("none")
    })
})

describe("formatMoment y severidad", () => {
    it("hora de Bogotá sin zona se muestra tal cual; basura es null", () => {
        expect(formatMoment("2026-11-18 10:42:00")).toBe("18 nov, 10:42")
        expect(formatMoment("no es fecha")).toBeNull()
        expect(formatMoment(null)).toBeNull()
    })

    it("ordenar por severidad: falló, pendiente, todavía no corre, completado, no configurado", () => {
        const order = (["success", "none", "idle", "failed", "pending"] as const).slice().sort((a, b) => CELL_SEVERITY[a] - CELL_SEVERITY[b])
        expect(order).toEqual(["failed", "pending", "idle", "success", "none"])
    })
})

describe("auditoría 2026-11-19 — lo que el dato no dice no se afirma", () => {
    const guest = (name: string, status: string, lastError: string | null = null, over: Partial<AutomationStatusItem["guests"][number]> = {}) => ({
        guestUuid: name, name, isMainGuest: false, checkinCompleted: true, status, statusMessage: null, usageRecordId: null, lastError, lastErrorMessage: null, lastRunAt: null, canDispatch: false, canRedispatch: false, ...over,
    }) as AutomationStatusItem["guests"][number]

    it("un estado de entrega que el contrato no documenta (bounced) NO sale verde: pide revisión", () => {
        const delivery = readCheckinLinkDelivery({ checkinLinkSentAt: "2026-11-18T15:42:00Z", mailDeliveryStatus: "bounced" })
        expect(buildAutomationCells(src({ delivery })).link).toMatchObject({ state: "pending", summary: "un canal necesita revisión" })
    })

    it("correo marcado como spam: llegó, pero pide revisión (no «no se entregó»)", () => {
        const delivery = readCheckinLinkDelivery({ checkinLinkSentAt: "2026-11-18T15:42:00Z", mailDeliveryStatus: "complained" })
        const cell = buildAutomationCells(src({ delivery })).link!
        expect(cell.state).toBe("pending")
        expect(cell.lines[0].text).toMatch(/^Correo · marcado como spam/)
    })

    it("credenciales rechazadas sobre algo COMPLETADO no es «en pausa» (misma regla que el panel)", () => {
        const cells = buildAutomationCells(src({ items: [item({ status: "completed", lastError: "credentials_rejected" })] }))
        expect(cells.tra!.state).toBe("success")
        expect(cells.tra!.note).toBeUndefined()
    })

    it("por huésped: un huésped en pausa por credenciales es «en pausa» (no rojo) y la celda dice qué hacer", () => {
        const sire = item({ providerSlug: "sire_colombia", automationName: "SIRE Colombia — Check-in", status: "pending", isPerGuest: true,
            guests: [guest("Ana", "failed", "credentials_rejected"), guest("Luis", "completed")] })
        const cell = buildAutomationCells(src({ items: [sire] })).sireIn!
        expect(cell.state).toBe("pending")
        expect(cell.lines[0]).toEqual({ state: "pending", text: "Ana · en pausa: el proveedor rechazó las credenciales" })
        expect(cell.note).toBe("Actualiza las credenciales en la propiedad")
    })

    it("SIRE con todos los huéspedes «no aplica»: dice «no aplica», no «no configurado»", () => {
        const sire = item({ providerSlug: "sire_colombia", automationName: "SIRE Colombia — Check-in", status: "completed", isPerGuest: true,
            guests: [guest("Ana", "skipped"), guest("Luis", "skipped")] })
        const cell = buildAutomationCells(src({ items: [sire] })).sireIn!
        expect(cell).toMatchObject({ state: "none", summary: "no aplica" })
        expect(cellAccessibleName("sireIn", cell)).toBe("SIRE in: no aplica")
    })

    // Caso de soporte 2026-12-23 (reserva de Brenda): una extranjera y un
    // colombiano en una SIRE «solo extranjeros». Con el nacional en `skipped`,
    // la cuenta es de UNO y se pone verde cuando ese uno sale bien.
    it("SIRE con un nacional en «no aplica»: cuenta solo al extranjero, 0/1 sin enviar y 1/1 en verde al enviarse", () => {
        const sire = (status: string) => item({ providerSlug: "sire_colombia", automationName: "SIRE Colombia — Check-in", status: "not_started", isPerGuest: true,
            guests: [guest("Brenda", status), guest("Jhonatan", "skipped")] })
        const before = buildAutomationCells(src({ items: [sire("not_started")] })).sireIn!
        expect(before).toMatchObject({ state: "idle", count: { done: 0, total: 1 } })
        const after = buildAutomationCells(src({ items: [sire("completed")] })).sireIn!
        expect(after).toMatchObject({ state: "success", count: { done: 1, total: 1 } })
        expect(after.lines.map((l) => l.text)).toEqual(["Brenda · reportado"])
    })

    // Nota de backend 2026-12-22: textos redactados por el backend.
    it("SIRE: el error de un huésped usa `lastErrorMessage` antes que el código", () => {
        const text = "SIRE no se envió porque el huésped no tiene el check-in completo en esta reserva. Se puede reintentar cuando lo complete."
        const sire = item({ providerSlug: "sire_colombia", automationName: "SIRE Colombia — Check-in", status: "failed", isPerGuest: true,
            guests: [guest("Ana", "failed", "sire_guest_checkin_not_completed", { lastErrorMessage: text })] })
        expect(buildAutomationCells(src({ items: [sire] })).sireIn!.lines[0].text).toBe(`Ana · falló: ${text}`)
    })

    it("dos filas para la misma columna: un fallo de cualquiera manda (no se esconde detrás de la primera)", () => {
        const cells = buildAutomationCells(src({ items: [item({ status: "completed" }), item({ status: "failed" })] }))
        expect(cells.tra!.state).toBe("failed")
        expect(cells.tra!.lines).toHaveLength(2)
    })

    it("los códigos que la app ya traduce se dicen en palabras (saldo, credenciales, precio)", () => {
        const tra = buildAutomationCells(src({ items: [item({ status: "failed", lastError: "insufficient_balance" })] })).tra!
        expect(tra.lines[0].text).toBe("Falló: Saldo insuficiente. Recarga tu saldo para ejecutar esta automatización.")
        const asObject = buildAutomationCells(src({ items: [item({ status: "failed", lastError: { message: "insufficient_balance" } as unknown as string })] })).tra!
        expect(asObject.lines[0].text).toMatch(/Saldo insuficiente/)
    })

    it("contrato: la firma ya COMPLETADA no se pisa con «enviado a firmar»", () => {
        const contract = readDigitalContract({ digitalContract: { provider: "tufirma", requestedAt: "2026-11-18 09:00:00" } })
        const items = [item({ providerSlug: "tufirma", automationName: "Digital Signature for Contract", status: "completed" })]
        expect(buildAutomationCells(src({ contract, items })).contract!.state).toBe("success")
    })

    it("contrato enviado a firmar sin la automatización activa: «enviado a firmar», no «no configurado»", () => {
        const contract = readDigitalContract({ digitalContract: { provider: "tufirma", requestedAt: "2026-11-18 09:00:00" } })
        expect(buildAutomationCells(src({ contract, items: [] })).contract).toMatchObject({ state: "pending", summary: "enviado a firmar" })
    })

    it("contrato con un estado que no conocemos: ni «firmado» ni «enviado a firmar»; por revisar", () => {
        const revoked = readDigitalContract({ digitalContract: { provider: "tufirma", status: "revoked", signedAt: "2026-11-18 11:00:00" } })
        expect(buildAutomationCells(src({ contract: revoked, items: [] })).contract).toMatchObject({ state: "pending", summary: "por revisar" })
        const rejected = readDigitalContract({ digitalContract: { provider: "tufirma", status: "rejected", requestedAt: "2026-11-18 09:00:00" } })
        expect(buildAutomationCells(src({ contract: rejected, items: [] })).contract!.summary).toBe("por revisar")
    })

    it("fechas: todo en hora de Bogotá; un ISO con zona se convierte, la hora de pared se muestra tal cual", () => {
        // 15:42 UTC = 10:42 en Bogotá (UTC−5), sea cual sea la zona del navegador.
        expect(formatMoment("2026-11-18T15:42:00Z")).toBe("18 nov, 10:42")
        expect(formatMoment("2026-11-18T15:42:00.000000Z")).toBe("18 nov, 10:42")
        // La hora de pared no pasa por `Date`: no cae en un cambio de horario.
        expect(formatMoment("2026-03-29 02:30:00")).toBe("29 mar, 02:30")
    })
})

describe("Reporte PDF de huéspedes", () => {
    const pdf = (overrides: Partial<AutomationStatusItem>) => item({ providerSlug: "pdf_report", automationName: "Guest Report PDF", ...overrides })

    it("enviado: completado con su fecha y a quién va", () => {
        const cell = buildAutomationCells(src({ items: [pdf({ status: "completed", lastSuccessAt: "2026-11-18 12:00:00" })] })).pdf!
        expect(cell).toMatchObject({ state: "success", note: "Se envía por correo a los destinatarios de la propiedad" })
        expect(cell.lines[0].text).toBe("Completado · 18 nov, 12:00")
        expect(cellAccessibleName("pdf", cell)).toBe("Reporte de huéspedes: completado")
    })

    it("falló con el check-in completo: dice que se puede reenviar desde la ficha", () => {
        const cell = buildAutomationCells(src({ items: [pdf({ status: "failed", reservationCheckinCompleted: true })] })).pdf!
        expect(cell).toMatchObject({ state: "failed", note: "Puedes reenviarlo desde la ficha de la reserva" })
    })

    it("sin la automatización: «—» («no configurado»), y cargando mientras no llega el estado", () => {
        expect(buildAutomationCells(src({ items: [] })).pdf).toMatchObject({ state: "none" })
        expect(buildAutomationCells(src({ items: undefined })).pdf).toBeNull()
    })
})

describe("Link — a quién salió y por qué canales", () => {
    it("cada línea dice el destinatario (correo o teléfono) y la OTA dice por dónde", () => {
        const delivery = readCheckinLinkDelivery({
            checkinLinkSentAt: "2026-11-18T15:42:00Z", checkinLinkSentTo: "ana@correo.com", mailDeliveryStatus: "delivered",
            checkinLinkWhatsappSentAt: "2026-11-18T15:42:00Z", checkinLinkWhatsappTo: "+573001234567", whatsappDeliveryStatus: "delivered",
            checkinLinkOtaSentAt: "2026-11-18T15:43:00Z", checkinLinkOtaVia: "kunas_pms",
        })
        const cell = buildAutomationCells(src({ delivery, items: [item({ providerSlug: "whatsapp_checkin_link", automationName: "Check-in Link Delivery", status: "completed" })] })).link!
        expect(cell.lines.map((l) => l.text)).toEqual([
            "WhatsApp · entregado · 18 nov, 10:42 · a +573001234567",
            "Correo · entregado · 18 nov, 10:42 · a ana@correo.com",
            "Mensaje en la OTA · publicado · 18 nov, 10:43 · vía Kunas",
        ])
    })

    it("sin automatización de envío: dice que la reserva envía solo por correo (no hay que revisar la configuración)", () => {
        const delivery = readCheckinLinkDelivery({ checkinLinkSentAt: "2026-11-18T15:42:00Z" })
        expect(buildAutomationCells(src({ delivery, items: [] })).link!.note).toBe("Esta reserva envía el link solo por correo: no tiene WhatsApp ni OTA activos")
        expect(buildAutomationCells(src({ items: [] })).link!.note).toBe("Esta reserva envía el link solo por correo: no tiene WhatsApp ni OTA activos")
    })

    it("si ya salió por WhatsApp, la nota de «solo correo» no aparece aunque la automatización ya no esté", () => {
        const delivery = readCheckinLinkDelivery({ checkinLinkWhatsappSentAt: "2026-11-18T15:42:00Z", whatsappDeliveryStatus: "read" })
        expect(buildAutomationCells(src({ delivery, items: [] })).link!.note).toBeUndefined()
    })
})

describe("visibleCellKeys — solo las columnas que la cuenta usa", () => {
    it("sin certeza sobre la cuenta (null): todas; nunca se oculta por no saber", () => {
        expect(visibleCellKeys(null, [])).toEqual(["link", "checkin", "contract", "code", "tra", "sireIn", "sireOut", "pdf"])
        expect(visibleCellKeys(undefined, [])).toHaveLength(8)
    })

    it("Link y Check-in siempre; el resto según los proveedores de la cuenta; SIRE cuenta para entrada y salida", () => {
        expect(visibleCellKeys(new Set(["textract", "tra_colombia", "sire_colombia"]), [])).toEqual(["link", "checkin", "tra", "sireIn", "sireOut"])
        expect(visibleCellKeys(new Set(), [])).toEqual(["link", "checkin"])
        expect(visibleCellKeys(new Set(["tufirma", "pdf_report"]), [])).toEqual(["link", "checkin", "contract", "pdf"])
    })

    it("una fila donde la automatización YA CORRIÓ la muestra aunque la cuenta no la tenga activa (portafolio viejo)", () => {
        const rows = [{ automationItems: [{ providerSlug: "ttlock", automationName: "Smart Lock Codes", status: "completed" as const }], digitalContract: readDigitalContract({ digitalContract: { status: "completed" } }) }]
        expect(visibleCellKeys(new Set(), rows)).toEqual(["link", "checkin", "contract", "code"])
    })

    it("un `not_started` no cuenta: el estado por reserva lista automatizaciones apagadas que nunca van a correr", () => {
        const rows = [{ automationItems: [{ providerSlug: "tra_colombia", automationName: "TRA Colombia", status: "not_started" as const }] }]
        expect(visibleCellKeys(new Set(), rows)).toEqual(["link", "checkin"])
    })
})

describe("automatizaciones apagadas en la propiedad de la reserva", () => {
    const off = new Set(["tra_colombia", "pdf_report", "textract", "hitguest_signature"])

    it("apagada y sin correr: no es «todavía no corre» (nunca va a correr); dice que está apagada en la propiedad", () => {
        const cells = buildAutomationCells(src({ inactiveSlugs: off, items: [
            item({ status: "not_started" }),
            item({ providerSlug: "pdf_report", automationName: "Guest Report PDF", status: "not_started" }),
            item({ providerSlug: "hitguest_signature", automationName: "Digital Signature for Contract", status: "not_started" }),
        ] }))
        expect(cells.tra).toMatchObject({ state: "none", summary: "apagada en la propiedad" })
        expect(cells.tra!.lines[0].text).toBe("Está apagada en la propiedad de esta reserva")
        expect(cells.pdf).toMatchObject({ state: "none", summary: "apagada en la propiedad" })
        expect(cells.contract).toMatchObject({ state: "none", summary: "apagada en la propiedad" })
        expect(cellAccessibleName("tra", cells.tra!)).toBe("TRA: apagada en la propiedad")
    })

    it("la identidad apagada en la propiedad y sin conteo: Check-in lo dice", () => {
        const cells = buildAutomationCells(src({ inactiveSlugs: off, items: [item({ providerSlug: "textract", automationName: "Identity Verification - Main Guest", status: "not_started" })] }))
        expect(cells.checkin).toMatchObject({ state: "none", summary: "apagada en la propiedad" })
    })

    it("apagada en la propiedad pero YA corrió en esta reserva: manda la reserva (una excepción del alojamiento pudo encenderla)", () => {
        const cells = buildAutomationCells(src({ inactiveSlugs: off, items: [item({ status: "completed" })] }))
        expect(cells.tra!.state).toBe("success")
    })

    it("sin dato de la propiedad: igual que siempre, «todavía no corre»", () => {
        expect(buildAutomationCells(src({ items: [item({ status: "not_started" })] })).tra!.state).toBe("idle")
    })
})


// Soporte 2026-12-24 (reserva de Victor Hugo, 356): la TRA programada de las
// 22:00 no salió porque faltaba el check-in, y la celda seguía en blanco.
describe("bloqueada (nota backend 2026-12-24)", () => {
    const MENSAJE = "1 de 10 huéspedes completaron el check-in."
    const guest = (name: string, status: string, over: Partial<AutomationStatusItem["guests"][number]> = {}) => ({
        guestUuid: name, name, isMainGuest: false, checkinCompleted: false, status, statusMessage: null, usageRecordId: null, lastError: null, lastErrorMessage: null, lastRunAt: null, canDispatch: false, canRedispatch: false, ...over,
    }) as AutomationStatusItem["guests"][number]

    it("TRA bloqueada es rojo, con el porqué del backend y sin hora", () => {
        const tra = buildAutomationCells(src({ items: [item({ status: "blocked", lastError: "checkin_not_completed", lastErrorMessage: MENSAJE })] })).tra!
        expect(tra.state).toBe("failed")
        expect(tra.lines).toEqual([{ state: "failed", text: `Bloqueada: ${MENSAJE}` }])
        expect(cellAccessibleName("tra", tra)).toBe("TRA: bloqueada")
    })

    it("sin texto del backend, traduce el código; sin nada, solo «Bloqueada»", () => {
        const coded = buildAutomationCells(src({ items: [item({ status: "blocked", lastError: "property_inactive" })] })).tra!
        expect(coded.lines[0].text).toBe("Bloqueada: Ya debía enviarse, pero la propiedad está inactiva. Se envía sola cuando se active.")
        const bare = buildAutomationCells(src({ items: [item({ status: "blocked" })] })).tra!
        expect(bare).toMatchObject({ state: "failed", lines: [{ state: "failed", text: "Bloqueada" }] })
    })

    it("SIRE por huésped bloqueada: rojo aunque los huéspedes digan «todavía no», con la cuenta y el porqué primero", () => {
        const sire = item({ providerSlug: "sire_colombia", automationName: "SIRE Colombia — Check-in", status: "blocked", lastErrorMessage: MENSAJE, isPerGuest: true,
            guests: [guest("Victor", "not_started"), guest("Ana", "completed"), guest("Luis", "skipped")] })
        const cell = buildAutomationCells(src({ items: [sire] })).sireIn!
        expect(cell).toMatchObject({ state: "failed", summary: "bloqueada", count: { done: 1, total: 2 } })
        expect(cell.lines.map((l) => l.text)).toEqual([`Bloqueada: ${MENSAJE}`, "Victor · todavía no", "Ana · reportado"])
        expect(cellAccessibleName("sireIn", cell)).toBe("SIRE in: bloqueada")
    })

    it("SIRE bloqueada con solo «no aplica» en guests[] sigue roja: en «solo extranjeros» los desconocidos no vienen", () => {
        const sire = item({ providerSlug: "sire_colombia", automationName: "SIRE Colombia — Check-in", status: "blocked", lastErrorMessage: MENSAJE, isPerGuest: true,
            guests: [guest("Luis", "skipped")] })
        const cell = buildAutomationCells(src({ items: [sire] })).sireIn!
        expect(cell.state).toBe("failed")
        expect(cell.count).toBeUndefined()
        expect(cell.lines).toEqual([{ state: "failed", text: `Bloqueada: ${MENSAJE}` }])
    })

    it("un huésped bloqueado es rojo y muestra su porqué", () => {
        const sire = item({ providerSlug: "sire_colombia", automationName: "SIRE Colombia — Check-in", status: "pending", isPerGuest: true,
            guests: [guest("Victor", "blocked", { lastErrorMessage: "Falta su check-in." }), guest("Ana", "completed")] })
        const cell = buildAutomationCells(src({ items: [sire] })).sireIn!
        expect(cell.state).toBe("failed")
        expect(cell.lines[0]).toEqual({ state: "failed", text: "Victor · bloqueado: Falta su check-in." })
    })
})
