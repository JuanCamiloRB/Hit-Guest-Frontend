import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, fireEvent, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

// Radix Select usa APIs de puntero que jsdom no implementa; sin estos stubs el
// dropdown nunca se abre en los tests.
window.HTMLElement.prototype.hasPointerCapture = () => false
window.HTMLElement.prototype.releasePointerCapture = () => {}
window.HTMLElement.prototype.scrollIntoView = () => {}
import { AutomationCard } from "./AutomationCard"
import { bindCatalogProviders } from "../../lib/automation-catalog"
import { resolveIdentityProviders } from "../../lib/identity-providers"
import { AUTOMATION_DEFINITIONS } from "../../data/automation-definitions"
import { AUTOMATION_STATUS, type PropertyAutomation, type Provider } from "../../types/automation"

/** El contrato es opcional; las automations disponibles para el país las crea el PM. */

const create = vi.fn()
const toggle = vi.fn()
const configure = vi.fn()

vi.mock("../../services/automation-service", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../../services/automation-service")>()
    return {
        ...actual,
        automationService: {
            create: (...args: unknown[]) => create(...args),
            toggle: (...args: unknown[]) => toggle(...args),
            configure: (...args: unknown[]) => configure(...args),
        },
    }
})

vi.mock("sonner", () => ({
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}))

function makeProvider(id: number, slug: string): Provider {
    return {
        id,
        name: slug,
        description: null,
        parameters: {
            slug,
            internalUse: { path: slug },
            billing: { billable: false, unit_cost: 0 },
        },
        order: 1,
        statusProviderId: 8,
    }
}

function makeAutomation(overrides: Partial<PropertyAutomation> = {}): PropertyAutomation {
    return {
        uuid: "row-uuid",
        propertyUuid: "property-1",
        providerId: null,
        name: "Automation",
        guestType: "all",
        executionOrder: 1,
        parameters: {},
        token: null,
        statusProviderId: AUTOMATION_STATUS.INACTIVE,
        deletedAt: null,
        isActive: false,
        ...overrides,
    }
}

/** La definición de presentación, tal como se la pasa `PropertiesAutomation`. */
function definitionFor(definitionId: string) {
    const definition = AUTOMATION_DEFINITIONS.find((d) => d.id === definitionId)
    if (!definition) throw new Error(`No existe la definición "${definitionId}"`)
    return definition
}

const baseProps = {
    propertyUuid: "property-1",
    listings: [],
    onChanged: vi.fn(),
}

beforeEach(() => {
    vi.clearAllMocks()
})

describe("AutomationCard sin fila en el backend", () => {
    it("permite al PM activar y configurar una automation disponible para el país", () => {
        render(
            <AutomationCard
                {...baseProps}
                definition={definitionFor("tra-colombia")}
                automation={null}
                providers={[makeProvider(1, "tra-colombia")]}
            />,
        )

        expect(screen.getByText("TRA Colombia")).toBeInTheDocument()
        expect(screen.queryByText(/todavía no está creada para ella/i)).not.toBeInTheDocument()
        expect(screen.getByRole("switch")).toBeInTheDocument()
        expect(screen.getByRole("button", { name: /Configurar/i })).toBeInTheDocument()
    })

    it("permite elegir proveedor antes de crear una automation inexistente", () => {
        render(
            <AutomationCard
                {...baseProps}
                definition={definitionFor("identity-verification-secondary")}
                automation={null}
                providers={[makeProvider(1000, "didit"), makeProvider(1004, "textract")]}
            />,
        )

        expect(screen.getByRole("combobox")).toBeInTheDocument()
        expect(screen.getByRole("switch")).toBeInTheDocument()
    })

    it("crea la fila inactiva y luego la activa", async () => {
        const created = makeAutomation({ uuid: "new-row", providerId: 1 })
        const active = makeAutomation({
            uuid: "new-row",
            providerId: 1,
            statusProviderId: AUTOMATION_STATUS.ACTIVE,
            isActive: true,
        })
        create.mockResolvedValue(created)
        toggle.mockResolvedValue(active)
        const definition = {
            ...definitionFor("identity-verification-main"),
            providerOptions: [definitionFor("identity-verification-main").providerOptions[0]],
        }

        render(
            <AutomationCard
                {...baseProps}
                definition={definition}
                automation={null}
                providers={[makeProvider(1, "didit")]}
            />,
        )

        fireEvent.click(screen.getByRole("switch"))

        await waitFor(() => expect(create).toHaveBeenCalledWith({
            propertyUuid: "property-1",
            providerId: 1,
            name: "Verificación de Identidad (Principal)",
            guestType: "main_guest",
            executionOrder: 1,
            parameters: {},
            statusProviderId: AUTOMATION_STATUS.INACTIVE,
        }))
        expect(toggle).toHaveBeenCalledWith("new-row", true, 1)
        expect(baseProps.onChanged).toHaveBeenCalledWith(active)
    })

    it("crea y configura una automation operativa desde el modal", async () => {
        const created = makeAutomation({
            uuid: "pdf-row",
            providerId: 1003,
            name: "Reporte PDF de Huéspedes",
            executionOrder: 30,
            providerName: "pdf_report",
        })
        const active = makeAutomation({
            ...created,
            statusProviderId: AUTOMATION_STATUS.ACTIVE,
            isActive: true,
        })
        create.mockResolvedValue(created)
        configure.mockResolvedValue(active)

        render(
            <AutomationCard
                {...baseProps}
                definition={{ ...definitionFor("guest-report-pdf"), order: 30 }}
                automation={null}
                providers={[makeProvider(1003, "pdf_report")]}
            />,
        )

        fireEvent.click(screen.getByRole("button", { name: /Configurar/i }))
        fireEvent.click(screen.getByRole("button", { name: /Agregar destinatarios/i }))
        fireEvent.change(screen.getByPlaceholderText("destino@email.com"), {
            target: { value: "ops@example.com" },
        })
        fireEvent.click(screen.getByLabelText("Al completar el check-in"))
        fireEvent.click(screen.getByRole("button", { name: /Guardar Configuración/i }))

        await waitFor(() => expect(create).toHaveBeenCalledWith({
            propertyUuid: "property-1",
            providerId: 1003,
            name: "Reporte PDF de Huéspedes",
            guestType: "all",
            executionOrder: 30,
            parameters: {},
            statusProviderId: AUTOMATION_STATUS.INACTIVE,
        }))
        expect(configure).toHaveBeenCalledWith("pdf-row", {
            statusProviderId: AUTOMATION_STATUS.ACTIVE,
            providerId: 1003,
            parameters: {
                recipients: ["ops@example.com"],
                triggerTypes: ["on_checkin_completed"],
                triggerConfig: {},
            },
        })
        expect(baseProps.onChanged).toHaveBeenCalledWith(active)
    })
})

