import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { FormProvider, useForm } from "react-hook-form"
import type { ReactNode } from "react"

window.HTMLElement.prototype.hasPointerCapture = () => false
window.HTMLElement.prototype.releasePointerCapture = () => {}
window.HTMLElement.prototype.scrollIntoView = () => {}
globalThis.ResizeObserver = globalThis.ResizeObserver ?? class { observe() {} unobserve() {} disconnect() {} }

const mocks = vi.hoisted(() => ({
    createListing: vi.fn(),
    getRoomTypes: vi.fn(),
    getCurrencies: vi.fn(),
    toastSuccess: vi.fn(),
    toastError: vi.fn(),
}))

vi.mock("@/features/auth/services/catalog-service", () => ({
    catalogService: {
        getRoomTypes: mocks.getRoomTypes,
        getCurrencies: mocks.getCurrencies,
        getAmenities: async () => [{ id: 46, name: "Piscina" }, { id: 47, name: "WiFi" }],
        getPmsSources: async () => [],
    },
}))
vi.mock("../services/listings-service", () => ({ listingsService: { create: mocks.createListing } }))
vi.mock("../services/automation-service", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../services/automation-service")>()
    return { ...actual, automationService: { listGlobal: async () => [], listListingOverrides: async () => [] } }
})
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError, info: vi.fn(), warning: vi.fn() } }))

import { PropertiesUnits } from "./PropertiesUnits"
import { ApiError } from "@/types/api"

function Wrapper({ children, units = [] }: { children: ReactNode; units?: unknown[] }) {
    const form = useForm({ defaultValues: { uuid: "p-1", statusRecordId: 6, units } })
    return <FormProvider {...form}>{children}</FormProvider>
}

async function openNewUnit() {
    const user = userEvent.setup()
    render(<Wrapper><PropertiesUnits /></Wrapper>)
    await user.click(screen.getByRole("button", { name: "Añadir alojamiento" }))
    const dialog = await screen.findByRole("dialog", { name: "Añadir alojamiento" })
    return { user, dialog }
}

