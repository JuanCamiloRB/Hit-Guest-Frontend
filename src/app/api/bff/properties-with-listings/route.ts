import { NextRequest, NextResponse } from "next/server"
import { serverFetch, serverFetchAllPages } from "@/lib/server-api"

/**
 * GET /api/bff/properties-with-listings
 *
 * Aggregated BFF endpoint.  Fetches all properties, then fetches listings
 * for each property **in parallel** on the server side.
 *
 * Result: the client makes a SINGLE request and gets everything it needs.
 *
 * Response shape:
 *   { properties: PropertyApiResponse[], listings: ListingApiResponse[] }
 */

/** Canales del envío del link que el contrato admite; cualquier otro valor se descarta. */
const DELIVERY_CHANNELS = new Set(["email", "whatsapp", "ota_inbox"])

function safeDeliveryChannels(raw: unknown): string[] {
    return Array.isArray(raw)
        ? raw.filter((c): c is string => typeof c === "string" && DELIVERY_CHANNELS.has(c))
        : []
}

export async function GET(req: NextRequest) {
    try {
        // Require the user's session token — this data is account-scoped and must
        // never fall back to the shared app token (cross-account data leak).
        const authHeader = req.headers.get("authorization")
        const token = authHeader?.replace("Bearer ", "") || undefined
        if (!token) {
            return NextResponse.json({ error: "No autenticado" }, { status: 401 })
        }

        // 1. Fetch all properties — every page (`GET /properties` paginates).
        const properties = await serverFetchAllPages<{ uuid: string } & Record<string, unknown>>("/properties", { token, requireUserToken: true })

        // 2. Fetch listings for each property IN PARALLEL (server-side, no CORS)
        const listingsResults = await Promise.allSettled(
            properties.map((p) =>
                // Nested endpoint scoped to the property. The flat `/listings?property_uuid=`
                // used an INVALID (snake_case) filter that the backend silently discards,
                // returning ALL of the account's listings for every property.
                // Todas las páginas: un edificio con una habitación por alojamiento
                // (KunasPMS, contrato 2026-12-07) puede pasar de una página.
                serverFetchAllPages<Record<string, unknown>>(`/properties/${p.uuid}/listings`, { token, requireUserToken: true })
                    .then((list) => {
                        // Tag each listing with its property UUID for easy mapping
                        return list.map((l: any) => ({
                            ...l,
                            _propertyUuid: p.uuid,
                        }))
                    })
                    .catch((err) => {
                        console.warn(
                            `[BFF] Failed to fetch listings for property ${p.uuid}:`,
                            err.message,
                        )
                        return [] // Don't let one failure break everything
                    }),
            ),
        )

        const listings = listingsResults.flatMap((r) =>
            r.status === "fulfilled" ? r.value : [],
        )

        // 3. Automations per property, also in parallel — feeds the property
        // cards' badges. Sanitized on purpose: the sideloaded `provider` object
        // serializes its credentials (open backend finding), and row `parameters`
        // hold third-party tokens for TRA/SIRE/TTLock. The cards only need the
        // slug + status, plus the signature row's routing keys.
        //
        // A failed fetch yields `null` (not `[]`): "we don't know" must not
        // render as "nothing is configured" downstream.
        interface RawAutomationRow {
            providerSlug?: string | null
            provider_slug?: string | null
            statusProviderId?: number | string
            status_provider_id?: number | string
            parameters?: Record<string, unknown> | null
            provider?: { parameters?: { slug?: string | null } } | null
        }
        const automationsResults = await Promise.allSettled(
            properties.map((p) =>
                serverFetch<RawAutomationRow[] | { data?: RawAutomationRow[] }>(`/properties/${p.uuid}/automations?includeProvider=true`, { token, requireUserToken: true })
                    .then((res) => {
                        const list = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : []
                        return list.map((a) => {
                            const slug = a.providerSlug ?? a.provider_slug
                                ?? a.provider?.parameters?.slug ?? null
                            const isSignature = typeof slug === "string"
                                && ["tufirma", "hitguest_signature"].includes(slug.toLowerCase().replace(/-/g, "_"))
                            // Envío del link de check-in: la fila usa el provider de
                            // WhatsApp para TODOS los canales, así que el slug no dice
                            // por dónde sale. Solo `channels`, y solo valores conocidos.
                            const isLinkDelivery = typeof slug === "string"
                                && slug.toLowerCase().replace(/-/g, "_") === "whatsapp_checkin_link"
                            const params = a.parameters ?? {}
                            return {
                                _propertyUuid: p.uuid,
                                providerSlug: slug,
                                statusProviderId: Number(a.statusProviderId ?? a.status_provider_id ?? 0),
                                parameters: isSignature
                                    ? { contract_mode: params.contract_mode, by_source: params.by_source }
                                    : isLinkDelivery
                                        ? { channels: safeDeliveryChannels(params.channels) }
                                        : undefined,
                            }
                        })
                    })
                    .catch((err) => {
                        console.warn(`[BFF] Failed to fetch automations for property ${p.uuid}:`, err.message)
                        return null
                    }),
            ),
        )
        const automationsByProperty: Record<string, unknown[] | null> = {}
        properties.forEach((p, i) => {
            const result = automationsResults[i]
            automationsByProperty[p.uuid] = result.status === "fulfilled" ? result.value : null
        })

        return NextResponse.json({ properties, listings, automationsByProperty })
    } catch (error: any) {
        console.error("[BFF /properties-with-listings] Error:", error.message)
        return NextResponse.json(
            { error: error.message || "Failed to fetch aggregated data" },
            { status: 502 },
        )
    }
}
