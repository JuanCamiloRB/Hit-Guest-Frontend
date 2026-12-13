/**
 * Códigos de acceso del huésped (nota de backend 2026-12-07, plan
 * `20261207_alojamiento-por-habitacion-kunaspms`, §5).
 *
 * `GET /checkin/{reservationUuid}` y `GET /checkin/{sourceSlug}/{listingUuid}/{externalId}`
 * traen `accessCodes`: siempre viene, vacío hasta que el check-in de la reserva
 * está completo y otra vez después del día de salida. Solo trae los códigos que
 * quedaron programados en la cerradura y nunca el id de la cerradura. El portal
 * es el ÚNICO lugar donde el huésped los ve (no salen por correo ni WhatsApp).
 *
 * Antes el front leía `smartlockCodes`, un nombre que el backend nunca mandó:
 * el día que hubiera una cerradura, el huésped no habría visto sus códigos.
 */

export type AccessCodeType = "building_entrance" | "unit_entrance" | "amenity"

export interface AccessCode {
    /** Nombre de la puerta («Entrada edificio», «Suite Junior · 304»). */
    name: string
    /** `null` = un tipo que el front no conoce: se pinta con el ícono genérico. */
    type: AccessCodeType | null
    code: string
    /** `YYYY-MM-DD HH:MM:SS`, sin zona horaria (hora local del alojamiento). */
    validFrom: string | null
    validUntil: string | null
}

const KNOWN_TYPES: ReadonlySet<string> = new Set<AccessCodeType>(["building_entrance", "unit_entrance", "amenity"])

function readText(value: unknown): string | null {
    if (typeof value === "number" && Number.isFinite(value)) return String(value)
    return typeof value === "string" && value.trim() !== "" ? value.trim() : null
}

/**
 * Lee `accessCodes` del cuerpo del portal, en el orden en que llegan. Una
 * entrada sin código se descarta (no hay nada que mostrarle al huésped); un
 * cuerpo sin la lista da `[]`, nunca un error: el portal sigue funcionando.
 */
export function readAccessCodes(portal: unknown): AccessCode[] {
    // Un 200 malformado (cuerpo `null`, texto) lo clasifica `assertRenderablePortal`
    // después: este lector no puede adelantarse con un TypeError.
    if (!portal || typeof portal !== "object") return []
    const body = portal as Record<string, unknown>
    const raw = body.accessCodes ?? body.access_codes
    if (!Array.isArray(raw)) return []
    return raw.flatMap((item): AccessCode[] => {
        if (!item || typeof item !== "object") return []
        const entry = item as Record<string, unknown>
        const code = readText(entry.code)
        if (!code) return []
        const type = typeof entry.type === "string" && KNOWN_TYPES.has(entry.type) ? (entry.type as AccessCodeType) : null
        return [{
            name: readText(entry.name) ?? "Acceso",
            type,
            code,
            validFrom: readText(entry.validFrom ?? entry.valid_from),
            validUntil: readText(entry.validUntil ?? entry.valid_until),
        }]
    })
}

const STAMP = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/

interface Stamp { year: number; date: Date; time: string | null }

/**
 * La fecha se lee como texto, sin zona: es la hora local del alojamiento, y
 * pasarla por `new Date()` la movería a la zona del teléfono del huésped (un
 * huésped en otro país vería el día anterior).
 */
function parseStamp(value: string | null, boundary: string): Stamp | null {
    const match = value ? STAMP.exec(value) : null
    if (!match) return null
    const [, y, m, d, hh, mm, ss] = match
    const year = Number(y)
    const date = new Date(Date.UTC(year, Number(m) - 1, Number(d)))
    if (date.getUTCMonth() !== Number(m) - 1) return null
    const clock = hh ? `${hh}:${mm}:${ss ?? "00"}` : null
    // 00:00 del día de llegada y 23:59:59 del de salida son el contrato: no se
    // repiten. Otra hora sí se muestra, porque cambia cuándo funciona el código.
    return { year, date, time: clock && clock !== boundary ? `${hh}:${mm}` : null }
}

const DAY_MONTH = new Intl.DateTimeFormat("es", { day: "numeric", month: "short", timeZone: "UTC" })
const DAY_MONTH_YEAR = new Intl.DateTimeFormat("es", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })

function describe(stamp: Stamp, withYear: boolean): string {
    const day = (withYear ? DAY_MONTH_YEAR : DAY_MONTH).format(stamp.date)
    return stamp.time ? `${day}, ${stamp.time}` : day
}

/**
 * «Del 10 dic al 15 dic». El año solo aparece si la estadía cruza de año.
 * `null` = no vino ninguna fecha legible: la tarjeta no inventa una vigencia.
 */
export function formatAccessValidity(validFrom: string | null, validUntil: string | null): string | null {
    const from = parseStamp(validFrom, "00:00:00")
    const until = parseStamp(validUntil, "23:59:59")
    const withYear = !!from && !!until && from.year !== until.year
    if (from && until) {
        const sameDay = from.date.getTime() === until.date.getTime() && !from.time && !until.time
        if (sameDay) return `El ${describe(from, false)}`
        return `Del ${describe(from, withYear)} al ${describe(until, withYear)}`
    }
    if (from) return `Desde el ${describe(from, false)}`
    if (until) return `Hasta el ${describe(until, false)}`
    return null
}