describe("PropertiesUnits — el diálogo rediseñado escribe lo mismo de siempre", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.getRoomTypes.mockResolvedValue([{ id: 3, name: "Suite" }])
        mocks.getCurrencies.mockResolvedValue([{ id: "COP", name: "COP - Peso colombiano" }, { id: "USD", name: "USD - Dólar" }])
        mocks.createListing.mockResolvedValue({ uuid: "l-new", extra: { startPrice: 250000 } })
        vi.spyOn(console, "error").mockImplementation(() => {})
    })

    it("panel: encabezado y pie fijos, cinco pestañas con nombre completo", async () => {
        const { dialog } = await openNewUnit()
        expect(dialog).toHaveAttribute("data-layout", "panel")
        expect(within(dialog).getAllByRole("tab").map((t) => t.textContent)).toEqual(
            ["General", "Operación", "Distribución", "Políticas", "Automatizaciones"],
        )
        expect(within(dialog).getByRole("button", { name: "Añadir alojamiento" })).toBeInTheDocument()
    })

    it("capacidad con NumberStepper, precio y moneda en MoneyField: el payload de POST /listings no cambia", async () => {
        const { user, dialog } = await openNewUnit()
        await waitFor(() => expect(within(dialog).getByRole("button", { name: "Añadir alojamiento" })).toBeEnabled())

        await user.type(within(dialog).getByLabelText(/Nombre del alojamiento/), "Suite 101")
        await user.click(within(dialog).getByRole("combobox", { name: /Categoría/ }))
        await user.click(await screen.findByRole("option", { name: "Suite" }))

        const capacity = within(dialog).getByRole("spinbutton", { name: /Capacidad máxima/ })
        expect(capacity).toHaveValue("2")
        await user.click(within(dialog).getByRole("button", { name: "Un huésped más" }))
        expect(capacity).toHaveValue("3")

        const price = within(dialog).getByLabelText(/Precio inicial por noche/)
        // Escrito a la colombiana: se conserva en el campo, se dice cómo se leyó y viaja como 250000.
        await user.type(price, "250.000")
        expect(price).toHaveValue("250.000")
        expect(within(dialog).getByText(/Se registra como/)).toHaveTextContent("250.000")
        await user.click(within(dialog).getByRole("combobox", { name: "Moneda" }))
        await user.click(await screen.findByRole("option", { name: "USD - Dólar" }))

        await user.type(within(dialog).getByLabelText(/Correo de contacto/), "suite@mirador.co")
        await user.click(within(dialog).getByRole("button", { name: "Añadir alojamiento" }))

        await waitFor(() => expect(mocks.createListing).toHaveBeenCalledTimes(1))
        const payload = mocks.createListing.mock.calls[0][0]
        expect(payload).toMatchObject({
            propertyUuid: "p-1",
            name: "Suite 101",
            roomTypeId: 3,
            contactEmail: "suite@mirador.co",
            statusRecordId: 6,
        })
        expect(payload.extra).toMatchObject({ startPrice: 250000, currency: "USD", maxOccupancy: 3, bedRoom: 1, bathRoom: 1 })
        // Lo heredado no viaja (igual que antes).
        expect("cancellationPolicy" in payload.extra).toBe(false)
        expect("amenities" in payload.extra).toBe(false)
        expect(mocks.toastSuccess).toHaveBeenCalledWith("Alojamiento creado")
    })

    it("políticas propias: «Estándar» existe como opción (es el valor que viaja por defecto)", async () => {
        const { user, dialog } = await openNewUnit()
        await user.click(within(dialog).getByRole("tab", { name: "Políticas" }))
        await user.click(within(dialog).getByRole("switch", { name: "Heredar políticas de la propiedad" }))
        const select = within(dialog).getByRole("combobox", { name: /Política de cancelación/ })
        expect(select).toHaveTextContent("Estándar")
        await user.click(select)
        expect(await screen.findByRole("option", { name: "Estándar" })).toBeInTheDocument()
        expect(screen.getByRole("option", { name: "No reembolsable" })).toBeInTheDocument()
    })

    it("amenidades propias: CheckboxCard escribe ids numéricos", async () => {
        const { user, dialog } = await openNewUnit()
        await user.click(within(dialog).getByRole("tab", { name: "Operación" }))
        await user.click(within(dialog).getByRole("switch", { name: "Heredar amenidades de la propiedad" }))
        const piscina = await within(dialog).findByRole("checkbox", { name: "Piscina" })
        await user.click(within(dialog).getByText("Piscina"))
        expect(piscina).toBeChecked()
    })

    it("categorías caídas: aviso con «Reintentar» junto al campo, y el guardado espera", async () => {
        mocks.getRoomTypes.mockRejectedValueOnce(new Error("500"))
        const { user, dialog } = await openNewUnit()
        expect(await within(dialog).findByText(/No pudimos cargar las categorías/)).toBeInTheDocument()
        expect(within(dialog).getByRole("button", { name: "Añadir alojamiento" })).toBeDisabled()
        // Mientras reintenta, el aviso sigue y dice que está en ello (no desaparece y vuelve).
        let release!: (v: unknown[]) => void
        mocks.getRoomTypes.mockReturnValueOnce(new Promise<unknown[]>((done) => { release = done }))
        await user.click(within(dialog).getByRole("button", { name: "Reintentar" }))
        expect(within(dialog).getByText("Reintentando…")).toBeInTheDocument()
        release([{ id: 3, name: "Suite" }])
        await waitFor(() => expect(within(dialog).queryByText(/No pudimos cargar las categorías/)).toBeNull())
        expect(mocks.getRoomTypes).toHaveBeenCalledTimes(2)
        expect(within(dialog).getByRole("button", { name: "Añadir alojamiento" })).toBeEnabled()
    })

    it("teclado: el foco entra al diálogo, Tab recorre interruptor, pestañas y campos, y Escape cierra", async () => {
        const { user, dialog } = await openNewUnit()
        await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement))
        const active = within(dialog).getByRole("switch", { name: "Alojamiento activo" })
        active.focus()
        await user.tab()
        expect(within(dialog).getByRole("tab", { name: "General" })).toHaveFocus()
        await user.keyboard("{ArrowRight}")
        expect(within(dialog).getByRole("tab", { name: "Operación" })).toHaveFocus()
        expect(within(dialog).getByRole("switch", { name: "Heredar horarios de la propiedad" })).toBeInTheDocument()
        await user.keyboard("{ArrowLeft}")
        await user.tab()
        expect(within(dialog).getByRole("tabpanel")).toHaveFocus()
        await user.tab()
        expect(within(dialog).getByLabelText(/Nombre del alojamiento/)).toHaveFocus()
        await user.tab()
        expect(within(dialog).getByLabelText(/Nombre interno o número/)).toHaveFocus()
        await user.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        // El foco vuelve al disparador (Radix lo restaura al cerrar, en el siguiente tick).
        await waitFor(() => expect(screen.getByRole("button", { name: "Añadir alojamiento" })).toHaveFocus())
    })

    it("la fila de la tabla nombra sus acciones: el nombre abre la edición y el menú «⋮» edita o elimina", async () => {
        const user = userEvent.setup()
        render(<Wrapper units={[{ uuid: "l-1", name: "Suite 101", internalName: "101", isActive: true }]}><PropertiesUnits /></Wrapper>)
        await user.click(screen.getByRole("button", { name: "Acciones de Suite 101" }))
        expect(await screen.findByRole("menuitem", { name: "Editar" })).toBeInTheDocument()
        expect(screen.getByRole("menuitem", { name: "Eliminar" })).toBeInTheDocument()
        await user.keyboard("{Escape}")
        await user.click(screen.getByRole("button", { name: "Suite 101" }))
        expect(await screen.findByRole("dialog", { name: "Editar alojamiento" })).toBeInTheDocument()
    })
})