describe("AutomationCard — Contrato", () => {
    /**
     * "Quién firma" tiene UNA sola fuente: `parameters.by_source[canal].provider_slug`,
     * que se configura en Documentos filtrado por `contract_types`. Un selector
     * propio acá escribía otro campo (`provider_id`), no cambiaba quién firma de
     * verdad, y ofrecía la firma nativa para una garantía — combinación que el
     * backend rechaza con 422.
     */
    const contractDefinition = () => definitionFor("digital-contract")

    // TuFirma cobra: la fixture no puede decir lo contrario (la de `makeProvider` es gratuita).
    const signedProvider = (): Provider => {
        const provider = makeProvider(1002, "tufirma")
        return {
            ...provider,
            name: "TuFirma Digital",
            parameters: { ...provider.parameters, billing: { billable: true, unit_cost: 0.8, scope: "per_execution" } },
        }
    }

    const routedContract = (overrides: Partial<PropertyAutomation> = {}) => makeAutomation({
        uuid: "contract-row",
        providerId: 1002,
        parameters: {
            contract_mode: "all_sources",
            by_source: { all: { contract_type: "agreement_only", provider_slug: "tufirma" } },
        },
        ...overrides,
    })

    it("no ofrece su propio selector de proveedor", () => {
        render(
            <AutomationCard
                {...baseProps}
                definition={contractDefinition()}
                automation={routedContract()}
                providers={[signedProvider()]}
            />,
        )

        expect(screen.queryByRole("combobox")).not.toBeInTheDocument()
        expect(screen.queryByText("HIT Guest — Firma Nativa")).not.toBeInTheDocument()
    })

    it("refleja el routing configurado en vez de volver a preguntarlo", () => {
        render(
            <AutomationCard
                {...baseProps}
                definition={contractDefinition()}
                automation={routedContract({ isActive: true, statusProviderId: AUTOMATION_STATUS.ACTIVE })}
                providers={[signedProvider()]}
            />,
        )

        expect(screen.getByText("Todos los canales")).toBeInTheDocument()
        expect(screen.getByText("Contrato de alquiler · TuFirma Digital · 0,80 USD cada vez que se ejecuta")).toBeInTheDocument()
    })

    const perSourceContract = () => makeAutomation({
        uuid: "contract-row",
        providerId: 1002,
        isActive: true,
        parameters: {
            contract_mode: "per_source",
            by_source: {
                "22": { contract_type: "agreement_only", provider_slug: "hitguest_signature" },
                "23": { contract_type: "guarantee_only", provider_slug: "tufirma" },
            },
        },
    })

    const sourceCatalog = () => [
        { id: 22, catalogCategoryId: 1, name: "Airbnb", order: 1, status: "active" },
        { id: 23, catalogCategoryId: 1, name: "Booking.com", order: 2, status: "active" },
    ]

    it("enumera canal, tipo y firmante de cada canal configurado", () => {
        // "N canales configurados" no le decía al PM QUÉ tiene activo — este es
        // el caso de Insula: canal + tipo de contrato + firmante, por línea.
        render(
            <AutomationCard
                {...baseProps}
                definition={contractDefinition()}
                automation={perSourceContract()}
                providers={[signedProvider()]}
                sources={sourceCatalog()}
            />,
        )

        expect(screen.getByText("Airbnb")).toBeInTheDocument()
        expect(screen.getByText("Contrato de alquiler · hitguest_signature · Puede generar costo")).toBeInTheDocument()
        expect(screen.getByText("Booking.com")).toBeInTheDocument()
        expect(screen.getByText("Contrato de garantía · TuFirma Digital · 0,80 USD cada vez que se ejecuta")).toBeInTheDocument()
    })

    it("sin catálogo conserva el id como detalle técnico sin presentarlo como nombre del canal", () => {
        render(
            <AutomationCard
                {...baseProps}
                definition={contractDefinition()}
                automation={perSourceContract()}
                providers={[signedProvider()]}
            />,
        )

        expect(screen.getAllByText("Canal no identificado")).toHaveLength(2)
        expect(screen.getByText("ID guardado: 22")).toBeInTheDocument()
        expect(screen.getByText("ID guardado: 23")).toBeInTheDocument()
    })

    describe("con `contractRouting` del backend (contrato 2026-10-19)", () => {
        const channel = (key: string, name: string, slug: string, status: string, statusLabel: string, recommendation: string | null = null) => ({
            key,
            channel: { id: Number(key), slug, name },
            contractType: "agreement_only" as const,
            document: null,
            contractTypeLabel: "Contrato de alquiler",
            provider: { slug: "hitguest_signature", label: "Firma nativa (en el portal)", signsInPortal: true },
            status,
            statusLabel,
            summary: `${name} · Contrato de alquiler · Firma nativa (en el portal)`,
            recommendation,
        })

        it("pinta cada canal con el nombre y los textos del backend, aunque el catálogo no esté", () => {
            render(
                <AutomationCard
                    {...baseProps}
                    definition={contractDefinition()}
                    automation={{
                        ...perSourceContract(),
                        contractRouting: {
                            modeLabel: "Un contrato distinto por canal",
                            channels: [channel("21", "Directo", "direct", "ready", "Listo")],
                            needsAttention: false,
                            disabled: false,
                            routingSource: null,
                            replacedTexts: [],
                            replacedTextsLabel: null,
                        },
                    }}
                    providers={[signedProvider()]}
                />,
            )

            expect(screen.getByText("Directo")).toBeInTheDocument()
            expect(screen.getByText("Contrato de alquiler · Firma nativa (en el portal) · Puede generar costo")).toBeInTheDocument()
            expect(screen.queryByText(/Canal no identificado|ID guardado/)).toBeNull()
            expect(screen.getByText("Contrato configurado")).toBeInTheDocument()
        })

        // Nota 2026-12-23: cada canal trae `recommendation` (texto listo o null).
        it("muestra la recomendación del backend junto al canal que la trae, y nada en el que no", () => {
            const text = "Con TuFirma, la firma de la garantía tiene mayor respaldo legal."
            render(
                <AutomationCard
                    {...baseProps}
                    definition={contractDefinition()}
                    automation={{
                        ...perSourceContract(),
                        contractRouting: {
                            modeLabel: "Un contrato distinto por canal",
                            channels: [
                                channel("21", "Directo", "direct", "ready", "Listo", text),
                                channel("22", "Airbnb", "airbnb", "ready", "Listo"),
                            ],
                            needsAttention: false,
                            disabled: false,
                            routingSource: null,
                            replacedTexts: [],
                            replacedTextsLabel: null,
                        },
                    }}
                    providers={[signedProvider()]}
                />,
            )

            expect(screen.getAllByText(text)).toHaveLength(1)
            const row = screen.getByText(text).closest("[data-slot=surface]")
            expect(row).toHaveTextContent("Directo")
            expect(row).not.toHaveTextContent("Airbnb")
            // No es un error: no cambia el estado de la tarjeta.
            expect(screen.getByText("Contrato configurado")).toBeInTheDocument()
        })

        it("si algún canal no está listo, avisa con el texto del backend", () => {
            render(
                <AutomationCard
                    {...baseProps}
                    definition={contractDefinition()}
                    automation={{
                        ...perSourceContract(),
                        contractRouting: {
                            modeLabel: "Un contrato distinto por canal",
                            channels: [
                                channel("21", "Directo", "direct", "ready", "Listo"),
                                channel("26", "Expedia", "expedia", "missing_document", "Falta el texto del contrato de este canal."),
                            ],
                            needsAttention: true,
                            disabled: false,
                            routingSource: null,
                            replacedTexts: [],
                            replacedTextsLabel: null,
                        },
                    }}
                    providers={[signedProvider()]}
                />,
            )

            expect(screen.getByText("Requiere atención")).toBeInTheDocument()
            expect(screen.getByText("Falta el texto del contrato de este canal.")).toBeInTheDocument()
            expect(screen.getByLabelText("Requiere atención", { selector: "svg" })).toBeInTheDocument()
        })
    })

    it("activa sin routing: lo dice con sus consecuencias, no un 'sin configurar' neutro", () => {
        // Estado inalcanzable por esta UI (el toggle exige routing para
        // encender) — la fila se activó por otro camino (backend/import). El
        // patrón ACTIVO + SIN CONFIGURAR ya costó un incidente (2026-08-15).
        render(
            <AutomationCard
                {...baseProps}
                definition={contractDefinition()}
                automation={makeAutomation({
                    uuid: "contract-row",
                    providerId: 1002,
                    isActive: true,
                    statusProviderId: AUTOMATION_STATUS.ACTIVE,
                    parameters: {},
                })}
                providers={[signedProvider()]}
            />,
        )

        expect(screen.getByText(/completan su check-in sin contrato/)).toBeInTheDocument()
    })

    it("sin routing manda a Documentos en vez de encender una firma que no sabe qué firmar", async () => {
        const onNavigateToDocuments = vi.fn()

        render(
            <AutomationCard
                {...baseProps}
                definition={contractDefinition()}
                automation={makeAutomation({ uuid: "contract-row", providerId: 1002, parameters: {} })}
                providers={[signedProvider()]}
                onNavigateToDocuments={onNavigateToDocuments}
            />,
        )

        fireEvent.click(screen.getByRole("switch"))

        await waitFor(() => expect(onNavigateToDocuments).toHaveBeenCalledTimes(1))
        expect(toggle).not.toHaveBeenCalled()
    })

    it("se puede apagar: el contrato ya no es obligatorio", async () => {
        // Estuvo bloqueada por el "Frontend API Integration Plan" §6, que dice que
        // desactivarla devuelve 422. El backend confirmó que esa regla ya no
        // aplica — el contrato es opt-in. Los slots de identidad también pueden
        // desactivarse; su obligatoriedad significa que las filas siempre existen.
        toggle.mockResolvedValue(makeAutomation({ isActive: false }))

        render(
            <AutomationCard
                {...baseProps}
                definition={contractDefinition()}
                automation={routedContract({
                    isActive: true,
                    statusProviderId: AUTOMATION_STATUS.ACTIVE,
                    executionOrder: 10,
                })}
                providers={[signedProvider()]}
            />,
        )

        const toggleSwitch = screen.getByRole("switch")
        expect(toggleSwitch).not.toBeDisabled()
        expect(screen.queryByText("Obligatorio")).not.toBeInTheDocument()

        fireEvent.click(toggleSwitch)
        await waitFor(() => expect(toggle).toHaveBeenCalledWith("contract-row", false, 1002))
    })

    it("con routing configurado el switch sí enciende la fila existente", async () => {
        toggle.mockResolvedValue(makeAutomation({ isActive: true }))

        render(
            <AutomationCard
                {...baseProps}
                definition={contractDefinition()}
                automation={routedContract()}
                providers={[signedProvider()]}
            />,
        )

        fireEvent.click(screen.getByRole("switch"))

        await waitFor(() => expect(toggle).toHaveBeenCalledWith("contract-row", true, 1002))
        expect(create).not.toHaveBeenCalled()
    })
})

