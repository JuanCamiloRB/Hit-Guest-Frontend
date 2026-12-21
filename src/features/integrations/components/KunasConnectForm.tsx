"use client"

import * as React from "react"
import { useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { PasswordInput } from "@/components/ui/password-input"
import { Mail, Lock, Tag, Plug } from "lucide-react"
import { Icon } from "@/components/ui/icon"
import { notifyError } from "@/lib/notify-error"
import type { KunasConnectPayload } from "../types"
import {
    extractFieldErrors,
    isCredentialError,
    isServerError,
    type IntegrationFieldErrors,
} from "../lib/integration-errors"
import { Label } from "@/components/ui/label"
import { FeedbackBanner } from "@/components/ui/feedback-banner"
import { FieldError } from "@/components/ui/form"

interface Props {
    /** Connects with the given payload; rejects on failure (form shows errors). */
    onConnect: (payload: KunasConnectPayload) => Promise<void>
}

/**
 * First-connection form (state: no integration → 404). Without the KunasPMS
 * token since the backend note of 2026-12-11: it is HIT's and the backend reads
 * it from its own config, so the PM only brings email and password.
 */
export function KunasConnectForm({ onConnect }: Props) {
    const [email, setEmail] = useState("")
    const [password, setPassword] = useState("")
    const [name, setName] = useState("")
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [errors, setErrors] = useState<IntegrationFieldErrors>({})

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault()
        setErrors({})
        setIsSubmitting(true)
        try {
            await onConnect({
                email: email.trim(),
                password,
                name: name.trim() || undefined,
            })
            // Solo la confirmación: la tarjeta ya muestra la importación en curso.
            toast.success("KunasPMS conectado")
        } catch (error) {
            const fieldErrors = extractFieldErrors(error)
            setErrors(fieldErrors)
            // A credential rejection is shown inline; anything without field-level
            // detail falls back to a toast so the PM still sees the reason. A 5xx
            // (e.g. "provider not configured") is HIT's problem: no raw English text,
            // except the 503 whose message the backend wrote for the PM
            // (`errors.unavailable`, shown in the form).
            if (isServerError(error) && !fieldErrors.unavailable) {
                notifyError(SERVER_ERROR_MESSAGE)
            } else if (!isCredentialError(error) && !hasAnyFieldError(fieldErrors)) {
                notifyError(error, "No se pudo conectar con KunasPMS")
            }
        } finally {
            setIsSubmitting(false)
        }
    }

    const canSubmit = email.trim() && password && !isSubmitting

    return (
        // La introducción va en el encabezado de la tarjeta (`KunasCard`).
        // Dos columnas según el ancho de la TARJETA, no de la ventana: en
        // Configuración, entre la barra lateral y el menú de secciones, la
        // tarjeta puede medir 430 px con la ventana a 1024.
        <form onSubmit={handleSubmit} className="@container">
            <div className="grid gap-4 @lg:grid-cols-2">
                {errors.credentials && (
                    <FeedbackBanner tone="danger" mode="dynamic" className="@lg:col-span-2">{errors.credentials}</FeedbackBanner>
                )}
                {errors.unavailable && (
                    <FeedbackBanner tone="warning" mode="dynamic" className="@lg:col-span-2">{errors.unavailable}</FeedbackBanner>
                )}

                <Field label="Email" icon={<Icon icon={Mail} />} required error={errors.email}>
                    <Input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="pm@empresa.com"
                        autoComplete="email"
                    />
                </Field>

                <Field label="Contraseña" icon={<Icon icon={Lock} />} required error={errors.password}>
                    <PasswordInput
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Contraseña de tu cuenta KunasPMS"
                        autoComplete="off"
                    />
                </Field>

                <Field label="Nombre (opcional)" icon={<Icon icon={Tag} />} error={errors.name}>
                    <Input
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Mi integración Kunas"
                    />
                </Field>

                <div className="@lg:col-span-2">
                    <Button type="submit" disabled={!canSubmit} loading={isSubmitting}>
                        <Icon icon={Plug} />
                        Conectar KunasPMS
                    </Button>
                </div>
            </div>
        </form>
    )
}

const SERVER_ERROR_MESSAGE = "No se pudo conectar con KunasPMS. Intenta más tarde."

function hasAnyFieldError(errors: IntegrationFieldErrors): boolean {
    return Object.values(errors).some(Boolean)
}

/**
 * Campo con etiqueta y error en línea. La etiqueta NOMBRA el control
 * (`htmlFor` + `id`) y el error lo describe (`aria-describedby`): antes la
 * etiqueta era un texto suelto y los cuatro campos quedaban sin nombre para un
 * lector de pantalla.
 */
function Field({
    label,
    icon,
    required,
    error,
    children,
}: {
    label: string
    icon: React.ReactNode
    required?: boolean
    error?: string
    children: React.ReactElement<{ id?: string; "aria-invalid"?: boolean; "aria-describedby"?: string }>
}) {
    const id = React.useId()
    const errorId = `${id}-error`
    return (
        <div className="space-y-1.5">
            <Label htmlFor={id} variant="plain" className="flex items-center gap-1.5 text-sm font-semibold text-ink-2">
                <span className="text-ink-3">{icon}</span>
                {label}
                {required && <span className="text-danger" aria-hidden="true">*</span>}
            </Label>
            {React.cloneElement(children, {
                id,
                "aria-invalid": error ? true : undefined,
                "aria-describedby": error ? errorId : undefined,
            })}
            {error && <FieldError id={errorId}>{error}</FieldError>}
        </div>
    )
}
