import { describe, it, expect } from "vitest"
import { render, screen, fireEvent, within } from "@testing-library/react"
import type { Reservation } from "@/types"
import type { AutomationStatusItem } from "@/features/properties/types/automation"
import { DataTable } from "@/components/shared/data-table"
import { getColumns } from "./columns"
import { DEFAULT_SORTING } from "./reservation-sorting"

/**
 * La tabla de Operaciones no ordenaba nada: `DataTable` ya montaba
 * `getSortedRowModel()`, pero los encabezados eran texto plano sin control que
 * lo disparara, así que las filas salían en el orden de `GET /reservations`
 * (inserción / created_at) — un criterio que la tabla ni siquiera muestra.
 */
const makeReservation = (
    id: string,
    guestName: string,
    checkIn: string,
    overrides: Partial<Reservation> = {},
): Reservation => ({
    id,
    guestName,
    email: `${id}@example.com`,
    propertyName: "Habitare Cristales",
    unitName: "H402",
    checkIn: new Date(checkIn),
    checkOut: new Date(checkIn),
    nights: 3,
    status: "CONFIRMED",
    source: "Direct",
    totalPrice: 180,
    ...overrides,
    // Como `withStatus` fuera de una preparación: se ordena por el valor vivo.
    automationStatusForSort: overrides.automationStatusForSort ?? overrides.automationStatus,
    automationItemsForSort: overrides.automationItemsForSort ?? overrides.automationItems,
}) as Reservation

/** Un ítem de `automation-status` con lo mínimo para una celda. */
const statusItem = (providerSlug: string, automationName: string, status: AutomationStatusItem["status"]) => ({
    automationUuid: `${providerSlug}-${status}`, automationName, providerSlug, status,
    lastError: null, lastErrorMessage: null, lastRunAt: null, usageRecordId: null, contractPdfPath: null, wasSuccessful: status === "completed",
    lastSuccessAt: null, requiresCheckin: null, redispatchRequiresCheckin: null, canManualDispatch: false,
    isPerGuest: false, guests: [], reservationCheckinCompleted: false, mainGuestCheckinCompleted: false,
    canDispatch: false, canRedispatch: false, dispatchBlockedMessage: null,
}) as AutomationStatusItem

const ROWS: Reservation[] = [
    makeReservation("r1", "Bruno Perez", "2026-07-23"),
    makeReservation("r2", "ana torres", "2026-08-05"),
    makeReservation("r3", "Álvarez Diaz", "2026-07-30"),
]

/** Nombres de huésped en el orden en que la tabla los está pintando. */
function renderedGuests(): string[] {
    // Solo el cuerpo: el encabezado tiene dos filas (grupos y columnas).
    const rows = within(screen.getAllByRole("rowgroup")[1]).getAllByRole("row")
    return rows.map((r) => within(r).getAllByRole("cell")[0].textContent ?? "")
}

function renderTable() {
    return render(
        <DataTable
            columns={getColumns()}
            data={ROWS}
            defaultSorting={[...DEFAULT_SORTING]}
        />,
    )
}