describe("AutomationCard con fila existente", () => {
    it("sigue usando toggle y nunca crea una fila", async () => {
        toggle.mockResolvedValue(makeAutomation({ isActive: true }))

        render(
            <AutomationCard
                {...baseProps}
                definition={definitionFor("tra-colombia")}
                automation={makeAutomation({
                    uuid: "row-uuid",
                    providerId: 1,
                    executionOrder: 6,
                    parameters: { token: "x", rnt: "y", triggerTypes: ["on_checkin_completed"] },
                    provider: makeProvider(1, "tra-colombia"),
                })}
                providers={[makeProvider(1, "tra-colombia")]}
            />,
        )

        fireEvent.click(screen.getByRole("switch"))

        await waitFor(() => expect(toggle).toHaveBeenCalledWith("row-uuid", true, 1))
        expect(create).not.toHaveBeenCalled()
    })

    it("no activa una automation operativa sin trigger; abre configuración", async () => {
        render(
            <AutomationCard
                {...baseProps}
                definition={definitionFor("tra-colombia")}
                automation={makeAutomation({
                    uuid: "tra-sin-trigger",
                    providerId: 1,
                    executionOrder: 40,
                    parameters: { token: "x", rnt: "y" },
                    provider: makeProvider(1, "tra-colombia"),
                })}
                providers={[makeProvider(1, "tra-colombia")]}
            />,
        )

        fireEvent.click(screen.getByRole("switch"))

        expect(await screen.findByText(/Selecciona al menos un disparador/i)).toBeInTheDocument()
        expect(toggle).not.toHaveBeenCalled()
    })

    it("una automatización normal activa sí se puede desactivar", async () => {
        // El bloqueo es exclusivo de la firma: cerrarlo de más dejaría al PM sin
        // poder apagar TRA, SIRE o el reporte PDF.
        toggle.mockResolvedValue(makeAutomation({ isActive: false }))

        render(
            <AutomationCard
                {...baseProps}
                definition={definitionFor("tra-colombia")}
                automation={makeAutomation({
                    uuid: "tra-row",
                    providerId: 1,
                    executionOrder: 40,
                    isActive: true,
                    statusProviderId: AUTOMATION_STATUS.ACTIVE,
                    parameters: { token: "x", rnt: "y" },
                })}
                providers={[makeProvider(1, "tra-colombia")]}
            />,
        )

        expect(screen.getByRole("switch")).not.toBeDisabled()
        fireEvent.click(screen.getByRole("switch"))
        await waitFor(() => expect(toggle).toHaveBeenCalledWith("tra-row", false, 1))
    })
})

