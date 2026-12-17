import Link from "next/link"
import { Button } from "@/components/ui/button"
import { FeedbackBanner } from "@/components/ui/feedback-banner"
import { RefreshIndicator } from "@/components/ui/loading-state"
import type { KunasImportPhase } from "@/features/integrations/lib/kunas-import"

interface Props {
    phase: KunasImportPhase
    /** Propiedades que llegaron desde que se conectó KunasPMS. */
    imported: number
    /**
     * Dónde se muestra. En Configuración ofrece ir a Propiedades; en Propiedades
     * la lista se actualiza sola y el aviso se puede cerrar.
     */
    context: "settings" | "properties"
    /** «Revisar de nuevo» cuando no llegó ninguna (solo en Configuración). */
    onRetry?: () => void
    /** Cierra el aviso de llegada (solo en Propiedades). */
    onDismiss?: () => void
    className?: string
}

const plural = (n: number) => (n === 1 ? "1 propiedad" : `${n} propiedades`)

/**
 * La importación de KunasPMS después de conectar (`features/integrations/lib/
 * kunas-import.ts`). Lo usan la tarjeta de KunasPMS en Configuración y la
 * pantalla de Propiedades. Nunca dice «terminó»: ningún endpoint lo informa,
 * así que dice cuántas llegaron.
 */
export function KunasImportNotice({ phase, imported, context, onRetry, onDismiss, className }: Props) {
    const toProperties = context === "settings"
        ? <Button asChild variant="outline" size="sm"><Link href="/dashboard/properties">Ver propiedades</Link></Button>
        : undefined

    if (phase === "importing") {
        return (
            <FeedbackBanner
                tone="info"
                mode="dynamic"
                className={className}
                data-kunas-import="importing"
                title="Cargando tus propiedades desde KunasPMS"
                action={toProperties}
            >
                <p>
                    {context === "settings"
                        ? "Puede tomar algunos minutos. Puedes seguir usando HitGuest: las propiedades aparecen solas en Propiedades."
                        : "Puede tomar algunos minutos. La lista se actualiza sola a medida que llegan."}
                </p>
                <RefreshIndicator
                    active
                    className="mt-1"
                    label={imported > 0 ? `Ya llegaron ${plural(imported)}…` : "Esperando las primeras propiedades…"}
                />
            </FeedbackBanner>
        )
    }

    if (phase === "arrived") {
        return (
            <FeedbackBanner
                tone="success"
                mode="dynamic"
                className={className}
                data-kunas-import="arrived"
                title={`Llegaron ${plural(imported)} de KunasPMS`}
                action={toProperties ?? (onDismiss
                    ? <Button type="button" variant="outline" size="sm" onClick={onDismiss}>Entendido</Button>
                    : undefined)}
            >
                Llegan inactivas: configura sus automatizaciones y actívalas para empezar a enviar el check-in.
            </FeedbackBanner>
        )
    }

    return (
        <FeedbackBanner
            tone="warning"
            mode="dynamic"
            className={className}
            data-kunas-import="timeout"
            title="Todavía no llegan propiedades de KunasPMS"
            action={onRetry ? <Button type="button" variant="outline" size="sm" onClick={onRetry}>Revisar de nuevo</Button> : undefined}
        >
            Si tienes propiedades en KunasPMS, pueden tardar más. Revisa de nuevo en unos minutos.
        </FeedbackBanner>
    )
}
