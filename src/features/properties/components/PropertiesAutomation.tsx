"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import { useFormContext } from "react-hook-form"
import { Sparkles } from "lucide-react"
import { IconBadge } from "@/components/ui/icon-badge"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { automationService, canonicalSlug } from "../services/automation-service"
import { listingsService } from "../services/listings-service"
import { reservationSourceService, type ReservationSource } from "../services/reservation-source-service"
import {
    bindCatalogProviders,
    buildAutomationSlots,
    isAutomationProvider,
    missingIdentityProviders,
    withIdentityProviders,
} from "../lib/automation-catalog"
import { DELIVERY_PROVIDERS, partitionCheckinLinkDelivery, providerBilling } from "../lib/checkin-link-delivery"
import { effectiveLinkDeliveryConfigured } from "../lib/pending-checkin-links"
import { PendingCheckinLinksCard } from "./PendingCheckinLinks"
import { findCredentialSibling } from "../lib/credentials-scope"
import { catalogService } from "@/features/auth/services/catalog-service"
import type { PropertyAutomation, Provider } from "../types/automation"
import { EMPTY_IDENTITY_CATALOG, resolveIdentityProviders, type IdentityProviderCatalog } from "../lib/identity-providers"
import { AutomationCard, CheckinLinkDeliveryCard, type ListingMeta } from "./automations"
import { FeedbackBanner } from "@/components/ui/feedback-banner"
import { LoadingState } from "@/components/ui/loading-state"
import { EmptyState } from "@/components/ui/empty-state"
import { Heading } from "@/components/ui/heading"

interface CountryCatalogItem {
    id: string | number
    iso2?: string
    extra?: { iso2?: string }
}

interface PropertyListingRow {
    uuid: string
    name?: string | null
    internalName?: string | null
    internal_name?: string | null
}

interface Props {
    /** Jumps the parent Tabs to "documents" — where contract text + signature routing now lives. */
    onNavigateToDocuments?: () => void
    /**
     * `linkDeliveryConfigured` de la propiedad (contrato 2026-11-28): `false` =
     * importada nueva sin envío del link activo, no sale ningún link. `null` = no
     * se sabe (backend sin la clave): comportamiento histórico, email por defecto.
     */
    linkDeliveryConfigured?: boolean | null
    /** Avisa cuando el envío del link queda activo aquí, para que la ficha retire su aviso. */
    onLinkDeliveryActiveChange?: (active: boolean) => void
}

/** Ancla de la tarjeta del envío del link: el atajo «Configurar envío» lleva aquí. */
export const CHECKIN_LINK_DELIVERY_ANCHOR = "checkin-link-delivery"


/**
 * La fila que queda tras guardar una automatización.
 * - Algunas respuestas de `configure` omiten el provider anidado: se conserva
 *   hasta la próxima lectura completa para que el ruteo semántico no cambie.
 * - Una respuesta sin `credentialsStatus` no levanta una pausa que ya se veía
 *   (nota 2026-11-11): se conserva hasta la próxima lectura completa.
 */
export function mergeConfiguredAutomation(previous: PropertyAutomation, updated: PropertyAutomation): PropertyAutomation {
    return {
        ...updated,
        provider: updated.provider ?? previous.provider,
        providerName: updated.providerName ?? previous.providerName,
        credentialsStatus: updated.credentialsStatus !== undefined ? updated.credentialsStatus : previous.credentialsStatus,
    }
}