describe("AutomationCard — verificación de identidad", () => {
    it("un slot de identidad ACTIVO sí se puede desactivar (contrato corregido 2026-08-14)", async () => {
        // El contrato del 2026-08-14 corrigió la versión anterior: el PM puede
        // activar y desactivar las dos verificaciones. Sin badge «Obligatorio»,
        // sin switch bloqueado.
        toggle.mockResolvedValue(makeAutomation({ uuid: "identity-row", providerId: 1000 }))

        render(
            <AutomationCard
                {...baseProps}
                definition={definitionFor("identity-verification-main")}
                automation={makeAutomation({
                    uuid: "identity-row",
                    providerId: 1000,
                    executionOrder: 1,
                    guestType: "main_guest",
                    isActive: true,
                    statusProviderId: AUTOMATION_STATUS.ACTIVE,
                    provider: makeProvider(1000, "didit"),
                })}
                providers={[makeProvider(1000, "didit")]}
            />,
        )

        expect(screen.queryByText("Obligatorio")).not.toBeInTheDocument()
        const toggleSwitch = screen.getByRole("switch")
        expect(toggleSwitch).not.toBeDisabled()
        fireEvent.click(toggleSwitch)
        await waitFor(() => expect(toggle).toHaveBeenCalledWith("identity-row", false, 1000))
    })

    it("un slot de identidad INACTIVO sí se puede activar", async () => {
        // Al activar, se reusa la fila estructural que el backend creó y se envía
        // el provider elegido por el PM.
        toggle.mockResolvedValue(makeAutomation({ isActive: true }))

        render(
            <AutomationCard
                {...baseProps}
                definition={definitionFor("identity-verification-main")}
                automation={makeAutomation({
                    uuid: "identity-row",
                    providerId: 1000,
                    executionOrder: 1,
                    guestType: "main_guest",
                    provider: makeProvider(1000, "didit"),
                })}
                providers={[makeProvider(1000, "didit")]}
            />,
        )

        expect(screen.getByRole("switch")).not.toBeDisabled()
        fireEvent.click(screen.getByRole("switch"))
        await waitFor(() => expect(toggle).toHaveBeenCalledWith("identity-row", true, 1000))
    })

    it("una automatización NO de identidad con orden bajo sí se puede apagar", async () => {
        // El orden solo no alcanza como criterio: una fila legacy o a medida puede
        // quedar en el 1 o el 2 sin ser de identidad, y bloquearla la dejaría
        // encendida para siempre. Lo que la distingue es `guest_type` ≠ "all"
        // JUNTO con el orden.
        toggle.mockResolvedValue(makeAutomation({ isActive: false }))

        render(
            <AutomationCard
                {...baseProps}
                definition={definitionFor("guest-report-pdf")}
                automation={makeAutomation({
                    uuid: "legacy-row",
                    providerId: 1003,
                    executionOrder: 2,
                    guestType: "all",
                    isActive: true,
                    statusProviderId: AUTOMATION_STATUS.ACTIVE,
                    parameters: { recipients: ["ops@x.com"] },
                })}
                providers={[makeProvider(1003, "pdf_report")]}
            />,
        )

        expect(screen.getByRole("switch")).not.toBeDisabled()
        fireEvent.click(screen.getByRole("switch"))
        await waitFor(() => expect(toggle).toHaveBeenCalledWith("legacy-row", false, 1003))
    })
})

