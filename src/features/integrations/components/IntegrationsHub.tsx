"use client"

import type { ReactNode } from "react"
import { AirbnbMark, BookingMark, CloudbedsMark, GuestyMark } from "@/components/brand/ProviderMarks"
import { KunasIntegrationPanel } from "./KunasIntegrationPanel"
import { AirbnbIcalPanel } from "./AirbnbIcalPanel"
import { Badge } from "@/components/ui/badge"
import { Heading } from "@/components/ui/heading"
import { Surface } from "@/components/ui/card"
import { IconBadge } from "@/components/ui/icon-badge"

function SectionHeader({ id, title, description }: { id: string; title: string; description: ReactNode }) {
    return (
        <div>
            <Heading level={3} id={id}>{title}</Heading>
            <p className="mt-1 text-sm text-ink-2">{description}</p>
        </div>
    )
}

/**
 * Integraciones, en dos grupos: el PMS y los canales de venta. Kunas es el único
 * PMS con conexión real desde el front; Guesty, CloudBeds y los demás (vía
 * Calry.app) no tienen acción todavía, así que van en una sola línea, sin
 * inventar credenciales ni llamadas que no existen.
 */
export function IntegrationsHub() {
    return (
        <div className="divide-y divide-rule">
            <section aria-labelledby="pms-integrations" className="space-y-4 pb-8">
                <SectionHeader
                    id="pms-integrations"
                    title="PMS"
                    description="Tu sistema de gestión hotelero. Trae propiedades y reservas, y las mantiene al día."
                />

                <KunasIntegrationPanel />

                <Surface tone="sunk" className="flex flex-wrap items-center gap-3 p-4" data-other-pms="">
                    <div className="flex gap-2">
                        <IconBadge tone="neutral" size="sm" shape="square"><GuestyMark /></IconBadge>
                        <IconBadge tone="neutral" size="sm" shape="square"><CloudbedsMark /></IconBadge>
                    </div>
                    <p className="min-w-0 flex-1 basis-48 text-sm text-ink-2">
                        ¿Usas otro PMS? Guesty, CloudBeds y otros se conectan a través de Calry.app.
                    </p>
                </Surface>
            </section>

            <section aria-labelledby="ota-integrations" className="space-y-4 pt-8">
                <SectionHeader
                    id="ota-integrations"
                    title="Canales de venta"
                    description="Importa reservas directamente desde las plataformas donde publicas."
                />

                {/* Una sola tarjeta de Airbnb, con los calendarios adentro. Antes había
                    una `ProviderCard` decorativa (sin acción) y debajo el panel real con el
                    mismo nombre: el PM veía «dos Airbnb» y no sabía cuál usar (2026-09-22). */}
                <Surface as="article" aria-labelledby="airbnb-integration" className="overflow-hidden">
                    <div className="flex flex-wrap items-center gap-4 p-5">
                        <IconBadge tone="neutral" size="md" shape="square"><AirbnbMark /></IconBadge>
                        <div className="min-w-0 flex-1 basis-48">
                            <div className="flex flex-wrap items-center gap-2">
                                <Heading level={4} size="section" id="airbnb-integration">Airbnb</Heading>
                                <Badge>iCal</Badge>
                            </div>
                            <p className="mt-1 text-sm text-ink-2">
                                Importa tus reservas conectando el calendario iCal de cada anuncio.
                            </p>
                        </div>
                    </div>
                    <div className="border-t border-rule p-5">
                        <AirbnbIcalPanel />
                    </div>
                </Surface>

                <Surface as="article" dashed aria-labelledby="booking-integration" className="flex flex-wrap items-center gap-4 p-5">
                    <IconBadge tone="neutral" size="md" shape="square"><BookingMark /></IconBadge>
                    <div className="min-w-0 flex-1 basis-48">
                        <Heading level={4} size="section" id="booking-integration">Booking.com</Heading>
                        <p className="mt-1 text-sm text-ink-3">
                            Importa tus alojamientos y reservas directamente desde Booking.com.
                        </p>
                    </div>
                    <Badge>Próximamente</Badge>
                </Surface>
            </section>
        </div>
    )
}
