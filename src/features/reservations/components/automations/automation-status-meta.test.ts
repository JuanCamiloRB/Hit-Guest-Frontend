import { describe, it, expect } from "vitest"
import { AUTOMATION_DEFINITIONS } from "@/features/properties/data/automation-definitions"
import type { AutomationLiveStatus } from "@/features/properties/types/automation"
import {
    STATUS_META,
    NOT_APPLICABLE_META,
    PROVIDER_LABELS,
    getStatusMeta,
    automationTitle,
    errorMessage,
    isAbandonedTimeout,
    recordFailureText,
} from "./automation-status-meta"

describe("PROVIDER_LABELS", () => {
    // El PM configura "Verificación avanzada"/"esencial" en Propiedades;
    // mostrarle "Didit" o "AWS Textract" en Operaciones le hablaba de un
    // proveedor que nunca vio, con otro vocabulario para lo mismo.
    it("usa las mismas palabras que la pantalla de configuración", () => {
        expect(PROVIDER_LABELS.didit).toBe("Verificación avanzada")
        expect(PROVIDER_LABELS.textract).toBe("Verificación esencial")
    })

    // Las definiciones escriben los slugs con guion; el API los manda con
    // guion bajo. Sin canonicalizar, estas claves no existirían.
    it("indexa por el slug canónico que llega del API", () => {
        expect(PROVIDER_LABELS.pdf_report).toBeDefined()
        expect(PROVIDER_LABELS.tra_colombia).toBeDefined()
        expect(PROVIDER_LABELS.sire_colombia).toBeDefined()
    })

    it("nombra al organismo donde aporta más que el proveedor", () => {
        expect(PROVIDER_LABELS.sire_colombia).toBe("Migración Colombia · SIRE")
        expect(PROVIDER_LABELS.tra_colombia).toBe("MinCIT · TRA")
    })
})

describe("automationTitle", () => {
    /** El título canónico que el PM ve al configurar la propiedad. */
    const titleOf = (definitionId: string) =>
        AUTOMATION_DEFINITIONS.find((d) => d.id === definitionId)!.title

    // Se asierta el JOIN (nombre inglés → definición correcta), no el texto:
    // si se copiaran los strings acá volveríamos a tener dos listas que se
    // desincronizan, que es justo el bug que esto arregla.
    it("resuelve el título desde la definición canónica de Propiedades", () => {
        expect(automationTitle("didit", "Identity Verification - Main Guest"))
            .toBe(titleOf("identity-verification-main"))
        expect(automationTitle("textract", "Identity Verification - Secondary Guests"))
            .toBe(titleOf("identity-verification-secondary"))
        expect(automationTitle("pdf_report", "Guest Report PDF"))
            .toBe(titleOf("guest-report-pdf"))
        expect(automationTitle("ttlock", "Smart Lock Codes"))
            .toBe(titleOf("smart-lock-codes"))
    })

    // Operaciones y Propiedades nombraban la misma automatización distinto
    // ("Códigos de acceso" vs "Códigos de Cerradura Inteligente").
    it("usa las mismas palabras que la pantalla de configuración", () => {
        expect(automationTitle("ttlock", "Smart Lock Codes"))
            .toBe("Códigos de Cerradura Inteligente")
    })

    it("tells the two identity-verification rows apart despite the shared slug", () => {
        const main = automationTitle("didit", "Identity Verification - Main Guest")
        const secondary = automationTitle("didit", "Identity Verification - Secondary Guests")
        expect(main).not.toBe(secondary)
    })

    it("is case- and dash-insensitive", () => {
        expect(automationTitle("didit", "IDENTITY VERIFICATION – MAIN GUEST"))
            .toBe(titleOf("identity-verification-main"))
    })

    // La fila de firma puede llegar con `tufirma` (legacy) o `hitguest_signature`
    // y con un nombre que no sea "Digital Contract", así que se resuelve por slug.
    it("lets a provider override win over the name map", () => {
        expect(automationTitle("tufirma", "Digital Contract")).toBe(titleOf("digital-contract"))
        expect(automationTitle("hitguest_signature", "Whatever The Backend Calls It"))
            .toBe(titleOf("digital-contract"))
    })

    // Regresión: la normalización usaba `\s*` alrededor del guion, así que el
    // guion interno de "Check-in" se convertía en " - " y la clave terminaba
    // como "sire colombia - check - in". Las dos entradas de SIRE del mapa eran
    // código muerto y la fila mostraba el nombre en inglés.
    // Nombres tomados de una respuesta real de /automation-status.
    it("no rompe el guion interno de Check-in/Check-out", () => {
        expect(automationTitle("sire_colombia", "SIRE Colombia - Check-in"))
            .toBe(titleOf("sire-colombia-checkin"))
        expect(automationTitle("sire_colombia", "SIRE Colombia - Check-out"))
            .toBe(titleOf("sire-colombia-checkout"))
    })

    // Los 6 nombres exactos que devuelve /automation-status para una propiedad
    // configurada: ninguno debe quedarse en inglés.
    it("traduce los nombres reales del payload de automation-status", () => {
        const real: [string, string][] = [
            ["didit", "Identity Verification - Main Guest"],
            ["textract", "Identity Verification - Secondary Guests"],
            ["hitguest_signature", "Digital Contract"],
            ["pdf_report", "Guest Report PDF"],
            ["sire_colombia", "SIRE Colombia - Check-in"],
            ["sire_colombia", "SIRE Colombia - Check-out"],
        ]
        for (const [slug, name] of real) {
            expect(automationTitle(slug, name), name).not.toBe(name)
        }
    })

    it("falls back to the raw backend name instead of hiding an unknown automation", () => {
        expect(automationTitle("brand_new", "Something Unmapped")).toBe("Something Unmapped")
    })
})

