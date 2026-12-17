"use client"

import { useId, type ReactNode } from "react"
import { Building2 } from "lucide-react"
import { Surface } from "@/components/ui/card"
import { Heading } from "@/components/ui/heading"
import { IconBadge } from "@/components/ui/icon-badge"

interface Props {
    /** El estado de la conexión (`StatusPill`), junto al nombre. */
    status?: ReactNode
    /** La línea bajo el nombre: qué hace, o el correo y las propiedades. */
    summary?: ReactNode
    /** Las acciones de la conexión, a la derecha del encabezado. */
    actions?: ReactNode
    /** Lo que va debajo: el formulario, la importación o un aviso. */
    children?: ReactNode
}

/**
 * La tarjeta de KunasPMS en Integraciones. Es la misma en todos los estados
 * (cargando, sin conectar, conectada): cambian el estado, la línea de resumen,
 * las acciones y el cuerpo. Antes había una tarjeta decorativa de Kunas en la
 * cuadrícula de proveedores y, debajo, otra con la conexión real.
 */
export function KunasCard({ status, summary, actions, children }: Props) {
    const titleId = useId()
    return (
        <Surface as="article" aria-labelledby={titleId} className="overflow-hidden" data-kunas-card="">
            <div className="flex flex-wrap items-center gap-4 p-5">
                <IconBadge icon={Building2} tone="neutral" size="md" shape="square" />
                <div className="min-w-0 flex-1 basis-48">
                    <div className="flex flex-wrap items-center gap-2">
                        <Heading level={4} size="section" id={titleId}>Kunas PMS</Heading>
                        {status}
                    </div>
                    {summary && <div className="mt-1 text-sm text-ink-2">{summary}</div>}
                </div>
                {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
            </div>
            {children && <div className="space-y-4 border-t border-rule p-5">{children}</div>}
        </Surface>
    )
}
