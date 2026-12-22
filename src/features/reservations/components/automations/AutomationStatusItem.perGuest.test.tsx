import { describe, it, expect, vi } from "vitest"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { AutomationStatusItem } from "./AutomationStatusItem"
import { automationActionKey } from "@/features/reservations/hooks/useAutomationStatus"
import type { AutomationGuestStatus, AutomationStatusItem as Item } from "@/features/properties/types/automation"

function guest(uuid: string, name: string, over: Partial<AutomationGuestStatus> = {}): AutomationGuestStatus {
    return {
        guestUuid: uuid, name, isMainGuest: false, checkinCompleted: true, status: "not_started",
        usageRecordId: null, lastError: null, lastRunAt: null, canDispatch: false, canRedispatch: false, ...over,
    }
}

const SIRE: Item = {
    automationUuid: "sire", automationName: "SIRE Colombia", providerSlug: "sire_colombia", status: "failed",
    lastError: null, lastRunAt: null, usageRecordId: 99, contractPdfPath: null, wasSuccessful: false,
    lastSuccessAt: null, requiresCheckin: null, redispatchRequiresCheckin: null, canManualDispatch: true,
    reservationCheckinCompleted: true, mainGuestCheckinCompleted: true, canDispatch: true, canRedispatch: true, dispatchBlockedMessage: null,
    isPerGuest: true,
    guests: [
        guest("g-ana", "Ana Pérez", { isMainGuest: true, status: "failed", usageRecordId: 11, canRedispatch: true, lastError: "timeout" }),
        guest("g-luis", "Luis Gómez", { canDispatch: true }),
        guest("g-co", "Carla Ortiz", { status: "skipped" }),
    ],
}

function renderItem(over: Partial<Parameters<typeof AutomationStatusItem>[0]> = {}) {
    const handlers = { onRedispatch: vi.fn(), onDispatch: vi.fn(), onResendPdf: vi.fn(), onViewHistory: vi.fn() }
    render(
        <AutomationStatusItem
            item={SIRE}
            reservationUuid="res-1"
            now={Date.now()}
            redispatchingKeys={new Set()}
            dispatchingKeys={new Set()}
            cooldownUntil={{}}
            {...handlers}
            {...over}
        />,
    )
    return handlers
}

describe("AutomationStatusItem — automatización por huésped (contrato 2026-10-27 §2.4–2.5)", () => {
    it("una subfila por huésped al que aplica, con su estado; el `skipped` no se lista", () => {
        renderItem()
        const list = screen.getByRole("list", { name: /Huéspedes de/ })
        const rows = within(list).getAllByRole("listitem")
        expect(rows).toHaveLength(2)
        expect(rows[0]).toHaveTextContent("Ana Pérez")
        expect(rows[0]).toHaveTextContent("Titular")
        expect(rows[0]).toHaveTextContent("Fallido")
        expect(rows[1]).toHaveTextContent("Luis Gómez")
        expect(screen.queryByText("Carla Ortiz")).not.toBeInTheDocument()
    })

    // Soporte 2026-12-23 (reserva de Jessica): todos nacionales en una SIRE
    // «solo extranjeros». Sin nombres; queda el aviso del backend.
    it("si a ningún huésped le aplica, no hay lista y habla el aviso del backend", () => {
        const message = "Esta automatización no aplica a ningún huésped de la reserva con el check-in completo."
        renderItem({ item: { ...SIRE, status: "not_started", canDispatch: false, canRedispatch: false, dispatchBlockedMessage: message,
            guests: [guest("g-1", "Claudia Gómez", { status: "skipped" }), guest("g-2", "Albeiro Gómez", { status: "skipped" })] } })
        expect(screen.queryByRole("list", { name: /Huéspedes de/ })).not.toBeInTheDocument()
        expect(screen.queryByText("Claudia Gómez")).not.toBeInTheDocument()
        expect(screen.getByText(message)).toBeInTheDocument()
    })

    it("cada huésped tiene SU acción, según los permisos del backend", async () => {
        const handlers = renderItem()
        const user = userEvent.setup()
        await user.click(screen.getByRole("button", { name: "Reintentar para Ana Pérez" }))
        expect(handlers.onRedispatch).toHaveBeenCalledWith(SIRE, SIRE.guests[0])
        await user.click(screen.getByRole("button", { name: "Despachar para Luis Gómez" }))
        expect(handlers.onDispatch).toHaveBeenCalledWith(SIRE, SIRE.guests[1])
        expect(screen.queryByRole("button", { name: /para Carla Ortiz/ })).toBeNull()
    })

    it("arriba solo queda «Despachar pendientes» (sin huésped); el reintento es por huésped", async () => {
        const handlers = renderItem()
        await userEvent.setup().click(screen.getByRole("button", { name: /Despachar pendientes/ }))
        expect(handlers.onDispatch).toHaveBeenCalledWith(SIRE)
        expect(screen.queryByRole("button", { name: /^Reintentar$/ })).toBeNull()
    })

    it("el enfriamiento de un huésped no bloquea al otro", () => {
        renderItem({ cooldownUntil: { [automationActionKey("sire", "g-ana")]: Date.now() + 120_000 } })
        expect(screen.getByRole("button", { name: "Reintentar para Ana Pérez" })).toBeDisabled()
        expect(screen.getByRole("button", { name: "Despachar para Luis Gómez" })).toBeEnabled()
    })
})