describe("getStatusMeta", () => {
    it("maps every live status to a tone", () => {
        const statuses: AutomationLiveStatus[] = ["completed", "failed", "pending", "not_started"]
        for (const status of statuses) {
            expect(STATUS_META[status], status).toBeDefined()
        }
        expect(STATUS_META.completed.tone).toBe("success")
        expect(STATUS_META.failed.tone).toBe("danger")
    })

    it("pulses only while a run is in flight", () => {
        expect(STATUS_META.pending.pulse).toBe(true)
        expect(STATUS_META.completed.pulse).toBeUndefined()
    })

    // Un fallo tras un éxito previo es degradación, no caída dura.
    it("downgrades a post-success failure to a warning", () => {
        const meta = getStatusMeta({ status: "failed", wasSuccessful: true, lastError: null })
        expect(meta.tone).toBe("warning")
        expect(meta.label).toBe("Falló tras éxito")
    })

    // Nota backend 2026-12-08: cerrada por la limpieza nocturna, no un rechazo.
    it("abandoned_timeout no se muestra como fallo, aunque hubiera éxito antes", () => {
        for (const lastError of ["abandoned_timeout", " abandoned_timeout "]) {
            expect(getStatusMeta({ status: "failed", wasSuccessful: false, lastError })).toEqual({ label: "Sin completar", tone: "idle" })
        }
        expect(getStatusMeta({ status: "failed", wasSuccessful: true, lastError: "abandoned_timeout" }).label).toBe("Sin completar")
        expect(errorMessage("abandoned_timeout")).toBe("El huésped no completó la verificación.")
        // Solo con `failed`; y otro código sigue siendo un fallo.
        expect(getStatusMeta({ status: "completed", wasSuccessful: true, lastError: "abandoned_timeout" }).label).toBe("Completado")
        expect(getStatusMeta({ status: "failed", wasSuccessful: false, lastError: "identity_not_verified" }).tone).toBe("danger")
        expect(isAbandonedTimeout(null)).toBe(false)
        expect(isAbandonedTimeout({ message: "abandoned_timeout", httpStatus: null, httpBody: null })).toBe(true)
    })

    it("keeps a first-time failure at danger", () => {
        expect(getStatusMeta({ status: "failed", wasSuccessful: false, lastError: null }).tone).toBe("danger")
    })

    // "No aplica" no es un estado: se pinta como ausencia (tone "none" => guion)
    // para que deje de competir con las filas que sí piden acción.
    it("renders 'no aplica' as absence rather than another pill", () => {
        expect(NOT_APPLICABLE_META.tone).toBe("none")
    })
})