describe("AutomationCard — selección de proveedor pendiente", () => {
    /** Fila de identidad principal INACTIVA con didit persistido y textract disponible. */
    function renderInactiveIdentity() {
        return render(
            <AutomationCard
                {...baseProps}
                definition={definitionFor("identity-verification-main")}
                automation={makeAutomation({
                    uuid: "identity-row",
                    providerId: 1000,
                    executionOrder: 1,
                    guestType: "main_guest",
                    provider: makeProvider(1000, "didit"),
                })}
                providers={[makeProvider(1000, "didit"), makeProvider(1004, "textract")]}
            />,
        )
    }

    async function pickProvider(label: RegExp) {
        const user = userEvent.setup()
        await user.click(screen.getByRole("combobox"))
        await user.click(await screen.findByRole("option", { name: label }))
        return user
    }

    it("elegir proveedor en una fila inactiva no persiste, pero lo dice", async () => {
        renderInactiveIdentity()

        await pickProvider(/Verificación esencial/i)

        // El diseño es intencional: nada viaja al backend hasta el toggle…
        expect(configure).not.toHaveBeenCalled()
        // …pero el paso que falta se anuncia, en vez de evaporarse en silencio
        // (bug reportado 2026-09-14: "no está guardando el tipo de verificación").
        expect(screen.getByText(/Selección pendiente/i)).toBeInTheDocument()
    })

    it("el toggle envía la selección pendiente de forma atómica y apaga el aviso", async () => {
        toggle.mockResolvedValue(makeAutomation({
            uuid: "identity-row",
            providerId: 1004,
            isActive: true,
            statusProviderId: AUTOMATION_STATUS.ACTIVE,
        }))
        renderInactiveIdentity()

        const user = await pickProvider(/Verificación esencial/i)
        await user.click(screen.getByRole("switch"))

        // La elección viaja DENTRO de la activación (payload atómico del backend).
        await waitFor(() => expect(toggle).toHaveBeenCalledWith("identity-row", true, 1004))
        await waitFor(() => expect(screen.queryByText(/Selección pendiente/i)).not.toBeInTheDocument())
    })

    it("si el backend rechaza el cambio en una fila activa, el selector vuelve al valor persistido", async () => {
        configure.mockRejectedValue(new Error("boom"))

        render(
            <AutomationCard
                {...baseProps}
                definition={definitionFor("identity-verification-main")}
                automation={makeAutomation({
                    uuid: "identity-row",
                    providerId: 1000,
                    executionOrder: 1,
                    guestType: "main_guest",
                    isActive: true,
                    statusProviderId: AUTOMATION_STATUS.ACTIVE,
                    provider: makeProvider(1000, "didit"),
                })}
                providers={[makeProvider(1000, "didit"), makeProvider(1004, "textract")]}
            />,
        )

        await pickProvider(/Verificación esencial/i)

        await waitFor(() => expect(configure).toHaveBeenCalledWith("identity-row", {
            statusProviderId: AUTOMATION_STATUS.ACTIVE,
            providerId: 1004,
        }))
        // El selector no queda ni en blanco ni mintiendo con la opción rechazada.
        await waitFor(() => {
            expect(screen.getByRole("combobox")).toHaveTextContent("Verificación avanzada")
        })
    })

    it("un cambio aceptado en fila activa persiste y reconcilia con la respuesta", async () => {
        const persisted = makeAutomation({
            uuid: "identity-row",
            providerId: 1004,
            isActive: true,
            statusProviderId: AUTOMATION_STATUS.ACTIVE,
        })
        configure.mockResolvedValue(persisted)

        render(
            <AutomationCard
                {...baseProps}
                definition={definitionFor("identity-verification-main")}
                automation={makeAutomation({
                    uuid: "identity-row",
                    providerId: 1000,
                    executionOrder: 1,
                    guestType: "main_guest",
                    isActive: true,
                    statusProviderId: AUTOMATION_STATUS.ACTIVE,
                    provider: makeProvider(1000, "didit"),
                })}
                providers={[makeProvider(1000, "didit"), makeProvider(1004, "textract")]}
            />,
        )

        await pickProvider(/Verificación esencial/i)

        await waitFor(() => expect(configure).toHaveBeenCalledWith("identity-row", {
            statusProviderId: AUTOMATION_STATUS.ACTIVE,
            providerId: 1004,
        }))
        await waitFor(() => expect(baseProps.onChanged).toHaveBeenCalledWith(persisted))
        // Fila activa: el flujo persistió de una vez, no hay activación pendiente.
        expect(screen.queryByText(/Selección pendiente/i)).not.toBeInTheDocument()
    })

    it("también permite volver de Esencial a Avanzada con el id del CATÁLOGO, no uno fijo", async () => {
        configure.mockResolvedValue(makeAutomation({
            uuid: "identity-row",
            providerId: 501,
            isActive: true,
            statusProviderId: AUTOMATION_STATUS.ACTIVE,
        }))
        const textract = makeProvider(502, "textract")
        const automation = makeAutomation({
            uuid: "identity-row",
            providerId: 502,
            executionOrder: 1,
            guestType: "main_guest",
            isActive: true,
            statusProviderId: AUTOMATION_STATUS.ACTIVE,
            provider: textract,
        })
        // Como lo arma PropertiesAutomation: ids desde el catálogo de identidad.
        const definition = bindCatalogProviders(
            definitionFor("identity-verification-main"),
            automation,
            [textract],
            ["textract"],
            resolveIdentityProviders([makeProvider(501, "didit"), textract]),
        )

        render(
            <AutomationCard
                {...baseProps}
                definition={definition}
                automation={automation}
                providers={[textract]}
            />,
        )

        await pickProvider(/Verificación avanzada/i)

        await waitFor(() => expect(configure).toHaveBeenCalledWith("identity-row", {
            statusProviderId: AUTOMATION_STATUS.ACTIVE,
            providerId: 501,
        }))
    })
})

describe("AutomationCard — protección SIRE", () => {
    it("persiste guest_filter=foreign_only aunque el valor guardado fuera all", async () => {
        const sire = makeProvider(2, "sire_colombia")
        configure.mockResolvedValue(makeAutomation({ isActive: true }))

        render(
            <AutomationCard
                {...baseProps}
                definition={definitionFor("sire-colombia-checkin")}
                automation={makeAutomation({
                    uuid: "sire-row",
                    providerId: 2,
                    provider: sire,
                    providerName: "sire_colombia",
                    executionOrder: 50,
                    parameters: {
                        document_type: "PA",
                        document_number: "123",
                        password: "secret",
                        guest_filter: "all",
                        triggerTypes: ["on_guest_checkin_completed"],
                    },
                })}
                providers={[sire]}
            />,
        )

        fireEvent.click(screen.getByRole("button", { name: "Configurar" }))
        fireEvent.click(screen.getByRole("button", { name: "Guardar Configuración" }))

        await waitFor(() => expect(configure).toHaveBeenCalledWith(
            "sire-row",
            expect.objectContaining({
                statusProviderId: AUTOMATION_STATUS.ACTIVE,
                parameters: expect.objectContaining({ guest_filter: "foreign_only" }),
            }),
        ))
    })
})

