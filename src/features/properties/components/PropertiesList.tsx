"use client"

import { useState, useMemo, useCallback, useEffect } from "react"
import { Property } from "@/types"
import { PropertyCard } from "./PropertyCard"
import { Button } from "@/components/ui/button"
import { Plus, Filter, Home, List, X } from "lucide-react"
import { Icon } from "@/components/ui/icon"
import { SearchField } from "@/components/ui/search-field"
import { EmptyState } from "@/components/ui/empty-state"
import Link from "next/link"
import { LoadingState, RefreshIndicator } from "@/components/ui/loading-state"
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"
import {
    Tabs,
    TabsContent,
    TabsList,
    TabsTrigger,
} from "@/components/ui/tabs"
import { DataTable } from "@/components/shared/data-table"
import { propertyEditHref } from "../lib/property-tabs"
import { useCachedLoad } from "@/hooks/useCachedLoad"
import { portfolioCache, propertiesCache } from "../lib/properties-cache"
import { FeedbackBanner } from "@/components/ui/feedback-banner"
import { Skeleton } from "@/components/ui/skeleton"
import { PageHeader } from "@/components/ui/page"
import { Surface } from "@/components/ui/card"
import { listingColumns, ListingMobileRow, toListingTableRow, type ListingTableRow } from "./listing-columns"
import { PendingCheckinLinksDialog } from "./PendingCheckinLinks"
import { KunasImportNotice } from "@/components/shared/kunas-import-notice"
import { useKunasImportWatch } from "@/features/integrations/hooks/useKunasImportWatch"
import { integrationsService } from "@/features/integrations/services/integrations-service"

/** La lista no carga el catálogo de proveedores: la tarifa se dice «puede generar costo». */
const UNKNOWN_DELIVERY_COSTS = { whatsapp: null, ota_inbox: null }

/** Cuántas propiedades tiene la cuenta ahora; relee la lista (las tarjetas se actualizan). */
const countProperties = () => propertiesCache.refresh().then((list) => list.length)

export const LISTINGS_PAGE_SIZE = 10
const LISTINGS_LABEL = { singular: "alojamiento", plural: "alojamientos" }

/** Las mismas columnas que la pestaña Alojamientos de cada propiedad (`listing-columns`). */
const LISTING_COLUMNS = listingColumns({ withProperty: true })

const rowId = (row: ListingTableRow) => row.id
const rowHref = (row: ListingTableRow) => row.href ?? ""
const renderMobileRow = (row: ListingTableRow) => <ListingMobileRow row={row} />

// ── Component ──────────────────────────────────────────────────────────