describe("errorMessage — códigos envueltos en mensajes largos", () => {
    it("el 402 del proveedor de firmas se traduce a una instrucción, no al JSON crudo", () => {
        // Observado en producción (2026-09-04): la tarjeta de Contrato mostraba el
        // envoltorio HTTP con el path truncado.
        const crudo = 'HTTP request returned status code 402: {"message":"SIGNATURES.ERRORS.INSUFFICIENT_SIGNATURES","statusCode":402,"path":"/api/public/documents/transactions-batch (truncated...)'
        expect(errorMessage(crudo)).toMatch(/sin cupo de firmas/)
        expect(errorMessage(crudo)).not.toMatch(/statusCode/)
    })

    it("un error desconocido se muestra tal cual: el detalle del backend no se pierde", () => {
        expect(errorMessage("Algo específico del backend")).toBe("Algo específico del backend")
    })
})

describe("errorMessage — credentials_missing (TRA/SIRE por alojamiento, contrato 2026-11-10)", () => {
    it("traduce el código, venga como string (automation-status) o como {message} (automation-records)", () => {
        const expected = /Faltan las credenciales de este alojamiento/
        expect(errorMessage("credentials_missing")).toMatch(expected)
        expect(errorMessage({ message: "credentials_missing", httpStatus: null, httpBody: null })).toMatch(expected)
        expect(errorMessage("credentials_missing")).not.toMatch(/credentials_missing/)
    })
})

describe("errorMessage — códigos de Kunas sin `displayMessage` (notas backend 2026-12-17 y 2026-12-18)", () => {
    it("ota_chat_not_enabled: por propiedad o por permiso, que salió por correo si había, y qué hacer", () => {
        const text = errorMessage({ message: "ota_chat_not_enabled", httpStatus: null, httpBody: null })
        expect(text).toMatch(/esta propiedad no tiene ese chat habilitado en Kunas/)
        expect(text).toMatch(/no tiene permiso/)
        expect(text).toMatch(/Si la reserva tiene correo, se envió por correo/)
        expect(text).toMatch(/reenvía el link/)
        expect(text).not.toMatch(/ota_chat_not_enabled/)
        expect(errorMessage("ota_chat_not_enabled")).toBe(text)
    })

    it("kunas_token_rejected: es de HIT, no le pide nada al cliente", () => {
        const text = errorMessage({ message: "kunas_token_rejected", httpStatus: null, httpBody: null })
        expect(text).toMatch(/Kunas rechazó la conexión de HIT/)
        expect(text).toMatch(/No tienes que hacer nada/)
        expect(text).not.toMatch(/kunas_token_rejected/)
    })

    it("otro rechazo de Kunas se sigue mostrando tal cual llega", () => {
        expect(errorMessage({ message: "Invalid request..", httpStatus: 403, httpBody: null })).toBe("Invalid request..")
    })
})

describe("recordFailureText — `displayMessage` manda (nota backend 2026-12-18)", () => {
    const lastError = { message: "ota_chat_not_enabled", httpStatus: null, httpBody: null }

    it("muestra el texto del backend tal cual, no la traducción local del código", () => {
        expect(recordFailureText({ lastError, displayMessage: "Texto del backend." })).toBe("Texto del backend.")
    })

    it("sin `displayMessage` (registro anterior a la nota) traduce el código", () => {
        expect(recordFailureText({ lastError, displayMessage: null })).toBe(errorMessage(lastError))
        expect(recordFailureText({ lastError })).toBe(errorMessage(lastError))
    })
})

describe("errorMessage — TRA sin ciudad o rechazado por el Ministerio (nota backend 2026-12-17)", () => {
    it("guest_residence_missing: qué falta, que no se cobró y qué hacer, sin prometer un botón", () => {
        const text = errorMessage({ message: "guest_residence_missing", httpStatus: null, httpBody: null })
        expect(text).toMatch(/no tiene ciudad de residencia ni ciudad de procedencia/)
        expect(text).toMatch(/no se reportó a TRA ni se cobró/)
        expect(text).not.toMatch(/guest_residence_missing/)
        expect(errorMessage("guest_residence_missing")).toBe(text)
    })

    it("tra_data_rejected: el Ministerio rechazó, se reembolsó y hay que corregir el dato", () => {
        const text = errorMessage({ message: "tra_data_rejected", httpStatus: null, httpBody: null })
        expect(text).toMatch(/El Ministerio rechazó los datos enviados a TRA/)
        expect(text).toMatch(/se reembolsó/)
        expect(text).not.toMatch(/tra_data_rejected/)
        expect(errorMessage("tra_data_rejected")).toBe(text)
    })
})