describe("AutomationCard — costo", () => {
    /** La definición ya ligada al catálogo, como la entrega `bindCatalogProviders`. */
    const priced = (definitionId: string, billing?: Provider["parameters"]["billing"]) => {
        const definition = definitionFor(definitionId)
        return {
            ...definition,
            providerOptions: definition.providerOptions.map((option) => ({ ...option, ...(billing ? { billing } : {}) })),
        }
    }
    const costLine = () => screen.getByText(/^Costo:/).closest("p")

    it("dice cuánto cuesta antes de activarla, con la tarifa y la unidad del backend", () => {
        render(
            <AutomationCard
                {...baseProps}
                definition={priced("tra-colombia", { billable: true, unit_cost: 0.5, scope: "per_execution" })}
                automation={null}
                providers={[makeProvider(1, "tra-colombia")]}
            />,
        )

        expect(costLine()).toHaveTextContent("Costo: 0,50 USD cada vez que se ejecuta")
    })

    it("con un `scope` desconocido muestra el monto sin inventarle unidad", () => {
        render(
            <AutomationCard
                {...baseProps}
                definition={priced("tra-colombia", { billable: true, unit_cost: 0.0625, scope: "per_month" })}
                automation={null}
                providers={[makeProvider(1, "tra-colombia")]}
            />,
        )

        expect(costLine()).toHaveTextContent(/^Costo: 0,0625 USD$/)
    })

    it.each([
        [{ billable: false, unit_cost: 0 }, "Sin costo"],
        [{ billable: true, unit_cost: 0 }, "Sin costo por ahora"],
        [undefined, "Puede generar costo"],
    ] as const)("tarifa %o → «%s»", (billing, expected) => {
        render(
            <AutomationCard
                {...baseProps}
                definition={priced("tra-colombia", billing)}
                automation={null}
                providers={[makeProvider(1, "tra-colombia")]}
            />,
        )

        // Anclado: «Sin costo» no debe aceptar «Sin costo por ahora».
        expect(costLine()?.textContent).toBe(`Costo: ${expected}`)
    })

    it("en identidad, la tarifa sigue al proveedor elegido y cada opción dice la suya", async () => {
        // Las tarifas llegan del catálogo real y las liga `bindCatalogProviders`,
        // igual que en `PropertiesAutomation`: nada escrito a mano en la prueba.
        const identity = (id: number, slug: string, verificationType: string, unitCost: number): Provider => ({
            ...makeProvider(id, slug),
            parameters: {
                ...makeProvider(id, slug).parameters,
                verification_type: verificationType,
                billing: { billable: true, unit_cost: unitCost, scope: "per_execution" },
            },
        })
        const catalog = [identity(1000, "didit", "session", 1.5), identity(1004, "textract", "document_upload", 0.25)]
        const automation = makeAutomation({
            uuid: "identity-row",
            providerId: 1000,
            executionOrder: 1,
            guestType: "main_guest",
            provider: catalog[0],
            providerName: "didit", // lo deriva `normalize()` del servicio
        })
        render(
            <AutomationCard
                {...baseProps}
                definition={bindCatalogProviders(
                    definitionFor("identity-verification-main"),
                    automation,
                    [],
                    [],
                    resolveIdentityProviders(catalog),
                )}
                automation={automation}
                providers={[]}
            />,
        )

        expect(costLine()).toHaveTextContent("Costo: 1,50 USD cada vez que se ejecuta")

        const user = userEvent.setup()
        await user.click(screen.getByRole("combobox"))
        expect(await screen.findByRole("option", { name: /Verificación avanzada.*1,50 USD/ })).toBeInTheDocument()
        await user.click(screen.getByRole("option", { name: /Verificación esencial.*0,25 USD/ }))

        expect(costLine()).toHaveTextContent("Costo: 0,25 USD cada vez que se ejecuta")
    })

    it("SIRE muestra el monto sin unidad: cobra una vez por reserva, no por ejecución", () => {
        render(
            <AutomationCard
                {...baseProps}
                definition={priced("sire-colombia-checkin", { billable: true, unit_cost: 0.35, scope: "per_execution" })}
                automation={null}
                providers={[makeProvider(2, "sire_colombia")]}
            />,
        )

        expect(costLine()?.textContent).toBe("Costo: 0,35 USD")
    })

    it("sin opciones de proveedor no invita a elegir: no hay selector", () => {
        render(
            <AutomationCard
                {...baseProps}
                definition={{ ...definitionFor("identity-verification-main"), providerOptions: [] }}
                automation={null}
                providers={[]}
            />,
        )

        expect(screen.queryByRole("combobox")).toBeNull()
        expect(costLine()?.textContent).toBe("Costo: Puede generar costo")
    })

    it("en Contrato, el firmante que falta en el catálogo toma la tarifa del provider de la fila", () => {
        const native: Provider = {
            ...makeProvider(1005, "hitguest_signature"),
            parameters: { ...makeProvider(1005, "hitguest_signature").parameters, billing: { billable: false, unit_cost: 0 } },
        }
        render(
            <AutomationCard
                {...baseProps}
                definition={{ ...definitionFor("digital-contract") }}
                automation={makeAutomation({
                    uuid: "contract-row",
                    providerId: 1005,
                    isActive: true,
                    provider: native,
                    parameters: {
                        contract_mode: "all_sources",
                        by_source: { all: { contract_type: "agreement_only", provider_slug: "hitguest_signature" } },
                    },
                })}
                providers={[]}
            />,
        )

        expect(screen.getByText(/^Contrato de alquiler · .* · Sin costo$/)).toBeInTheDocument()
    })

    it("en identidad, sin proveedor elegido, avisa que depende de la elección", () => {
        render(
            <AutomationCard
                {...baseProps}
                definition={priced("identity-verification-main", { billable: true, unit_cost: 1.5, scope: "per_execution" })}
                automation={null}
                providers={[]}
            />,
        )

        expect(costLine()).toHaveTextContent("Costo: depende del proveedor que elijas")
    })
})

describe("AutomationCard — TRA/SIRE con credenciales por alojamiento (contrato 2026-11-10)", () => {
    const tra = makeProvider(1, "tra_colombia")
    const traRow = (parameters: Record<string, unknown>) => makeAutomation({
        uuid: "tra-row", providerId: 1, executionOrder: 40, provider: tra, providerName: "tra_colombia", parameters,
    })
    const renderTra = (parameters: Record<string, unknown>) => render(
        <AutomationCard {...baseProps} definition={definitionFor("tra-colombia")} automation={traRow(parameters)} providers={[tra]} />,
    )

    it("en modo por alojamiento se activa sin token ni RNT de la propiedad, y la tarjeta dice el modo", async () => {
        toggle.mockResolvedValue(traRow({ credentials_scope: "listing" }))
        renderTra({ credentials_scope: "listing", triggerTypes: ["on_checkin_completed"] })
        expect(screen.getByText("por alojamiento")).toBeInTheDocument()

        fireEvent.click(screen.getByRole("switch", { name: "TRA Colombia" }))

        await waitFor(() => expect(toggle).toHaveBeenCalledWith("tra-row", true, 1))
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    })

    it("en modo propiedad sigue pidiendo las credenciales para activar", async () => {
        renderTra({ triggerTypes: ["on_checkin_completed"] })
        expect(screen.queryByText("por alojamiento")).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole("switch", { name: "TRA Colombia" }))
        // Abre la configuración para cargarlas (el aviso va por toast).
        expect(await screen.findByRole("dialog", { name: /Configurar: TRA Colombia/ })).toBeInTheDocument()
        expect(toggle).not.toHaveBeenCalled()
    })

    it("encender el interruptor oculta las credenciales y guarda «listing» sin pedirlas", async () => {
        configure.mockResolvedValue(traRow({ credentials_scope: "listing" }))
        renderTra({ triggerTypes: ["on_checkin_completed"] })
        fireEvent.click(screen.getByRole("button", { name: /Configurar/ }))
        expect(screen.getByPlaceholderText("Número RNT del establecimiento")).toBeInTheDocument()

        fireEvent.click(screen.getByRole("switch", { name: "Credenciales por alojamiento" }))
        expect(screen.queryByPlaceholderText("Número RNT del establecimiento")).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole("button", { name: "Guardar Configuración" }))

        await waitFor(() => expect(configure).toHaveBeenCalledWith("tra-row", {
            statusProviderId: AUTOMATION_STATUS.ACTIVE,
            providerId: 1,
            parameters: { triggerTypes: ["on_checkin_completed"], credentials_scope: "listing" },
        }))
    })

    it("apagarlo vuelve a mostrar las credenciales, guarda «property» y no borra las que había", async () => {
        configure.mockResolvedValue(traRow({}))
        renderTra({ credentials_scope: "listing", token: "guardado", rnt: "123", triggerTypes: ["on_checkin_completed"] })
        fireEvent.click(screen.getByRole("button", { name: /Configurar/ }))
        expect(screen.queryByPlaceholderText("Número RNT del establecimiento")).not.toBeInTheDocument()

        fireEvent.click(screen.getByRole("switch", { name: "Credenciales por alojamiento" }))
        expect(screen.getByPlaceholderText("Número RNT del establecimiento")).toBeInTheDocument()
        fireEvent.click(screen.getByRole("button", { name: "Guardar Configuración" }))

        // «No borra las que había»: el token intacto NO se reenvía (nota backend
        // 2026-11-12 §4: omitido conserva el guardado), el resto sí.
        await waitFor(() => expect(configure).toHaveBeenCalledWith("tra-row", expect.objectContaining({
            parameters: expect.objectContaining({ credentials_scope: "property", rnt: "123" }),
        })))
        expect("token" in configure.mock.calls[0][1].parameters).toBe(false)
    })

    it("un 422 en credentials_scope aparece junto al interruptor, asociado a él", async () => {
        const { ApiError } = await import("@/types/api")
        configure.mockRejectedValue(new ApiError(422, {
            message: "Datos inválidos",
            errors: { "parameters.credentials_scope": ["Esta automatización no admite credenciales por alojamiento."] },
        }))
        renderTra({ triggerTypes: ["on_checkin_completed"] })
        fireEvent.click(screen.getByRole("button", { name: /Configurar/ }))
        fireEvent.click(screen.getByRole("switch", { name: "Credenciales por alojamiento" }))
        fireEvent.click(screen.getByRole("button", { name: "Guardar Configuración" }))

        const message = await screen.findByText("Esta automatización no admite credenciales por alojamiento.")
        const scopeSwitch = screen.getByRole("switch", { name: "Credenciales por alojamiento" })
        expect(scopeSwitch.getAttribute("aria-describedby")).toContain(message.id)
        expect(scopeSwitch).toHaveAttribute("aria-invalid", "true")
    })

    it("fuera de TRA y SIRE no hay interruptor", () => {
        render(
            <AutomationCard
                {...baseProps}
                definition={{ ...definitionFor("guest-report-pdf"), order: 30 }}
                automation={null}
                providers={[makeProvider(1003, "pdf_report")]}
            />,
        )
        fireEvent.click(screen.getByRole("button", { name: /Configurar/i }))
        expect(screen.queryByRole("switch", { name: "Credenciales por alojamiento" })).not.toBeInTheDocument()
    })
})