describe("AutomationStatusItem — error de la última ejecución", () => {
    it("se muestra con el aviso compartido: error compacto y fijo (no interrumpe al lector)", () => {
        renderItem({ item: { ...SIRE, isPerGuest: false, guests: [], lastError: "El servicio de SIRE no respondió" } })
        const notice = screen.getByText(/El servicio de SIRE no respondió/).closest("[data-slot=feedback-banner]")
        expect(notice).toHaveAttribute("data-tone", "danger")
        expect(notice).toHaveAttribute("data-mode", "static")
        expect(notice).toHaveAttribute("data-density", "compact")
        expect(notice).not.toHaveAttribute("role")
    })
})

describe("AutomationStatusItem — en pausa por credenciales rechazadas (nota backend 2026-11-11)", () => {
    const TRA: Item = {
        ...SIRE, automationUuid: "tra", automationName: "TRA", providerSlug: "tra_colombia",
        status: "pending", lastError: "credentials_rejected", isPerGuest: false, guests: [],
    }

    it("aunque llegue como pending: pastilla «En pausa», aviso con el enlace a la propiedad y sin despachar", () => {
        renderItem({ item: TRA, credentialsPaused: true, propertyUuid: "prop-1" })
        expect(screen.getByText("En pausa")).toBeInTheDocument()
        expect(screen.queryByText("Procesando")).toBeNull()
        expect(screen.getByText(/proveedor rechazó las credenciales/)).toBeInTheDocument()
        expect(screen.getByRole("link", { name: /Actualizar credenciales/ })).toHaveAttribute("href", "/dashboard/properties/prop-1?tab=automations")
        expect(screen.queryByRole("button", { name: /Reintentar|Disparar|Despachar/ })).toBeNull()
    })

    it("también con status failed: el aviso de pausa reemplaza al error genérico", () => {
        renderItem({ item: { ...TRA, status: "failed" }, credentialsPaused: true, propertyUuid: "prop-1" })
        expect(screen.getAllByText(/proveedor rechazó las credenciales/)).toHaveLength(1)
        expect(screen.queryByRole("button", { name: /Reintentar/ })).toBeNull()
    })

    it("por huésped: sin botones en las filas y el que ya terminó conserva su estado", () => {
        const item: Item = {
            ...SIRE,
            guests: [
                guest("g-ana", "Ana Pérez", { status: "pending", lastError: "credentials_rejected", canRedispatch: true, usageRecordId: 11 }),
                guest("g-luis", "Luis Gómez", { status: "completed" }),
            ],
        }
        renderItem({ item, credentialsPaused: true, propertyUuid: "prop-1" })
        const rows = within(screen.getByRole("list", { name: /Huéspedes de/ })).getAllByRole("listitem")
        expect(rows[0]).toHaveTextContent("En pausa")
        expect(rows[1]).toHaveTextContent("Completado")
        expect(screen.queryByRole("button", { name: /para Ana Pérez|Despachar pendientes/ })).toBeNull()
        expect(screen.getByRole("link", { name: /Actualizar credenciales/ })).toBeInTheDocument()
    })

    it("sin la propiedad, el aviso va sin enlace (nunca a una URL rota)", () => {
        renderItem({ item: TRA, credentialsPaused: true })
        expect(screen.getByText(/proveedor rechazó las credenciales/)).toBeInTheDocument()
        expect(screen.queryByRole("link", { name: /Actualizar credenciales/ })).toBeNull()
    })

    it("en pausa no se muestra el candado del check-in: el arreglo es guardar las credenciales", () => {
        renderItem({
            item: { ...TRA, status: "not_started", lastError: null, canDispatch: false, requiresCheckin: "reservation", reservationCheckinCompleted: false },
            credentialsPaused: true,
            propertyUuid: "prop-1",
        })
        expect(screen.queryByText(/Todos los huéspedes deben completar el check-in/)).toBeNull()
    })

    it("un huésped completado conserva su estado aunque arrastre el código", () => {
        const item: Item = { ...SIRE, guests: [guest("g-ana", "Ana Pérez", { status: "completed", lastError: "credentials_rejected" })] }
        renderItem({ item, credentialsPaused: true, propertyUuid: "prop-1" })
        const rows = within(screen.getByRole("list", { name: /Huéspedes de/ })).getAllByRole("listitem")
        expect(rows[0]).toHaveTextContent("Completado")
    })
})

describe("AutomationStatusItem — dispatchBlockedMessage (nota backend 2026-12-19)", () => {
    const SALIDA = "El reporte de salida a SIRE solo se puede enviar desde el día de salida de la reserva."
    const blocked: Item = {
        ...SIRE,
        automationName: "SIRE — Check-out",
        status: "not_started",
        usageRecordId: null,
        canDispatch: false,
        canRedispatch: false,
        dispatchBlockedMessage: SALIDA,
        guests: [guest("g-ana", "Ana Pérez", { isMainGuest: true })],
    }

    it("sin despacho posible, dice por qué con el texto del backend y no ofrece el botón", () => {
        renderItem({ item: blocked })
        expect(screen.getByText(SALIDA)).toBeInTheDocument()
        expect(screen.queryByRole("button", { name: /Despachar/ })).toBeNull()
    })

    it("el texto del backend manda sobre el aviso que deduce el front del check-in", () => {
        renderItem({ item: { ...blocked, requiresCheckin: "reservation", reservationCheckinCompleted: false } })
        expect(screen.getByText(SALIDA)).toBeInTheDocument()
        expect(screen.queryByText(/deben completar el check-in/)).toBeNull()
    })

    it("con despacho posible no se muestra aunque llegue texto", () => {
        renderItem({ item: { ...blocked, canDispatch: true } })
        expect(screen.queryByText(SALIDA)).toBeNull()
    })

    it("en un proveedor sin despacho manual no se muestra", () => {
        renderItem({ item: { ...blocked, canManualDispatch: false } })
        expect(screen.queryByText(SALIDA)).toBeNull()
    })
})