describe("PropertiesUnits — cerradura de la habitación y categoría del PMS (nota backend 2026-12-07 §1-2)", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.getRoomTypes.mockResolvedValue([{ id: 3, name: "Suite" }])
        mocks.getCurrencies.mockResolvedValue([{ id: "COP", name: "COP - Peso colombiano" }])
        mocks.createListing.mockResolvedValue({ uuid: "l-new", extra: {} })
        vi.spyOn(console, "error").mockImplementation(() => {})
    })

    it("la cerradura escrita en Operación viaja en `extra` con el id como entero", async () => {
        const { user, dialog } = await openNewUnit()
        await waitFor(() => expect(within(dialog).getByRole("button", { name: "Añadir alojamiento" })).toBeEnabled())
        await user.type(within(dialog).getByLabelText(/Nombre del alojamiento/), "Suite Junior · 304")
        await user.click(within(dialog).getByRole("combobox", { name: /Categoría/ }))
        await user.click(await screen.findByRole("option", { name: "Suite" }))
        await user.type(within(dialog).getByLabelText(/Correo de contacto/), "suite@mirador.co")

        await user.click(within(dialog).getByRole("tab", { name: "Operación" }))
        expect(within(dialog).getByRole("heading", { name: "Cerradura de la habitación" })).toBeInTheDocument()
        await user.type(within(dialog).getByLabelText("ID de la cerradura en TTLock"), "123456")
        await user.type(within(dialog).getByLabelText("Nombre de la puerta"), "Puerta 304")
        await user.click(within(dialog).getByRole("button", { name: "Añadir alojamiento" }))

        await waitFor(() => expect(mocks.createListing).toHaveBeenCalledTimes(1))
        expect(mocks.createListing.mock.calls[0][0].extra).toMatchObject({ lockId: 123456, lockName: "Puerta 304" })
    })

    it("un id que no es entero no se envía: se marca bajo su campo en Operación", async () => {
        const { user, dialog } = await openNewUnit()
        await waitFor(() => expect(within(dialog).getByRole("button", { name: "Añadir alojamiento" })).toBeEnabled())
        await user.type(within(dialog).getByLabelText(/Nombre del alojamiento/), "Suite 304")
        await user.click(within(dialog).getByRole("combobox", { name: /Categoría/ }))
        await user.click(await screen.findByRole("option", { name: "Suite" }))
        await user.type(within(dialog).getByLabelText(/Correo de contacto/), "suite@mirador.co")
        await user.click(within(dialog).getByRole("tab", { name: "Operación" }))
        await user.type(within(dialog).getByLabelText("ID de la cerradura en TTLock"), "12a")
        await user.click(within(dialog).getByRole("button", { name: "Añadir alojamiento" }))

        const lockId = within(dialog).getByLabelText("ID de la cerradura en TTLock")
        await waitFor(() => expect(lockId).toHaveAttribute("aria-invalid", "true"))
        expect(within(dialog).getByText(/el número que le da TTLock/)).toBeInTheDocument()
        expect(mocks.createListing).not.toHaveBeenCalled()
    })

    it("un 422 en `extra.lockId` se muestra bajo el campo, en Operación, con el texto del backend", async () => {
        mocks.createListing.mockRejectedValue(new ApiError(422, {
            message: "El ID de la cerradura debe ser al menos 1.",
            errors: { "extra.lockId": ["El ID de la cerradura debe ser al menos 1."] },
        }))
        const { user, dialog } = await openNewUnit()
        await waitFor(() => expect(within(dialog).getByRole("button", { name: "Añadir alojamiento" })).toBeEnabled())
        await user.type(within(dialog).getByLabelText(/Nombre del alojamiento/), "Suite 304")
        await user.click(within(dialog).getByRole("combobox", { name: /Categoría/ }))
        await user.click(await screen.findByRole("option", { name: "Suite" }))
        await user.type(within(dialog).getByLabelText(/Correo de contacto/), "suite@mirador.co")
        await user.click(within(dialog).getByRole("tab", { name: "Operación" }))
        await user.type(within(dialog).getByLabelText("ID de la cerradura en TTLock"), "99")
        await user.click(within(dialog).getByRole("tab", { name: "General" }))
        await user.click(within(dialog).getByRole("button", { name: "Añadir alojamiento" }))

        // Vuelve sola a Operación, marca el campo y lo enfoca (está al final de la pestaña).
        const lockId = await within(dialog).findByLabelText("ID de la cerradura en TTLock")
        await waitFor(() => expect(lockId).toHaveAttribute("aria-invalid", "true"))
        await waitFor(() => expect(lockId).toHaveFocus())
        expect(within(dialog).getByText("El ID de la cerradura debe ser al menos 1.")).toBeInTheDocument()
        expect(mocks.toastError).toHaveBeenCalledWith("Revisa la cerradura de la habitación", expect.anything())
    })

    it("si el mismo 422 trae otros campos, el aviso los lista todos (no solo la cerradura)", async () => {
        mocks.createListing.mockRejectedValue(new ApiError(422, {
            message: "Datos inválidos.",
            errors: { "extra.lockId": ["El ID de la cerradura debe ser al menos 1."], contactPhone: ["El teléfono no es válido."] },
        }))
        const { user, dialog } = await openNewUnit()
        await waitFor(() => expect(within(dialog).getByRole("button", { name: "Añadir alojamiento" })).toBeEnabled())
        await user.type(within(dialog).getByLabelText(/Nombre del alojamiento/), "Suite 304")
        await user.click(within(dialog).getByRole("combobox", { name: /Categoría/ }))
        await user.click(await screen.findByRole("option", { name: "Suite" }))
        await user.type(within(dialog).getByLabelText(/Correo de contacto/), "suite@mirador.co")
        await user.click(within(dialog).getByRole("button", { name: "Añadir alojamiento" }))
        await waitFor(() => expect(mocks.toastError).toHaveBeenCalled())
        const description = String(mocks.toastError.mock.calls.at(-1)?.[1]?.description ?? "")
        expect(description).toContain("El teléfono no es válido.")
        expect(within(dialog).getByLabelText("ID de la cerradura en TTLock")).toHaveAttribute("aria-invalid", "true")
    })

    it("una habitación de un PMS muestra su categoría como dato de solo lectura; una manual no", async () => {
        const user = userEvent.setup()
        render(
            <Wrapper units={[
                { uuid: "r-304", name: "Suite Junior · 304", isActive: true, pmsCategory: { externalId: "33017", name: "Suite Junior" }, extra: { lockId: 555 } },
                { uuid: "m-1", name: "Cabaña", isActive: true, pmsCategory: null },
            ]}><PropertiesUnits /></Wrapper>,
        )
        await user.click(screen.getByRole("button", { name: "Suite Junior · 304" }))
        let dialog = await screen.findByRole("dialog", { name: "Editar alojamiento" })
        expect(within(dialog).getByText("Categoría en el PMS")).toBeInTheDocument()
        expect(within(dialog).getByText("Suite Junior")).toBeInTheDocument()
        await user.click(within(dialog).getByRole("tab", { name: "Operación" }))
        // El id guardado (número en el GET) se ve en el campo.
        expect(within(dialog).getByLabelText("ID de la cerradura en TTLock")).toHaveValue("555")
        await user.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())

        await user.click(screen.getByRole("button", { name: "Cabaña" }))
        dialog = await screen.findByRole("dialog", { name: "Editar alojamiento" })
        expect(within(dialog).queryByText("Categoría en el PMS")).toBeNull()
    })
})
