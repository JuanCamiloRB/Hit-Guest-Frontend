"use client"

import { cn } from "@/lib/utils"
import { ProfileForm } from "@/features/auth/components/ProfileForm"
import { UserManagement } from "@/features/users/components/UserManagement"
import { IntegrationsHub } from "@/features/integrations/components/IntegrationsHub"
import { BillingSettings } from "@/features/billing/components/BillingSettings"
import { useAuth } from "@/features/auth/hooks/use-auth"
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader } from "@/components/ui/card"
import { Heading } from "@/components/ui/heading"
import {
    User,
    Users,
    Plug,
    CreditCard,
} from "lucide-react"
import { Icon } from "@/components/ui/icon"
import { useSearchParams } from "next/navigation"
import { useState, useEffect } from "react"
import { UnstyledButton } from "@/components/ui/unstyled-button"
import { Overline } from "@/components/ui/overline"
import { Skeleton } from "@/components/ui/skeleton"

const SETTINGS_TABS = [
    { id: "profile", label: "Mi cuenta", hint: "Titular, contacto y logo", group: "Cuenta", icon: User },
    { id: "team", label: "Usuarios", hint: "Quién entra a la cuenta", group: "Cuenta", icon: Users, adminOnly: true },
    { id: "integrations", label: "Integraciones", hint: "PMS y canales de venta", group: "Conexiones", icon: Plug, adminOnly: true },
    { id: "billing", label: "Facturación", hint: "Saldo, recargas y movimientos", group: "Pagos", icon: CreditCard, adminOnly: true },
]
const GROUPS = ["Cuenta", "Conexiones", "Pagos"] as const

export function SettingsContent() {
    const { user, isLoading } = useAuth()
    const searchParams = useSearchParams()
    const tabParam = searchParams.get("tab")
    const [activeTab, setActiveTab] = useState("profile")
    const [isMounted, setIsMounted] = useState(false)

    useEffect(() => {
        setIsMounted(true)
    }, [])

    useEffect(() => {
        if (tabParam && SETTINGS_TABS.some(t => t.id === tabParam)) {
            setActiveTab(tabParam)
        }
    }, [tabParam])

    // Break out of loading loop if user data is already hydrated from store
    if (!isMounted || (isLoading && !user)) {
        return (
            <div className="flex flex-col md:flex-row gap-8 items-start animate-in fade-in duration-500">
                {/* Sidebar Skeleton */}
                <Skeleton className="w-full md:w-64 h-80 rounded-xl" />
                
                {/* Content Skeleton */}
                <Skeleton className="flex-1 h-150 rounded-xl" />
            </div>
        )
    }

    if (!user) return null // Safety check for TS

    const filteredTabs = SETTINGS_TABS.filter(tab => !tab.adminOnly || user.isPrincipal)

    return (
        <div className="flex flex-col gap-6 md:flex-row md:items-start md:gap-8">
            {/* Secciones: en móvil, pastillas con desplazamiento horizontal; desde
                md, un menú vertical agrupado con la descripción de cada sección.
                Un grupo sin secciones visibles (el usuario no principal solo ve
                «Mi cuenta») no se muestra. */}
            <nav aria-label="Secciones de configuración" className="w-full min-w-0 md:w-64 md:shrink-0">
                <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 md:mx-0 md:flex-col md:gap-5 md:overflow-visible md:px-0 md:pb-0">
                    {GROUPS.map((group) => {
                        const tabs = filteredTabs.filter((tab) => tab.group === group)
                        if (tabs.length === 0) return null
                        return (
                            <div key={group} className="flex shrink-0 gap-2 md:flex-col md:gap-0.5">
                                <Overline className="hidden px-3 pb-1.5 md:block">{group}</Overline>
                                {tabs.map((tab) => {
                                    const active = activeTab === tab.id
                                    return (
                                        <UnstyledButton
                                            key={tab.id}
                                            onClick={() => setActiveTab(tab.id)}
                                            aria-current={active ? "page" : undefined}
                                            className={cn(
                                                "flex shrink-0 items-start gap-3 rounded-full border px-3.5 py-2 text-left transition-colors md:w-full md:rounded-lg md:border-transparent md:px-3 md:py-2.5",
                                                active
                                                    ? "border-primary/30 bg-primary/10 text-primary"
                                                    : "border-rule bg-card text-ink-2 hover:bg-sunk hover:text-ink md:bg-transparent",
                                            )}
                                        >
                                            <Icon icon={tab.icon} className="mt-0.5" />
                                            <span className="min-w-0">
                                                <span className="block text-sm font-semibold whitespace-nowrap md:whitespace-normal">{tab.label}</span>
                                                <span className="mt-0.5 hidden text-xs text-ink-3 md:block">{tab.hint}</span>
                                            </span>
                                        </UnstyledButton>
                                    )
                                })}
                            </div>
                        )
                    })}
                </div>
            </nav>

            {/* Content Area. Un <div>: el <main> de la página ya lo pone
                AdminLayout, y dos regiones principales anidadas confunden a un
                lector de pantalla. */}
            <div className="flex-1 w-full min-w-0">
                <Card className="overflow-hidden">
                    <CardHeader divided>
                        <Heading level={2} size="title">
                            {filteredTabs.find(t => t.id === activeTab)?.label}
                        </Heading>
                        <CardDescription>
                            {activeTab === "profile" && "Actualiza tu información personal y cuenta de acceso."}
                            {activeTab === "team" && "Administra los usuarios secundarios y sus permisos."}
                            {activeTab === "integrations" && "Conecta tus PMS y canales de venta desde un solo lugar."}
                            {activeTab === "billing" && "Consulta tu saldo, recarga créditos y revisa tus transacciones."}
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="pt-8">
                        {activeTab === "profile" && <ProfileForm user={user} />}
                        {activeTab === "team" && <UserManagement />}
                        {activeTab === "integrations" && <IntegrationsHub />}
                        {activeTab === "billing" && <BillingSettings />}
                    </CardContent>
                </Card>
            </div>
        </div>
    )
}
