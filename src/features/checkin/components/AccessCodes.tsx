"use client"

import { Building2, DoorOpen, KeyRound } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { IconBadge } from "@/components/ui/icon-badge"
import { Figure } from "@/components/ui/figure"
import { Heading } from "@/components/ui/heading"
import { Surface } from "@/components/ui/card"
import { formatAccessValidity, type AccessCode, type AccessCodeType } from "@/features/checkin/lib/access-codes"

interface AccessCodesProps {
    codes: AccessCode[]
}

const TYPE_ICON: Record<AccessCodeType, LucideIcon> = {
    building_entrance: Building2,
    unit_entrance: DoorOpen,
    amenity: KeyRound,
}

/**
 * «Tus códigos de acceso» (nota backend 2026-12-07 §5): cada puerta con su
 * código bien visible y su vigencia, en el orden en que llegan.
 *
 * No dice «Activo»: el portal muestra los códigos desde que se completa el
 * check-in, días antes de la llegada, y el código no abre hasta su fecha. La
 * vigencia es la que manda el backend, leída como texto (hora del alojamiento).
 * El ícono distingue la puerta con un tono neutro: los colores de estado no son
 * decoración.
 */
export function AccessCodes({ codes }: AccessCodesProps) {
    if (codes.length === 0) return null

    return (
        <section aria-labelledby="access-codes-title" className="w-full max-w-sm space-y-3">
            <Heading level={3} id="access-codes-title" className="px-1 text-left">
                Tus códigos de acceso
            </Heading>
            <ul className="grid gap-3">
                {codes.map((code, index) => {
                    const validity = formatAccessValidity(code.validFrom, code.validUntil)
                    return (
                        <li key={`${code.name}-${index}`}>
                            <Surface className="flex items-center gap-4 p-4 text-left">
                                <IconBadge icon={code.type ? TYPE_ICON[code.type] : KeyRound} shape="square" />
                                <div className="min-w-0 flex-1">
                                    <p className="text-xs font-medium text-ink-3">{code.name}</p>
                                    <Figure as="p" kind="code" className="mt-0.5 break-all">{code.code}</Figure>
                                    {validity && <p className="mt-1 text-xs text-ink-3">{validity}</p>}
                                </div>
                            </Surface>
                        </li>
                    )
                })}
            </ul>
            <p className="mt-2 px-4 text-center text-xs text-ink-3">
                Cada código funciona solo dentro de su vigencia. No lo compartas.
            </p>
        </section>
    )
}