describe("AutomationCard — quien no es el dueño no recibe el secreto (nota backend 2026-11-12)", () => {
    const tra = makeProvider(1, "tra_colombia")
    const renderTraWith = (over: Partial<PropertyAutomation>) => render(
        <AutomationCard
            {...baseProps}
            definition={definitionFor("tra-colombia")}
            automation={makeAutomation({
                uuid: "tra-row", providerId: 1, executionOrder: 40, provider: tra, providerName: "tra_colombia", ...over,
            })}
            providers={[tra]}
        />,
    )

    it("un token guardado que no llega (staff) no cuenta como faltante: se activa sin pedirlo", async () => {
        toggle.mockResolvedValue(makeAutomation({ uuid: "tra-row", providerId: 1, provider: tra, providerName: "tra_colombia" }))
        renderTraWith({ parameters: { rnt: "123", triggerTypes: ["on_checkin_completed"] }, storedSecretKeys: ["token"], secretHints: { token: "3f9a" } })
        fireEvent.click(screen.getByRole("switch", { name: "TRA Colombia" }))
        await waitFor(() => expect(toggle).toHaveBeenCalledWith("tra-row", true, 1))
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    })

    it("cuando el backend informa la completitud, manda él: completas activa, incompletas pide lo que falta", async () => {
        toggle.mockResolvedValue(makeAutomation({ uuid: "tra-row", providerId: 1, provider: tra, providerName: "tra_colombia" }))
        const { unmount } = renderTraWith({ parameters: { triggerTypes: ["on_checkin_completed"] }, credentialsComplete: true })
        fireEvent.click(screen.getByRole("switch", { name: "TRA Colombia" }))
        await waitFor(() => expect(toggle).toHaveBeenCalled())
        unmount()
        toggle.mockClear()

        renderTraWith({ parameters: { token: "x", rnt: "1", triggerTypes: ["on_checkin_completed"] }, credentialsComplete: false, missingCredentialKeys: ["rnt"] })
        fireEvent.click(screen.getByRole("switch", { name: "TRA Colombia" }))
        expect(await screen.findByRole("dialog", { name: /Configurar: TRA Colombia/ })).toBeInTheDocument()
        expect(toggle).not.toHaveBeenCalled()
    })

    it("en la configuración, el secreto oculto se ve «Guardada» con la pista y no se puede pisar", () => {
        renderTraWith({ parameters: { rnt: "123", triggerTypes: ["on_checkin_completed"] }, storedSecretKeys: ["token"], secretHints: { token: "3f9a" } })
        fireEvent.click(screen.getByRole("button", { name: /Configurar/ }))
        const dialog = screen.getByRole("dialog", { name: /Configurar: TRA Colombia/ })
        expect(dialog).toHaveTextContent("••••3f9a · Guardada")
        expect(dialog).toHaveTextContent("Solo el dueño de la propiedad puede verla o cambiarla.")
        expect(dialog.querySelector('input[type="password"]')).toBeNull()
    })
})