describe("ordenamiento de la tabla de reservas", () => {
    it("arranca ordenada por check-in y no por el orden del backend", () => {
        renderTable()
        // DEFAULT_SORTING es checkIn descendente: 5 ago, 30 jul, 23 jul.
        const guests = renderedGuests()
        expect(guests[0]).toContain("ana torres")
        expect(guests[1]).toContain("Álvarez Diaz")
        expect(guests[2]).toContain("Bruno Perez")
    })

    it("anuncia la columna ordenada a un lector de pantalla", () => {
        renderTable()
        const fechas = screen.getByRole("columnheader", { name: /FECHAS/i })
        expect(fechas).toHaveAttribute("aria-sort", "descending")

        const huesped = screen.getByRole("columnheader", { name: /HUÉSPED \//i })
        expect(huesped).toHaveAttribute("aria-sort", "none")
    })

    it("reordena al hacer clic en el título de la columna", () => {
        renderTable()
        fireEvent.click(screen.getByRole("button", { name: /HUÉSPED \//i }))

        // Ascendente, con acentos y minúsculas tratados como los lee una persona.
        const guests = renderedGuests()
        expect(guests[0]).toContain("Álvarez Diaz")
        expect(guests[1]).toContain("ana torres")
        expect(guests[2]).toContain("Bruno Perez")
    })

    it("invierte el sentido en el segundo clic", () => {
        renderTable()
        const header = screen.getByRole("button", { name: /HUÉSPED \//i })
        fireEvent.click(header)
        fireEvent.click(header)

        expect(
            screen.getByRole("columnheader", { name: /HUÉSPED \//i }),
        ).toHaveAttribute("aria-sort", "descending")
        expect(renderedGuests()[0]).toContain("Bruno Perez")
    })

    it("ordena por fecha de check-in de más antigua a más reciente al invertir", () => {
        renderTable()
        // Ya está en desc por defecto; un clic la pasa a asc.
        fireEvent.click(screen.getByRole("button", { name: /FECHAS/i }))

        const guests = renderedGuests()
        expect(guests[0]).toContain("Bruno Perez")   // 23 jul
        expect(guests[2]).toContain("ana torres")    // 5 ago
    })

    // El ordenamiento NO es un filtro: no puede quitar filas.
    it("conserva todas las filas al reordenar", () => {
        renderTable()
        fireEvent.click(screen.getByRole("button", { name: /HUÉSPED \//i }))
        expect(renderedGuests()).toHaveLength(ROWS.length)
    })

    it("no ofrece ordenar columnas sin un criterio único", () => {
        renderTable()
        expect(
            within(screen.getByRole("columnheader", { name: /REPORTES/i })).queryByRole("button"),
        ).toBeNull()
        expect(
            within(screen.getByRole("columnheader", { name: /ACCIONES/i })).queryByRole("button"),
        ).toBeNull()
    })

    it("ordena la columna CONTRATO por severidad: lo que falló primero, luego lo pendiente, lo firmado después", () => {
        const sign = (status: AutomationStatusItem["status"]) => [statusItem("hitguest_signature", "Digital Signature for Contract", status)]
        const withContracts: Reservation[] = [
            makeReservation("c1", "Firmado Uno", "2026-08-01", { automationItems: sign("completed") }),
            makeReservation("c2", "Pendiente Dos", "2026-08-02", { automationItems: sign("pending") }),
            makeReservation("c3", "Fallido Tres", "2026-08-03", { automationItems: sign("failed") }),
        ]
        render(<DataTable columns={getColumns()} data={withContracts} />)
        fireEvent.click(screen.getByRole("button", { name: "Contrato" }))

        expect(renderedGuests().map((g) => g.split(/(?=Habitare|H402)/)[0])).toEqual(["Fallido Tres", "Pendiente Dos", "Firmado Uno"])
    })
})

describe("columnas de estado — cargando, listo y «No disponible»", () => {
    it("una fila cuyo semáforo falló dice «No disponible» (nunca «—») y reintenta solo esa fila", () => {
        const retried: string[] = []
        const failed = makeReservation("r1", "Bruno Perez", "2026-07-23", { automationStatusFailed: true })
        const loading = makeReservation("r2", "Ana Torres", "2026-08-05")
        render(
            <DataTable
                columns={getColumns({ onRetryStatus: (r) => retried.push(r.id) })}
                data={[failed, loading]}
            />,
        )

        const failedRow = screen.getByText("Bruno Perez").closest("tr")!
        // LINK lleva el reintento; las otras siete celdas solo lo dicen (nunca «no configurado»).
        const unavailable = within(failedRow).getAllByRole("button", { name: /: no disponible$/ })
        expect(unavailable).toHaveLength(7)
        expect(within(failedRow).queryByRole("button", { name: /no configurado/ })).toBeNull()
        // Y se VE distinto de «no configurada»: ni guion ni borde punteado, su propio ícono.
        for (const tile of unavailable) {
            expect(tile).not.toHaveAttribute("data-tone", "none")
            expect(tile).not.toHaveClass("border-dashed")
            expect(tile.querySelector(".lucide-circle-question-mark, .lucide-circle-help")).not.toBeNull()
        }
        fireEvent.click(within(failedRow).getByRole("button", { name: "No disponible. Reintentar el estado de Bruno Perez" }))
        expect(retried).toEqual(["r1"])

        // El reintento va en la PRIMERA celda que falta (Link), no en cualquiera.
        const tiles = within(failedRow).getAllByRole("button").filter((b) => b.getAttribute("data-slot") === "status-tile")
        expect(tiles[0]).toHaveAccessibleName("No disponible. Reintentar el estado de Bruno Perez")

        const loadingRow = screen.getByText("Ana Torres").closest("tr")!
        expect(within(loadingRow).getAllByText("Cargando estado")).toHaveLength(8)
        expect(within(loadingRow).queryByRole("button", { name: /no disponible/i })).toBeNull()
    })
})

describe("columnas de estado — el reintento va donde falta el dato", () => {
    it("con el link ya conocido (viene en la lista), el reintento pasa a Check-in, la primera que falta", () => {
        const failed = makeReservation("r1", "Bruno Perez", "2026-07-23", {
            automationStatusFailed: true,
            checkinLinkDelivery: { email: { sentAt: "2026-07-20T10:00:00Z", to: null, status: "delivered", reason: null, statusAt: null }, whatsapp: null, ota: null },
        })
        render(<DataTable columns={getColumns({ onRetryStatus: () => {} })} data={[failed]} />)
        const row = screen.getByText("Bruno Perez").closest("tr")!
        expect(within(row).getByRole("button", { name: "Link: enviado por correo" })).toBeInTheDocument()
        const tiles = within(row).getAllByRole("button").filter((b) => b.getAttribute("data-slot") === "status-tile")
        expect(tiles[1]).toHaveAccessibleName("No disponible. Reintentar el estado de Bruno Perez")
    })
})

describe("columna ORIGEN — el canal real", () => {
    it("muestra Expedia o Trip.com con su nombre (antes «Direct») y «Origen no informado» si no hay canal", () => {
        render(
            <DataTable
                columns={getColumns()}
                data={[
                    makeReservation("r1", "Bruno Perez", "2026-07-23", { source: "Expedia", sourceSlug: "expedia" }),
                    makeReservation("r2", "Ana Torres", "2026-08-05", { source: "Trip.com", sourceSlug: "trip_com" }),
                    makeReservation("r3", "Luis Díaz", "2026-08-06", { source: null, sourceSlug: null }),
                ]}
            />,
        )
        expect(within(screen.getByText("Bruno Perez").closest("tr")!).getByText("Expedia")).toBeInTheDocument()
        expect(within(screen.getByText("Ana Torres").closest("tr")!).getByText("Trip.com")).toBeInTheDocument()
        expect(within(screen.getByText("Luis Díaz").closest("tr")!).getByText("Origen no informado")).toBeInTheDocument()
        expect(screen.queryByText("Direct")).toBeNull()
    })
})

describe("columnas de estado — el primer clic ordena hacia arriba aunque haya filas cargando", () => {
    it("CONTRATO con la primera fila todavía sin semáforo: ascendente, no al revés", () => {
        const data = [
            makeReservation("r1", "Bruno Perez", "2026-07-23"),
            makeReservation("r2", "Ana Torres", "2026-08-05", { automationItems: [statusItem("tufirma", "Digital Signature for Contract", "pending")] }),
        ]
        render(<DataTable columns={getColumns()} data={data} />)
        fireEvent.click(screen.getByRole("button", { name: "Contrato" }))
        expect(screen.getByRole("columnheader", { name: "Contrato" })).toHaveAttribute("aria-sort", "ascending")
    })
})