export function PropertiesList() {
    const [searchQuery, setSearchQuery] = useState("")
    const [statusFilter, setStatusFilter] = useState<string>("ALL")
    const [propertyFilter, setPropertyFilter] = useState<string>("ALL")
    const [activeTab, setActiveTab] = useState("properties")

    // Dos cargas, las dos detrás de caché (volver muestra lo último mientras se
    // refresca): las propiedades solas pintan las tarjetas enseguida; el
    // portafolio agregado (más lento) trae alojamientos, conteos e insignias.
    const light = useCachedLoad(propertiesCache)
    const portfolio = useCachedLoad(portfolioCache)
    const refreshLight = light.refresh
    const refreshPortfolio = portfolio.refresh
    const properties = useMemo(
        () => light.data ?? portfolio.data?.properties ?? [],
        [light.data, portfolio.data],
    )
    const units = useMemo(() => portfolio.data?.listings ?? [], [portfolio.data])
    // `null` = todavía no llegó el agregado: las tarjetas muestran "—", nunca un
    // cero inventado.
    const overviewByProperty = portfolio.data?.overview ?? null
    const hasProperties = light.data !== null || portfolio.data !== null
    const isLoading = !hasProperties && (light.status === "loading" || portfolio.status === "loading")
    // Sin nada cargado y las dos cargas caídas: se dice, no «no hay propiedades».
    const propertiesFailed = !hasProperties && light.status === "error" && portfolio.status === "error"
    const isLoadingListings = portfolio.status === "loading"
    const listingsFailed = portfolio.status === "error"
    const retryAll = useCallback(() => {
        refreshLight()
        refreshPortfolio()
    }, [refreshLight, refreshPortfolio])

    // Recién conectado KunasPMS (en esta sesión): las propiedades van llegando.
    // Contar relee la lista (las tarjetas aparecen solas); con cada cambio se
    // relee también el portafolio (alojamientos y conteos).
    const importWatch = useKunasImportWatch(countProperties, refreshPortfolio)
    const importing = importWatch.phase === "importing"

    // Vacío sin una importación de esta sesión (recargó, otro dispositivo): si
    // la cuenta tiene KunasPMS conectado, el vacío lo dice. Un fallo al leer la
    // integración deja el vacío de siempre.
    const isEmpty = !isLoading && !propertiesFailed && properties.length === 0
    const [kunasConnected, setKunasConnected] = useState(false)
    useEffect(() => {
        if (!isEmpty || importWatch.phase) return
        let cancelled = false
        integrationsService.getKunas().then(
            (integration) => { if (!cancelled) setKunasConnected(integration !== null) },
            () => {},
        )
        return () => { cancelled = true }
    }, [isEmpty, importWatch.phase])

    // Activar o desactivar una propiedad también cambia sus alojamientos en el
    // backend (contrato 2026-10-27: apaga los activos y, al reactivarla, vuelven
    // esos mismos). La tarjeta cambia en el acto y el portafolio se relee
    // detrás, conservando lo que se ve.
    // Recién activada: se ofrece enviar los links pendientes (contrato 2026-11-28 §3).
    // Vive aquí y no en la tarjeta: la tarjeta se vuelve a montar al cambiar de
    // estado (su `key` lleva el estado) y perdería el diálogo antes de abrirlo.
    const [offerPendingFor, setOfferPendingFor] = useState<{ uuid: string; name: string } | null>(null)
    const handlePropertyStatusChange = useCallback((uuid: string, status: "ACTIVE" | "INACTIVE") => {
        if (status === "ACTIVE") {
            const activated = properties.find((property) => property.uuid === uuid)
            setOfferPendingFor({ uuid, name: activated?.name ?? "" })
        }
        const apply = (list: Property[]) => list.map((property) => property.uuid === uuid ? { ...property, status } : property)
        propertiesCache.patch(apply)
        portfolioCache.patch((current) => ({ ...current, properties: apply(current.properties) }))
        refreshPortfolio()
    }, [properties, refreshPortfolio])

    const clearFilters = useCallback(() => {
        setSearchQuery("")
        setStatusFilter("ALL")
        setPropertyFilter("ALL")
    }, [])

    const filteredProperties = useMemo(() => {
        return properties.filter((property: Property) => {
            const matchesSearch =
                property.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                (property.address?.line1 || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
                (property.address?.city || "").toLowerCase().includes(searchQuery.toLowerCase())

            const matchesStatus = statusFilter === "ALL" || property.status === statusFilter
            return matchesSearch && matchesStatus
        })
    }, [properties, searchQuery, statusFilter])

    const propertyById = useMemo(() => new Map(properties.map((p: Property) => [String(p.id), p])), [properties])
    // Cada fila con su propiedad resuelta; `propertyId` solo para el filtro.
    const listingRows = useMemo(() => units.map((unit) => {
        const property = propertyById.get(String(unit.propertyId))
        const propertyUuid = property?.uuid ?? property?.id
        return {
            propertyId: String(unit.propertyId),
            row: toListingTableRow(unit, {
                propertyName: property?.name ?? "",
                propertyHref: propertyUuid ? propertyEditHref(propertyUuid) : null,
                // `?unit=` abre ese alojamiento en la pestaña (PropertiesUnits lo lee).
                href: propertyUuid ? `${propertyEditHref(propertyUuid, "units")}${unit.uuid ? `&unit=${encodeURIComponent(unit.uuid)}` : ""}` : null,
            }),
        }
    }), [units, propertyById])

    const filteredRows = useMemo(() => {
        const needle = searchQuery.trim().toLowerCase()
        return listingRows.filter(({ row, propertyId }) => {
            const matchesSearch = needle === ""
                || row.name.toLowerCase().includes(needle)
                || row.number.toLowerCase().includes(needle)
                || (row.propertyName ?? "").toLowerCase().includes(needle)
            const matchesStatus = statusFilter === "ALL" || row.status === statusFilter
            const matchesProperty = propertyFilter === "ALL" || propertyId === propertyFilter
            return matchesSearch && matchesStatus && matchesProperty
        }).map(({ row }) => row)
    }, [listingRows, searchQuery, statusFilter, propertyFilter])

    const hasActiveFilters = searchQuery.trim() !== "" || statusFilter !== "ALL" || (activeTab === "units" && propertyFilter !== "ALL")

    return (
        <div className="space-y-6">
            <PageHeader
                title="Propiedades y Alojamientos"
                // Lo cargado sigue a la vista mientras se relee (p. ej. tras activar una propiedad).
                titleAddon={
                    <RefreshIndicator
                        active={hasProperties && (light.status === "refreshing" || portfolio.status === "refreshing")}
                        label="Actualizando propiedades…"
                    />
                }
                description={properties.length > 0
                    ? `${properties.length} ${properties.length === 1 ? "propiedad" : "propiedades"}${overviewByProperty
                        ? ` · ${Object.values(overviewByProperty).reduce((sum, o) => sum + o.activeListings, 0)} alojamientos activos`
                        : ""}`
                    : "Gestiona tus propiedades, unidades y configuraciones de automatización."}
                actions={
                    <Button asChild size="lg">
                        <Link href="/dashboard/properties/new">
                            <Icon icon={Plus} className="mr-2" /> Añadir Propiedad
                        </Link>
                    </Button>
                }
            />

            {(importWatch.phase === "importing" || importWatch.phase === "arrived") && (
                <KunasImportNotice
                    phase={importWatch.phase}
                    imported={importWatch.imported}
                    context="properties"
                    onDismiss={importWatch.dismiss}
                />
            )}

            <Tabs defaultValue="properties" value={activeTab} onValueChange={setActiveTab} className="space-y-6">
                <Surface className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-2">
                    {/* Pestañas estándar (las de Operaciones): la pantalla solo pone el layout. */}
                    <TabsList className="grid grid-cols-2 w-full md:w-100">
                        <TabsTrigger value="properties">
                            <Icon icon={Home} /> Propiedades
                        </TabsTrigger>
                        <TabsTrigger value="units">
                            <Icon icon={List} /> Alojamientos
                        </TabsTrigger>
                    </TabsList>

                    {/* Solo los filtros de la pestaña activa; «Limpiar» solo cuando hay alguno. */}
                    <div className="flex flex-1 flex-wrap items-center gap-3 px-2">
                        <SearchField
                            placeholder={activeTab === "units" ? "Buscar por nombre, número o propiedad…" : "Buscar por nombre o ciudad…"}
                            label={activeTab === "units" ? "Buscar alojamientos" : "Buscar propiedades"}
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="flex-1 max-w-sm"
                        />
                        <Select value={statusFilter} onValueChange={setStatusFilter}>
                            {/* min-w, no w fijo: con ícono, flecha y «Cualquier estado» no cabía en 180 px y la flecha pisaba el texto. */}
                            <SelectTrigger className="min-w-45 shrink-0 h-10" aria-label="Filtrar por estado">
                                <div className="flex items-center gap-2 pointer-events-none min-w-0">
                                    <Icon icon={Filter} className="text-ink-3" />
                                    <SelectValue placeholder="Estado" />
                                </div>
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="ALL">Cualquier estado</SelectItem>
                                <SelectItem value="ACTIVE">Activos</SelectItem>
                                <SelectItem value="INACTIVE">Inactivos</SelectItem>
                            </SelectContent>
                        </Select>
                        {activeTab === "units" && (
                            <Select value={propertyFilter} onValueChange={setPropertyFilter}>
                                <SelectTrigger className="min-w-45 shrink-0 h-10" aria-label="Filtrar por propiedad">
                                    <div className="flex items-center gap-2 pointer-events-none min-w-0">
                                        <Icon icon={Home} className="text-ink-3" />
                                        <SelectValue placeholder="Propiedad" />
                                    </div>
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="ALL">Todas las propiedades</SelectItem>
                                    {properties.map((p: Property) => (
                                        <SelectItem key={p.id} value={String(p.id)}>{p.name}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        )}
                        {hasActiveFilters && (
                            <Button type="button" variant="ghost" size="sm" onClick={clearFilters} aria-label="Limpiar filtros aplicados">
                                <Icon icon={X} /> Limpiar
                            </Button>
                        )}
                    </div>
                </Surface>

                <TabsContent value="properties" className="space-y-6 outline-none">
                    {isLoading ? (
                        // Esqueleto con la forma de la grilla de tarjetas: nada salta al llegar.
                        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                            <span className="sr-only" role="status">Cargando propiedades…</span>
                            {Array.from({ length: 4 }, (_, i) => (
                                <Skeleton key={i} aria-hidden className="h-72 rounded-xl" />
                            ))}
                        </div>
                    ) : propertiesFailed ? (
                        // Un error de carga no es un vacío (escala de la 2.2).
                        <FeedbackBanner
                            tone="danger"
                            mode="blocking"
                            title="No pudimos cargar tus propiedades"
                            action={<Button variant="outline" size="sm" onClick={retryAll}>Reintentar</Button>}
                        >
                            Revisa tu conexión e intenta de nuevo.
                        </FeedbackBanner>
                    ) : filteredProperties.length === 0 ? (
                        <Surface dashed>
                            {properties.length === 0 && importing ? (
                                // Se están importando: una espera, no un vacío.
                                <LoadingState variant="spinner" showLabel label="Cargando tus propiedades desde KunasPMS…" />
                            ) : properties.length === 0 ? (
                                <EmptyState
                                    icon={Home}
                                    title="Todavía no tienes propiedades"
                                    description={kunasConnected
                                        ? "Tienes KunasPMS conectado. Si acabas de conectarlo, tus propiedades pueden tardar unos minutos en llegar."
                                        : "Añade tu primera propiedad para empezar a recibir check-ins."}
                                    action={kunasConnected ? (
                                        <div className="flex flex-wrap justify-center gap-2">
                                            <Button type="button" variant="outline" size="sm" onClick={retryAll}>Buscar de nuevo</Button>
                                            <Button asChild size="sm">
                                                <Link href="/dashboard/properties/new"><Icon icon={Plus} /> Añadir propiedad</Link>
                                            </Button>
                                        </div>
                                    ) : (
                                        <Button asChild size="sm">
                                            <Link href="/dashboard/properties/new"><Icon icon={Plus} /> Añadir propiedad</Link>
                                        </Button>
                                    )}
                                />
                            ) : (
                                <EmptyState
                                    kind="no-results"
                                    icon={Home}
                                    title={searchQuery.trim() ? `Sin resultados para «${searchQuery.trim()}»` : "Ninguna propiedad coincide con los filtros"}
                                    description="Prueba con otra búsqueda o quita el filtro de estado."
                                    action={<Button variant="outline" size="sm" onClick={clearFilters}>Limpiar filtros</Button>}
                                />
                            )}
                        </Surface>
                    ) : (
                        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                            {filteredProperties.map((property: Property) => (
                                <PropertyCard
                                    // El interruptor de la tarjeta se siembra al montar: si el
                                    // estado llega distinto en un refresco, se vuelve a montar.
                                    key={`${property.id}-${property.status}`}
                                    property={property}
                                    activeListings={overviewByProperty?.[property.uuid ?? ""]?.activeListings ?? null}
                                    badges={overviewByProperty?.[property.uuid ?? ""]?.badges ?? null}
                                    onStatusChange={handlePropertyStatusChange}
                                />
                            ))}
                        </div>
                    )}
                </TabsContent>

                <TabsContent value="units" className="space-y-6 outline-none">
                    {isLoadingListings ? (
                        // Esqueleto con la geometría final: una página de filas.
                        <LoadingState rows={LISTINGS_PAGE_SIZE} label="Cargando alojamientos" />
                    ) : listingsFailed ? (
                        <FeedbackBanner
                            tone="danger"
                            mode="blocking"
                            title="No pudimos cargar los alojamientos"
                            action={<Button variant="outline" size="sm" onClick={refreshPortfolio}>Reintentar</Button>}
                        >
                            Revisa tu conexión e intenta de nuevo.
                        </FeedbackBanner>
                    ) : (
                        <div className="space-y-3">
                            {/* El conteo se anuncia sin interrumpir: «8 de 28 alojamientos» al filtrar. */}
                            <p role="status" className="text-sm text-ink-3">
                                {hasActiveFilters
                                    ? `${filteredRows.length} de ${units.length} ${units.length === 1 ? "alojamiento" : "alojamientos"}`
                                    : `${units.length} ${units.length === 1 ? "alojamiento" : "alojamientos"}`}
                            </p>
                            <DataTable
                                columns={LISTING_COLUMNS}
                                density="comfortable"
                                data={filteredRows}
                                resetPageOn={`${searchQuery.trim()}|${statusFilter}|${propertyFilter}`}
                                getRowId={rowId}
                                getRowHref={rowHref}
                                renderMobileRow={renderMobileRow}
                                pageSize={LISTINGS_PAGE_SIZE}
                                itemLabel={LISTINGS_LABEL}
                                defaultSorting={[{ id: "name", desc: false }]}
                                empty={units.length === 0 ? (
                                    <EmptyState
                                        title="Todavía no hay alojamientos"
                                        description="Los alojamientos se crean dentro de cada propiedad."
                                    />
                                ) : (
                                    <EmptyState
                                        kind="no-results"
                                        title={searchQuery.trim() ? `Sin resultados para «${searchQuery.trim()}»` : "Ningún alojamiento coincide con los filtros"}
                                        description="Prueba con otra búsqueda o quita algún filtro."
                                        action={<Button variant="outline" size="sm" onClick={clearFilters}>Limpiar filtros</Button>}
                                    />
                                )}
                            />
                        </div>
                    )}
                </TabsContent>
            </Tabs>

            <PendingCheckinLinksDialog
                property={offerPendingFor}
                costs={UNKNOWN_DELIVERY_COSTS}
                onClose={() => setOfferPendingFor(null)}
                configureDelivery={offerPendingFor ? { href: propertyEditHref(offerPendingFor.uuid, "automations") } : undefined}
            />
        </div>
    )
}
