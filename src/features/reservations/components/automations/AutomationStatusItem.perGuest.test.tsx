import { describe, it, expect, vi } from "vitest"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { AutomationStatusItem } from "./AutomationStatusItem"
import { automationActionKey } from "@/features/reservations/hooks/useAutomationStatus"
import type { AutomationGuestStatus, AutomationStatusItem as Item } from "@/features/properties/types/automation"

function guest(uuid: string, name: string, over: Partial<AutomationGuestStatus> = {}): AutomationGuestStatus {
    return {
        guestUuid: uuid, name, isMainGuest: false, checkinCompleted: true, status: "not_started",
        statusMessage: null, usageRecordId: null, lastError: null, lastErrorMessage: null, lastRunAt: null, canDispatch: false, canRedispatch: false, ...over,
    }
}

const SIRE: Item = {
    automationUuid: "sire", automationName: "SIRE Colombia", providerSlug: "sire_colombia", status: "failed",
    lastError: null, lastErrorMessage: null, lastRunAt: null, usageRecordId: 99, contractPdfPath: null, wasSuccessful: false,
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
    it("una subfila por huésped al que aplica, con su estado; el `skipped` va aparte, en una línea", () => {
        renderItem()
        const list = screen.getByRole("list", { name: /Huéspedes de/ })
        const rows = within(list).getAllByRole("listitem")
        expect(rows).toHaveLength(2)
        expect(rows[0]).toHaveTextContent("Ana Pérez")
        expect(rows[0]).toHaveTextContent("Titular")
        expect(rows[0]).toHaveTextContent("Fallido")
        expect(rows[1]).toHaveTextContent("Luis Gómez")
        expect(within(list).queryByText("Carla Ortiz")).not.toBeInTheDocument()
        // Sin texto del backend, la línea dice «No aplica».
        const skipped = screen.getByRole("list", { name: /a los que no aplica/ })
        expect(within(skipped).getByRole("listitem")).toHaveTextContent("Carla Ortiz · No aplica")
    })

    // Nota de backend 2026-12-22: el porqué de cada `skipped` llega redactado.
    // El caso que pide acción (falta la nacionalidad) se ve igual que los demás:
    // el front no los distingue por el texto.
    it("cada huésped que no aplica muestra el porqué del backend", () => {
        renderItem({ item: { ...SIRE, guests: [
            guest("g-b", "Brenda Ruiz", { isMainGuest: true }),
            guest("g-j", "Jhonatan Díaz", { status: "skipped", statusMessage: "No aplica: es solo para huéspedes extranjeros." }),
            guest("g-c", "Carolina Ríos", { status: "skipped", statusMessage: "No se envía: falta la nacionalidad del huésped." }),
        ] } })
        expect(within(screen.getByRole("list", { name: /Huéspedes de/ })).getAllByRole("listitem")).toHaveLength(1)
        const lines = within(screen.getByRole("list", { name: /a los que no aplica/ })).getAllByRole("listitem")
        expect(lines.map((li) => li.textContent)).toEqual([
            "Jhonatan Díaz · No aplica: es solo para huéspedes extranjeros.",
            "Carolina Ríos · No se envía: falta la nacionalidad del huésped.",
        ])
        expect(screen.queryByRole("button", { name: /para (Jhonatan|Carolina)/ })).toBeNull()
    })

    it("un huésped listado con `statusMessage` lo muestra bajo su nombre", () => {
        renderItem({ item: { ...SIRE, guests: [guest("g-1", "Ana Pérez", { statusMessage: "Esperando a que termine el check-in." })] } })
        const row = within(screen.getByRole("list", { name: /Huéspedes de/ })).getByRole("listitem")
        expect(row).toHaveTextContent("Esperando a que termine el check-in.")
    })

    // El código nuevo `sire_guest_checkin_not_completed` no está en la tabla
    // local: sin el texto del backend se habría visto crudo.
    it("el error de un huésped usa el texto del backend antes que la traducción local", () => {
        const text = "SIRE no se envió porque el huésped no tiene el check-in completo en esta reserva. Se puede reintentar cuando lo complete."
        renderItem({ item: { ...SIRE, guests: [guest("g-1", "Ana Pérez", { status: "failed", canRedispatch: true, usageRecordId: 1,
            lastError: "sire_guest_checkin_not_completed", lastErrorMessage: text })] } })
        expect(screen.getByText(text)).toBeInTheDocument()
        expect(screen.queryByText("sire_guest_checkin_not_completed")).not.toBeInTheDocument()
    })

    it("sin texto del backend, el error del huésped sigue saliendo de la traducción local", () => {
        renderItem({ item: { ...SIRE, guests: [guest("g-1", "Ana Pérez", { status: "failed", lastError: "insufficient_balance" })] } })
        expect(screen.getByText(/Saldo insuficiente/)).toBeInTheDocument()
    })

    // Soporte 2026-12-23 (reserva de Jessica): todos nacionales en una SIRE
    // «solo extranjeros». Sin nombres; queda el aviso del backend.
    it("si a ningún huésped le aplica, no hay lista de reporte y habla el aviso del backend", () => {
        const message = "Esta automatización no aplica a ningún huésped de la reserva con el check-in completo."
        renderItem({ item: { ...SIRE, status: "not_started", canDispatch: false, canRedispatch: false, dispatchBlockedMessage: message,
            guests: [guest("g-1", "Claudia Gómez", { status: "skipped" }), guest("g-2", "Albeiro Gómez", { status: "skipped" })] } })
        expect(screen.queryByRole("list", { name: /Huéspedes de/ })).not.toBeInTheDocument()
        // Los nombres siguen, en gris, con su «No aplica»; el aviso del backend manda.
        const lines = within(screen.getByRole("list", { name: /a los que no aplica/ })).getAllByRole("listitem")
        expect(lines.map((li) => li.textContent)).toEqual(["Claudia Gómez · No aplica", "Albeiro Gómez · No aplica"])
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

describe("AutomationStatusItem — bloqueada (nota backend 2026-12-24)", () => {
    const MENSAJE = "1 de 10 huéspedes completaron el check-in."
    const TRA: Item = {
        ...SIRE,
        automationUuid: "tra", automationName: "TRA Colombia", providerSlug: "tra_colombia",
        status: "blocked", lastError: "checkin_not_completed", lastErrorMessage: MENSAJE,
        lastRunAt: null, usageRecordId: null, wasSuccessful: false,
        canDispatch: false, canRedispatch: false, isPerGuest: false, guests: [],
    }

    it("pastilla «Bloqueada», el porqué del backend y ningún botón de reintentar o despachar", () => {
        renderItem({ item: TRA })
        expect(screen.getByText("Bloqueada").closest("[data-slot=status-pill]")).toHaveAttribute("data-tone", "danger")
        expect(screen.getByText(MENSAJE)).toBeInTheDocument()
        expect(screen.queryByText(/Última ejecución/)).toBeNull()
        expect(screen.queryByRole("button", { name: /Reintentar|Despachar/ })).toBeNull()
    })

    it("sin texto del backend, traduce el código", () => {
        renderItem({ item: { ...TRA, lastErrorMessage: null, lastError: "main_guest_checkin_not_completed" } })
        expect(screen.getByText(/el huésped principal no completó su check-in/)).toBeInTheDocument()
    })

    it("sin texto ni código, igual dice que está frenada", () => {
        renderItem({ item: { ...TRA, lastErrorMessage: null, lastError: null } })
        expect(screen.getByText("Ya debía enviarse, pero algo la está frenando.")).toBeInTheDocument()
    })

    it("por huésped: el aviso de la automatización va igual, y la fila bloqueada muestra su porqué", () => {
        renderItem({ item: {
            ...TRA, providerSlug: "sire_colombia", automationName: "SIRE — Check-in", isPerGuest: true,
            guests: [
                guest("g-v", "Victor Ardila", { isMainGuest: true, status: "blocked", lastErrorMessage: "Falta su check-in." }),
                guest("g-n", "Nadia Ríos", { status: "skipped" }),
            ],
        } })
        expect(screen.getByText(MENSAJE)).toBeInTheDocument()
        const row = within(screen.getByRole("list", { name: /Huéspedes de/ })).getByRole("listitem")
        expect(row).toHaveTextContent("Bloqueada")
        expect(row).toHaveTextContent("Falta su check-in.")
        expect(screen.getByRole("list", { name: /a los que no aplica/ })).toHaveTextContent("Nadia Ríos · No aplica")
    })

    it("un fallo común también usa el texto del backend antes que la traducción", () => {
        renderItem({ item: { ...TRA, status: "failed", lastError: "insufficient_balance", lastErrorMessage: "Sin saldo." } })
        expect(screen.getByText("Sin saldo.")).toBeInTheDocument()
        expect(screen.queryByText(/Recarga tu saldo/)).toBeNull()
    })
})