describe("AutomationCard — la configuración no reenvía un secreto intacto (auditoría 2026-11-14)", () => {
    const tra = makeProvider(1, "tra_colombia")
    const owner = () => makeAutomation({
        uuid: "tra-row", providerId: 1, executionOrder: 40, provider: tra, providerName: "tra_colombia",
        parameters: { token: "SENTINEL-OWNER-TOKEN", rnt: "123", triggerTypes: ["on_checkin_completed"] },
        storedSecretKeys: ["token"], secretHints: {},
    })
    const renderOwner = () => render(
        <AutomationCard {...baseProps} definition={definitionFor("tra-colombia")} automation={owner()} providers={[tra]} />,
    )

    it("el dueño ve su token y, si no lo cambia, guardar no lo manda (no pisa una rotación hecha en otra sesión)", async () => {
        configure.mockResolvedValue(owner())
        renderOwner()
        fireEvent.click(screen.getByRole("button", { name: /Configurar/ }))
        const token = screen.getByLabelText(/Token API TRA/)
        expect(token).toHaveAttribute("type", "password")
        expect(token).toHaveValue("SENTINEL-OWNER-TOKEN")
        fireEvent.click(screen.getByRole("button", { name: "Guardar Configuración" }))
        await waitFor(() => expect(configure).toHaveBeenCalled())
        const sent = configure.mock.calls[0][1].parameters
        expect(sent).toEqual(expect.objectContaining({ rnt: "123" }))
        expect("token" in sent).toBe(false)
        expect(JSON.stringify(configure.mock.calls[0])).not.toContain("SENTINEL-OWNER-TOKEN")
    })

    it("escribir y vaciar el token tampoco lo manda: vacío conserva el guardado", async () => {
        configure.mockResolvedValue(owner())
        renderOwner()
        fireEvent.click(screen.getByRole("button", { name: /Configurar/ }))
        const token = screen.getByLabelText(/Token API TRA/)
        fireEvent.change(token, { target: { value: "otro" } })
        fireEvent.change(token, { target: { value: "" } })
        expect(screen.getByText("Ya configurado; déjalo vacío para conservarlo.")).toBeInTheDocument()
        fireEvent.click(screen.getByRole("button", { name: "Guardar Configuración" }))
        await waitFor(() => expect(configure).toHaveBeenCalled())
        expect("token" in configure.mock.calls[0][1].parameters).toBe(false)
    })

    it("si lo reemplaza, se manda el nuevo", async () => {
        configure.mockResolvedValue(owner())
        renderOwner()
        fireEvent.click(screen.getByRole("button", { name: /Configurar/ }))
        fireEvent.change(screen.getByLabelText(/Token API TRA/), { target: { value: "token-nuevo" } })
        fireEvent.click(screen.getByRole("button", { name: "Guardar Configuración" }))
        await waitFor(() => expect(configure).toHaveBeenCalled())
        expect(configure.mock.calls[0][1].parameters.token).toBe("token-nuevo")
    })

    it("con un backend anterior a la nota (sin storedSecretKeys) no precarga el valor: podía venir enmascarado", () => {
        render(
            <AutomationCard
                {...baseProps}
                definition={definitionFor("tra-colombia")}
                automation={makeAutomation({
                    uuid: "tra-row", providerId: 1, executionOrder: 40, provider: tra, providerName: "tra_colombia",
                    parameters: { token: "********", rnt: "123", triggerTypes: ["on_checkin_completed"] },
                })}
                providers={[tra]}
            />,
        )
        fireEvent.click(screen.getByRole("button", { name: /Configurar/ }))
        expect(screen.getByLabelText(/Token API TRA/)).toHaveValue("")
        expect(screen.getByText("Ya configurado; déjalo vacío para conservarlo.")).toBeInTheDocument()
    })

    it("«incompleto» con claves desconocidas y todos los valores presentes tampoco termina en «listo»", async () => {
        render(
            <AutomationCard
                {...baseProps}
                definition={definitionFor("tra-colombia")}
                automation={makeAutomation({
                    uuid: "tra-row", providerId: 1, executionOrder: 40, provider: tra, providerName: "tra_colombia",
                    parameters: { token: "x", rnt: "1", triggerTypes: ["on_checkin_completed"] },
                    credentialsComplete: false, missingCredentialKeys: ["otra_cosa"],
                })}
                providers={[tra]}
            />,
        )
        fireEvent.click(screen.getByRole("switch", { name: "TRA Colombia" }))
        expect(await screen.findByRole("dialog", { name: /Configurar: TRA Colombia/ })).toBeInTheDocument()
        expect(toggle).not.toHaveBeenCalled()
    })

    it("«incompleto» con claves que no corresponden a ningún campo no se da por completo", async () => {
        render(
            <AutomationCard
                {...baseProps}
                definition={definitionFor("tra-colombia")}
                automation={makeAutomation({
                    uuid: "tra-row", providerId: 1, executionOrder: 40, provider: tra, providerName: "tra_colombia",
                    parameters: { triggerTypes: ["on_checkin_completed"] },
                    credentialsComplete: false, missingCredentialKeys: ["algo_que_el_front_no_conoce"],
                })}
                providers={[tra]}
            />,
        )
        fireEvent.click(screen.getByRole("switch", { name: "TRA Colombia" }))
        expect(await screen.findByRole("dialog", { name: /Configurar: TRA Colombia/ })).toBeInTheDocument()
        expect(toggle).not.toHaveBeenCalled()
    })
})

describe("AutomationCard — credenciales rechazadas (nota backend 2026-11-11)", () => {
    const tra = makeProvider(1, "tra_colombia")
    const paused = () => makeAutomation({
        uuid: "tra-row", providerId: 1, executionOrder: 40, provider: tra, providerName: "tra_colombia",
        parameters: { rnt: "123", triggerTypes: ["on_checkin_completed"] },
        storedSecretKeys: ["token"], secretHints: {},
        credentialsStatus: { status: "rejected", reason: "token_rejected", providerMessage: "Token inválido.", since: "2026-11-11T08:15:02-05:00" },
    })

    it("muestra el aviso con el motivo traducido, el mensaje del proveedor y desde cuándo", () => {
        render(<AutomationCard {...baseProps} definition={definitionFor("tra-colombia")} automation={paused()} providers={[tra]} />)
        expect(screen.getByText(/Credenciales rechazadas desde el/)).toBeInTheDocument()
        expect(screen.getByText(/Ministerio rechazó el token/)).toBeInTheDocument()
        expect(screen.getByText("Mensaje del proveedor: Token inválido.")).toBeInTheDocument()
    })

    it("«Actualizar credenciales» abre la configuración, y guardar sin tocar nada manda el RNT: reanuda la pausa A PROPÓSITO", async () => {
        // Decisión explícita (nota §5): cualquier guardado con campos de credenciales
        // levanta la pausa; volver a guardar es el «inténtalo otra vez» del PM. El
        // secreto intacto sigue sin viajar.
        configure.mockResolvedValue({ ...paused(), credentialsStatus: null })
        render(<AutomationCard {...baseProps} definition={definitionFor("tra-colombia")} automation={paused()} providers={[tra]} />)
        fireEvent.click(screen.getByRole("button", { name: /Actualizar credenciales/ }))
        expect(screen.getByRole("dialog", { name: /Configurar: TRA Colombia/ })).toBeInTheDocument()
        fireEvent.click(screen.getByRole("button", { name: "Guardar Configuración" }))
        await waitFor(() => expect(configure).toHaveBeenCalled())
        const sent = configure.mock.calls[0][1].parameters
        expect(sent).toEqual(expect.objectContaining({ rnt: "123" }))
        expect("token" in sent).toBe(false)
    })

    it("sin pausa no hay aviso", () => {
        render(<AutomationCard {...baseProps} definition={definitionFor("tra-colombia")} automation={{ ...paused(), credentialsStatus: null }} providers={[tra]} />)
        expect(screen.queryByText(/Credenciales rechazadas/)).toBeNull()
        expect(screen.queryByRole("button", { name: /Actualizar credenciales/ })).toBeNull()
    })
})