export function PropertiesAutomation({ onNavigateToDocuments, linkDeliveryConfigured = null, onLinkDeliveryActiveChange }: Props) {
    const { watch } = useFormContext()
    const propertyUuid: string = watch("uuid") ?? ""
    const countryId: number | undefined = watch("countryId")
    // Pista del canal OTA (§13.3): el backend manda `pmsIdentifiers` y el
    // formulario lo guarda como `externalPmsIds`. Es una PISTA — la integración
    // puede estar inactiva; el 422 de `configure` es la fuente de verdad.
    const externalPmsIds: unknown = watch("externalPmsIds")
    const pmsConnected = Array.isArray(externalPmsIds) && externalPmsIds.length > 0

    const [automations, setAutomations] = useState<PropertyAutomation[]>([])
    const [providers, setProviders] = useState<Provider[]>([])
    const [countryProviderSlugs, setCountryProviderSlugs] = useState<string[]>([])
    /**
     * Avanzada y Esencial, resueltas por `verification_type` sobre el catálogo
     * COMPLETO (sin el filtro de «es automatización», que descartaba proveedores
     * de identidad y dejaba solo el guardado). Única fuente de sus ids.
     */
    const [identityCatalog, setIdentityCatalog] = useState<IdentityProviderCatalog>(EMPTY_IDENTITY_CATALOG)
    const [listings, setListings] = useState<ListingMeta[]>([])
    const [sources, setSources] = useState<ReservationSource[]>([])
    /**
     * Providers del envío del link, resueltos aparte por slug: pueden llegar sin
     * `applicable_countries` y quedar fuera de `GET /providers?country=` (la
     * misma trampa de didit/textract). WhatsApp es el de la fila (sin él no se
     * puede crear); OTA solo aporta su tarifa (§13.2). `null` = no disponible.
     */
    const [deliveryProviders, setDeliveryProviders] = useState<{
        whatsapp: Provider | null
        ota_inbox: Provider | null
    }>({ whatsapp: null, ota_inbox: null })
    const [completedRequestKey, setCompletedRequestKey] = useState("")
    const [loadFailure, setLoadFailure] = useState<{ key: string; message: string } | null>(null)
    /**
     * Clave de la carga en la que falló el catálogo sin filtrar de proveedores de
     * identidad. El resto de la pestaña sigue usable, pero el selector de
     * Avanzada/Esencial puede quedar con una sola opción: hay que decirlo y
     * ofrecer reintentar, no dejar al PM frente a un selector incompleto.
     */
    const [identityCatalogFailedKey, setIdentityCatalogFailedKey] = useState<string | null>(null)
    const [reloadCount, setReloadCount] = useState(0)
    // Al guardar credenciales de SIRE en las dos automatizaciones, el panel de la
    // otra tarjeta tiene datos viejos: este contador le pide recargar.
    const [mirrorVersions, setMirrorVersions] = useState<Record<string, number>>({})
    const requestKey = `${propertyUuid}:${countryId ?? ""}:${reloadCount}`
    const loading = !!propertyUuid && completedRequestKey !== requestKey
    const loadError = loadFailure?.key === requestKey ? loadFailure.message : null

    // The backend creates a country-specific automation map. Load exactly that
    // map (with providers sideloaded) and filter the provider catalog by the
    // property's ISO2 — never render the old universal 1..8 template.
    useEffect(() => {
        if (!propertyUuid) return
        let active = true

        const load = async () => {
            const countries = await catalogService.getCountries() as CountryCatalogItem[]
            const country = countries.find(item => Number(item.id) === Number(countryId))
            const countryIso2 = country?.extra?.iso2 ?? country?.iso2
            if (!countryIso2) {
                throw new Error("No se pudo resolver el país de la propiedad.")
            }

            const [automationRows, countryProviderRows, listingRows, sourceRows] = await Promise.all([
                automationService.list(propertyUuid, { includeProvider: true }),
                automationService.listProviders({ statusProviderId: 8, country: countryIso2 }),
                listingsService.listByProperty(propertyUuid),
                // Solo para traducir las claves de `by_source` a nombres en la
                // tarjeta de Contrato. Cosmético a propósito: si falla, la tarjeta
                // muestra el id crudo del canal — nunca se bloquea la pestaña ni
                // se oculta el routing por no tener el catálogo.
                reservationSourceService.list().catch(() => [] as ReservationSource[]),
            ])

            // Avanzada y Esencial no traen país y el filtro las omite: se buscan
            // en el catálogo sin filtrar, solo si falta alguna. Si esa consulta
            // falla, la pestaña sigue cargando y se avisa con opción de reintentar.
            let identityCatalogFailed = false
            const providerRows = missingIdentityProviders(countryProviderRows)
                ? withIdentityProviders(
                    countryProviderRows,
                    await automationService.listProviders({ statusProviderId: 8 }).catch((error) => {
                        console.error("[PropertiesAutomation] no se pudieron cargar los proveedores de identidad:", error)
                        identityCatalogFailed = true
                        return [] as Provider[]
                    }),
                )
                : countryProviderRows

            if (!active) return
            setLoadFailure(null)
            setIdentityCatalogFailedKey(identityCatalogFailed ? requestKey : null)
            setAutomations([...automationRows].sort((a, b) => a.executionOrder - b.executionOrder))
            // Preserve a currently configured provider even if it was deactivated
            // after configuration; otherwise its selector would appear blank.
            const providerMap = new Map(providerRows.map((provider) => [provider.id, provider]))
            for (const automation of automationRows) {
                if (automation.provider) providerMap.set(automation.provider.id, automation.provider)
            }
            const allProviders = Array.from(providerMap.values())
            // Conectores (sin slug) y providers que el backend declara «no
            // automatización» (`automationType: null`) no llegan a ningún
            // selector ni tarjeta genérica — ver `isAutomationProvider`.
            const automationProviders = allProviders.filter(isAutomationProvider)
            // Los del envío del link se resuelven sobre la lista COMPLETA (el de
            // OTA no es automatización) y, si no están, por `name[has]`. Un fallo
            // acá es cosmético: la tarjeta dice que el canal no está disponible.
            const [whatsapp, otaInbox] = await Promise.all(
                (["whatsapp", "ota_inbox"] as const).map((channel) =>
                    automationService
                        .findProviderBySlug(DELIVERY_PROVIDERS[channel].slug, DELIVERY_PROVIDERS[channel].nameHint, allProviders)
                        .catch(() => null),
                ),
            )
            if (!active) return
            setProviders(automationProviders)
            setIdentityCatalog(resolveIdentityProviders(allProviders))
            setDeliveryProviders({ whatsapp, ota_inbox: otaInbox })
            setCountryProviderSlugs(providerRows.flatMap((provider) =>
                provider.parameters?.slug ? [canonicalSlug(provider.parameters.slug)] : [],
            ))
            setListings(
                (listingRows as PropertyListingRow[]).map(l => ({
                    uuid: l.uuid,
                    name: l.name ?? "Unidad sin nombre",
                    internalName: l.internalName ?? l.internal_name ?? null,
                }))
            )
            setSources(sourceRows)
        }

        load()
            .catch((error) => {
                console.error("[PropertiesAutomation] load error:", error)
                if (active) {
                    setAutomations([])
                    setProviders([])
                    setIdentityCatalog(EMPTY_IDENTITY_CATALOG)
                    setCountryProviderSlugs([])
                    setListings([])
                    setSources([])
                    setDeliveryProviders({ whatsapp: null, ota_inbox: null })
                    setIdentityCatalogFailedKey(null)
                    setLoadFailure({
                        key: requestKey,
                        message: error instanceof Error ? error.message : "No se pudieron cargar las automatizaciones.",
                    })
                }
            })
            .finally(() => { if (active) setCompletedRequestKey(requestKey) })

        return () => { active = false }
    }, [propertyUuid, countryId, requestKey])

    const identityCatalogFailed = identityCatalogFailedKey === requestKey

    const handleChanged = useCallback((updated: PropertyAutomation | null, automationUuid: string | null) => {
        setAutomations(prev => {
            // Fila recién creada: no había uuid previo al que apuntar.
            if (!automationUuid) {
                return updated
                    ? [...prev, updated].sort((a, b) => a.executionOrder - b.executionOrder)
                    : prev
            }
            if (!updated) return prev.filter(a => a.uuid !== automationUuid)
            const previous = prev.find(a => a.uuid === automationUuid)
            const merged = previous ? mergeConfiguredAutomation(previous, updated) : updated
            const exists = previous != null
            return exists
                ? prev.map(a => a.uuid === automationUuid ? merged : a)
                : [...prev, merged].sort((a, b) => a.executionOrder - b.executionOrder)
        })
    }, [])

    /**
     * Lo que se renderiza NO es la lista cruda del backend.
     *
     * `GET /properties/{uuid}/automations` solo devuelve las filas que existen.
     * El alta neutral omite `automations`: el backend crea los dos slots
     * estructurales de identidad, mientras TTLock, PDF, TRA y SIRE no tienen fila
     * y por eso no había tarjeta; sin tarjeta, tampoco había forma de crearlas.
     *
     * `buildAutomationSlots` cruza esas filas con los `default_setup.slots` que
     * publican los providers de `GET /providers?country=`: quien ya tiene fila se
     * comporta igual que siempre, y quien no la tiene aparece como tarjeta
     * disponible. El PM crea la fila inactiva desde la tarjeta y luego la activa
     * mediante `/configure`, después de completar credenciales y disparadores.
     * Nombre, orden y campos salen del backend, no de una lista fija acá.
     */
    // El envío del link tiene tarjeta propia (canales, sin disparadores ni
    // credenciales): se separa ANTES del catálogo genérico para no pintarlo dos
    // veces. La fila del backend nunca se oculta — la muestra esa tarjeta.
    const delivery = useMemo(
        () => partitionCheckinLinkDelivery(automations, providers),
        [automations, providers],
    )
    const slots = useMemo(
        () => buildAutomationSlots(delivery.rest.automations, delivery.rest.providers),
        [delivery],
    )
    const deliveryActive = delivery.automation?.isActive === true
    const deliveryConfigured = effectiveLinkDeliveryConfigured(linkDeliveryConfigured, deliveryActive)
    useEffect(() => {
        if (!loading && !loadError) onLinkDeliveryActiveChange?.(deliveryActive)
    }, [deliveryActive, loading, loadError, onLinkDeliveryActiveChange])
    const deliveryCosts = useMemo(() => ({
        whatsapp: providerBilling(deliveryProviders.whatsapp),
        ota_inbox: providerBilling(deliveryProviders.ota_inbox),
    }), [deliveryProviders])
    const scrollToDelivery = useCallback(() => {
        document.getElementById(CHECKIN_LINK_DELIVERY_ANCHOR)?.scrollIntoView({ behavior: "smooth", block: "start" })
    }, [])

    return (
        <div className="space-y-6">
            {/* Header */}
            <header className="space-y-2">
                    <div className="flex items-center gap-2 mb-1">
                        <IconBadge icon={Sparkles} tone="primary" size="sm" shape="square" />
                        <Heading level={2} size="title">
                            Reglas de Automatización
                        </Heading>
                    </div>
                    <p className="text-sm text-ink-2">
                        Configura disparadores automáticos para mejorar la experiencia del huésped y agilizar tu operación.
                    </p>
                </header>

            {/* Guard: property not saved yet */}
            {!propertyUuid && (
                <FeedbackBanner tone="info">
                    Guarda la propiedad primero para poder gestionar las automatizaciones.
                </FeedbackBanner>
            )}

            {/* Automation cards grid */}
            {loadError && (
                <FeedbackBanner tone="danger" mode="blocking">{loadError}</FeedbackBanner>
            )}

            {!loading && !loadError && identityCatalogFailed && (
                // Datos parciales que aparecen tras cargar: advertencia dinámica (status).
                // Era `alert`; una advertencia no interrumpe (escala de la Fase 2.2).
                <FeedbackBanner
                    tone="warning"
                    mode="dynamic"
                    action={<Button type="button" variant="outline" size="sm" onClick={() => setReloadCount((n) => n + 1)}>Reintentar</Button>}
                >
                    No pudimos cargar todos los proveedores de identidad. Reintenta antes de cambiar el nivel de verificación.
                </FeedbackBanner>
            )}

            {loading ? (
                <LoadingState rows={4} label="Cargando automatizaciones…" className="rounded-xl border border-rule bg-card" />
            ) : (
                <div className="grid grid-cols-1 gap-4">
                    {/* Primera a propósito: es el primer paso del flujo del huésped
                        (recibe el link → se identifica → firma → reportes). */}
                    {propertyUuid && !loadError && (
                        <CheckinLinkDeliveryCard
                            id={CHECKIN_LINK_DELIVERY_ANCHOR}
                            deliveryRequired={deliveryConfigured === false}
                            propertyUuid={propertyUuid}
                            automation={delivery.automation}
                            providers={deliveryProviders}
                            pmsConnected={pmsConnected}
                            existingAutomations={automations}
                            listings={listings}
                            onChanged={(updated) => handleChanged(updated, delivery.automation?.uuid ?? null)}
                        />
                    )}
                    {propertyUuid && !loadError && (
                        /* `key`: al activar el envío del link se vuelve a pedir el resumen
                           (su `linkDeliveryConfigured` decide si se ofrece el botón). */
                        <PendingCheckinLinksCard
                            key={`${propertyUuid}:${deliveryActive}`}
                            propertyUuid={propertyUuid}
                            costs={deliveryCosts}
                            configureDelivery={{ onClick: scrollToDelivery }}
                        />
                    )}
                    {slots.map(({ key, definition: def, automation }) => {
                        const catalogDefinition = bindCatalogProviders(
                            def,
                            automation,
                            providers,
                            countryProviderSlugs,
                            identityCatalog,
                        )
                        return (
                            <AutomationCard
                                key={key}
                                definition={catalogDefinition}
                                automation={automation}
                                propertyUuid={propertyUuid}
                                providers={providers}
                                listings={listings}
                                onChanged={updated => handleChanged(updated, automation?.uuid ?? null)}
                                onNavigateToDocuments={onNavigateToDocuments}
                                sources={sources}
                                credentialSibling={findCredentialSibling(automation, automations)}
                                credentialsMirrorVersion={automation ? mirrorVersions[automation.uuid] ?? 0 : 0}
                                onCredentialsMirrored={() => {
                                    // Solo la OTRA tarjeta recarga: la que guardó ya tiene lo suyo al día.
                                    const sibling = findCredentialSibling(automation, automations)
                                    if (sibling) setMirrorVersions((prev) => ({ ...prev, [sibling.uuid]: (prev[sibling.uuid] ?? 0) + 1 }))
                                }}
                            />
                        )
                    })}
                    {/* La tarjeta del link se muestra siempre (email es el default sin
                        fila), así que este vacío habla de las DEMÁS automatizaciones. */}
                    {!loadError && propertyUuid && slots.length === 0 && (
                        countryProviderSlugs.length === 0 ? (
                            // No es un vacío: faltó el dato para decidir qué aplica.
                            <FeedbackBanner tone="warning">
                                No se pudo determinar qué otras automatizaciones aplican al país de esta propiedad.
                            </FeedbackBanner>
                        ) : (
                            <EmptyState
                                title="No hay otras automatizaciones disponibles para el país de esta propiedad."
                                className="rounded-xl border border-dashed border-rule py-8"
                            />
                        )
                    )}
                </div>
            )}

            {/* Custom automation CTA */}
            <Card dashed>
                <CardContent className="p-8 text-center flex flex-col items-center justify-center space-y-3">
                    <IconBadge icon={Sparkles} tone="primary" size="md" />
                    <div>
                        <Heading level={4} size="section">¿Necesitas una regla personalizada?</Heading>
                        <p className="text-sm text-ink-3">
                            Contacta con nuestro equipo para crear flujos de trabajo a la medida de tu negocio.
                        </p>
                    </div>
                    <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className="mt-2 flex items-center"
                    >
                        <a href={`mailto:soporte@hitguest.com?subject=${encodeURIComponent("Solicitud de automatización personalizada")}&body=${encodeURIComponent("Hola equipo HiTGuest,\n\nMe gustaría solicitar una automatización personalizada para mi propiedad.\n\nDescripción de lo que necesito:\n")}`}>
                            Solicitar Automatización personalizada
                        </a>
                    </Button>
                </CardContent>
            </Card>
        </div>
    )
}
