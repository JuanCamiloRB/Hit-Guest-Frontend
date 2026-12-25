---
name: hitguest-api-contracts
description: Contratos reales de la API de HitGuest (guest.hit.tools) — qué endpoints existen, qué devuelven de verdad, qué está VERIFICADO contra el backend vivo y qué es solo documentación que ya resultó falsa. Incluye cómo autenticarse para comprobarlo por curl. Activar ANTES de tocar cualquier código que hable con el backend (automatizaciones de propiedad, contrato y firma, portal de check-in) Y TAMBIÉN cada vez que el backend mande o cambie un endpoint, payload o regla: registrar y documentar ese ajuste acá en el momento es parte obligatoria del skill.
---

# HitGuest — Contratos de API verificados

Este skill existe porque el repo perdió tiempo repetidas veces confiando en
documentación del backend que resultó incompleta o falsa. **Lo que está acá con
la marca ✅ se comprobó contra `guest.hit.tools` con un token real, no se
dedujo.** Lo marcado ⚠️ es documentación sin verificar, y ❌ es documentación
que ya se demostró falsa.

Regla que ordena todo lo demás: **ante un conflicto entre un documento y una
respuesta observada de la API, gana la respuesta observada.** Y ante una duda
que se puede resolver con un `curl`, se resuelve — no se elige la interpretación
conveniente.

> **Este skill se escribe, no solo se lee.** Cada endpoint, payload o regla que
> el backend mande o cambie se registra acá **en el momento** en que aparece.
> El protocolo está al final, en *Mantenimiento*, y es obligatorio: es lo único
> que impide volver a investigar lo mismo dentro de dos semanas.

> **`docs/` ya no existe (borrado 2026-10-21).** Las copias de la documentación
> del backend (`API_DOCUMENTATION.md`, `RICARDO_API_CONTRACTS.md`,
> `FRONTEND_API_ENDPOINTS.md`), los planes y los `BACKEND_NEEDS_*.md` siguen en
> el historial: `git show b3b0df9:docs/<archivo>.md`. Lo que seguía vigente
> quedó en este skill; los pedidos al backend aún abiertos, en §5.

---

## 0. Cómo comprobar cualquier cosa de acá

```
Base: https://guest.hit.tools/api/v1
```

Dos credenciales distintas, y confundirlas cuesta una sesión entera de
depuración:

| Credencial | Dónde vive | Sirve para |
|---|---|---|
| **App token** | `NEXT_PUBLIC_APP_API_TOKEN` en `.env` | Portal del huésped (rutas `checkin/*`, públicas). Da **401** en todo lo del PM. |
| **Token de sesión del PM** | `localStorage["auth-storage"] → state.user.token` | Todo el dashboard. |

El login es **OTP al email** (`POST /auth/login` → código → `POST /auth/verify-otp`),
así que no se puede automatizar sin acceso al inbox: el token hay que sacarlo de
devtools. Es una credencial viva — rotarla después de usarla.

```bash
API=https://guest.hit.tools/api/v1
H=(-H "Accept: application/json" -H "Content-Type: application/json" \
   -H "Authorization: Bearer $TOKEN")
curl -s "$API/providers?country=CO" "${H[@]}" | jq
```

Para saber si una ruta existe sin credenciales: **401 = existe**, 404 = no
existe, 405 = existe con otro método.

### 0b. Alta de cuenta: el registro NO emite ningún OTP

✅ **Verificado con un alta real el 2026-09-02** (correo recibido por el usuario):
`POST /account/register` (app token) crea la cuenta y envía **solo el correo de
bienvenida** — «Welcome aboard… Log in to my account». **No manda código.**

El código de 6 dígitos lo emite **`POST /auth/login`**, y el registro nunca lo
llama. Son dos flujos distintos que comparten el mismo endpoint de verificación:

```
Alta:   POST /account/register  → correo de bienvenida. Fin.
Acceso: POST /auth/login {email} → correo con el código
        POST /auth/verify-otp {email, otp} → sesión
```

⚠️ **`POST /auth/resend-otp` no sirve para un correo recién registrado.**
Necesita una sesión OTP previa creada por `/auth/login`, que en el alta no
existe. Observado (2026-09-01, contra **producción**): tras un
`/account/register` que respondió **201**, el reenvío para ese mismo correo
respondió **502**. Pedido para backend: que devuelva un 4xx explicando la causa
en vez de reventar — un 502 se lee como caída del servicio y hace que el
frontend reintente algo que nunca puede funcionar.

**Qué se rompe si se asume mal**: el frontend tenía una pantalla de OTP después
del registro. Pedía un código que el backend jamás había enviado, y «Reenviar»
llamaba a un endpoint que no podía funcionar. La cuenta quedaba creada y el
usuario encerrado. Corregido el 2026-09-02: el alta termina en una pantalla de
bienvenida con enlace a `/login`, que es donde el código sí se emite.

---

## 1. Automatizaciones de propiedad

### Quién crea las filas — el punto que más confusión causó

✅ **El backend solo auto-crea las dos de identidad.** Dejó de crear el resto
*a propósito*, para no llenar una propiedad de automatizaciones que nunca va a
usar.

✅ **El PM SÍ puede crear filas (reverificado 2026-11-30).** Con token de PM,
`POST /property-automations` con body `{}` responde **422** (validación), no
403: el permiso pasa. Con `{propertyUuid: <uuid inexistente>, name}` el error de
`name` desaparece y `property_uuid` dice «no es válido» ⇒ **acepta camelCase**
(las claves de `errors` llegan en snake_case). Campos obligatorios observados:
`property_uuid`, `name`, `guest_type`, `parameters` (presente),
`status_provider_id`; `provider_id` y `execution_order` no salen como
obligatorios. Ninguna de las dos sondas crea nada.
❌ Historia: el 2026-08-13 respondía `403 {"message":"Invalid or unauthorized
token provided."}` (faltaba `admin:create`). `POST /properties/{uuid}/automations`
daba **405**.

❌ Documentación falsa detectada: que el `default_setup` crea todas las filas
por país. Solo cubre identidad hoy.

### De dónde sale "qué automatizaciones aplican"

✅ `GET /providers?country={ISO2}` filtra por `parameters.applicable_countries`
y **cada provider trae `parameters.default_setup`**:

```json
{ "enabled": true,
  "slots": [{ "name": "...", "order": 40, "guest_type": "all",
              "status_provider_id": 10, "parameters": { "token": "", "rnt": "" } }] }
```

Ese es el contrato. `enabled: false` = no se ofrece.

✅ Payload real para CO (2026-08-13):

| id | slug | `applicable_countries` | `default_setup` |
|---|---|---|---|
| 1 | `tra_colombia` | `["CO"]` | order 40, params `token, rnt` |
| 2 | `sire_colombia` | `["CO"]` | order **50 y 51** (check-in / check-out), params `document_type, document_number, password, company_code` |
| 1000 | `didit` | **ausente** ⚠️ | — |
| 1001 | `ttlock` | `["ALL"]` | order 20, params `username, password, client_id, client_secret, locks` |
| 1002 | `tufirma` | `["ALL"]` | **`enabled: false`** |
| 1003 | `pdf_report` | `["ALL"]` | order 30, params `recipients` |
| 1004 | `textract` | **ausente** ⚠️ | — |
| 1005 | `hitguest_signature` | `["ALL"]` | order 10, `main_guest`, **status 8 (nace activa)** |
| 1006 | `stripe_card_on_file` | `["ALL"]` | `enabled: false` |

Los providers 3-6 tienen `parameters.slug` en `null`.

**Trampas confirmadas:**

- ❌ Los `executionOrder` 1..8 **no existen**. Los reales son 10/20/30/40/50/51.
  Nunca hardcodear un orden ni identificar una automatización por su número.
- ❌ «`client_id`/`client_secret` de TTLock los gestiona HIT internamente» — falso,
  van en `parameters` y el PM los carga.
- ✅ Los slugs reales usan **guion bajo** (`tra_colombia`), y nuestras
  definiciones usan guion medio. Por eso **siempre** se compara con
  `canonicalSlug()`.
- ⚠️ **CONTRADICCIÓN ABIERTA.** La referencia del backend del 2026-08-12 declara
  resuelto que `?country=XX` ya devuelve los providers sin país declarado, y que
  por eso `didit` y `textract` aparecen. **Comprobado el 2026-08-12 23:02 UTC:
  no aparecen**, y el JSON de ambos llega sin la clave `applicable_countries`.
  Hasta que se confirme lo contrario, el catálogo no puede ofrecer un slot de
  identidad faltante. Repetir con:
  `curl -s "$API/providers?country=CO" "${H[@]}" | jq -r '.data[].parameters.slug'`
  **Consecuencia real (reporte de Didier, 2026-10-12):** con «Avanzada» guardada
  no se podía pasar a «Esencial». `bindCatalogProviders` solo ofrece las
  opciones que devuelve `?country=` más la ya guardada, así que quedaba UNA y la
  tarjeta mostraba el proveedor como texto, sin selector. **Corregido en front:**
  si al país le falta didit o textract, `PropertiesAutomation` los toma de
  `GET /providers?statusProviderId[eq]=8` sin país (`withIdentityProviders`,
  solo esos dos slugs). Si esa consulta falla, la pestaña sigue y muestra un
  aviso con «Reintentar» (fijado por `PropertiesAutomation.test.tsx`).
  **Estado: implementado y verificado por pruebas; PENDIENTE de prueba con
  sesión de PM y deploy** (el proxy respondió «Authentication required»).
  ⚠️ Si tras el deploy sigue sin aparecer la Esencial, textract inactivo
  (status ≠ 8) es UNA causa posible, no la única: también un 403 o error en la
  consulta global (debería verse el aviso), una respuesta malformada, un slug
  distinto de `textract`, el tope de 20 páginas de `listProviders` o un contrato
  distinto en producción. Revisar la respuesta autenticada:
  `curl -s "$API/providers?statusProviderId[eq]=8" "${H[@]}" | jq '.data[] | {id, slug: .parameters.slug, status: .statusProviderId}'`
  Prueba con PM: Avanzada activa → aparece Esencial → cambiar → recargar → sigue
  Esencial y `providerId` = el de textract → repetir Esencial → Avanzada.
- ✅ `GET /providers` **pagina** (15 por defecto). Hoy entran justo en la primera
  página; con un provider más, una UI que lea solo `data` empieza a perderlos.
  `automationService.listProviders()` ya sigue la paginación leyendo
  `meta.last_page`.

### Los dos slots de identidad: obligatorios al CREAR, no al apagar

❌ **Corregido 2026-08-14.** Acá decía que no se pueden desactivar y que hay que
bloquear el switch. **Es falso**, y se implementó ese bloqueo por error. La
palabra «obligatoria» describe **quién crea la fila**, no si se puede apagar:

- **Estructural** — el backend **siempre** crea las filas de identidad
  `main_guest` y `secondary_guest`, aunque el cliente mande `automations` vacío
  u omitido. Por eso el frontend **omite** el array al crear la propiedad.
- **Operativo** — el PM **sí puede activar y desactivar** las dos. Al activarlas
  debe elegir Didit o Textract. Sin badge «Obligatorio», sin switch bloqueado.

Lo que sigue vigente: activar exige `providerId`; asignar provider desactiva
automáticamente el otro slot activo del mismo `guest_type`; y una fila ya creada
se identifica por `guest_type` + `execution_order <= 2`, mientras que **al
crear** la señal es el provider (`parameters.verification_type`).

⚠️ **Contradicción abierta con reservas (observado en producción 2026-09-15):**
apagar identidad ya funciona en el dashboard, pero `POST /reservations` la
sigue exigiendo. Con la verificación del huésped principal inactiva, el create
devuelve 422 con el mensaje «La propiedad debe tener una automatización de
Verificación de Identidad activa y configurada para el huésped principal antes
de crear una reserva» (llega en `errors` anclado al campo del alojamiento; el
front lo muestra tal cual, no lo genera). Es decir: el flujo «sin verificación
de identidad» NO está disponible end-to-end — se puede apagar el slot pero la
propiedad queda sin poder crear reservas. Preguntado al backend si esa regla se
relaja (o si el camino oficial es el waiver por reserva del doc de override).

### Verificación de identidad en el portal — cuatro trampas ya pagadas

✅ *Verificado en código el 2026-08-14.*

**Didit: `completed` no significa aprobado, y exigir `Approved` es un falso
negativo.** El frontend pedía `result.type === "completed"` **y**
`session.status === "Approved"`. En `@didit-protocol/sdk-web` v0.2.1,
`buildSessionData()` usa `Pending` cuando el evento `didit:completed` no trae
status — su valor por defecto. Con la verificación **aprobada** en el admin de
Didit y en la BD, la pantalla mostraba error. `completed` solo significa «se
cerró el flujo»; la decisión se reconcilia contra el portal y `/verify/result`
(`lib/didit-completion.ts`). Éxito: `approved`, `verified`, `completed`, `form`.

**El KYC lo señala `sessionType: "kyc"` + una URL nueva** — nunca se deduce de
`status: "pass"`. `pass` es una **transición**: ni éxito ni señal de escalada.
`sessionType` (`"biometric" | "kyc" | null`) es canónico y reemplazó a `subtype`.

**Textract: el 200 YA es la aprobación persistida.** Tras un 200 se avanza
directo a confirmación, sin volver a consultar el portal — esa consulta extra
producía la carrera del clásico «falla la primera vez y con los mismos datos pasa
la segunda». Y un 2xx **sin `extractedData`** no debe lanzar un error local: el
backend ya aprobó. Fijado por `VerifyScreen.test.tsx`.

**`isStale` manda sobre la espera.** Se eliminaron los timeouts locales de 3
minutos y 60 segundos; el backend decide cuándo la espera es obsoleta. Se
conserva el token de generación contra el sondeo zombi.

Además: `UNSUPPORTED_DOCUMENT_LAYOUT` se lee de `errorType`, `error_type` o
`code`, y le dice al huésped que use **pasaporte**.

> **El principio detrás de las cuatro**: el sondeo lo ejecuta el frontend, pero
> el **backend es la autoridad** sobre cuándo continuar, escalar, aprobar,
> rechazar o dar la espera por obsoleta. No montar una máquina de estados
> paralela en React.

### ⚠️ Proveedor de identidad POR UNIDAD — contrato 2026-10-14 (backend en `main`, commit `663eeb5`/`cc3e3ae`; front SIN implementar; NO verificado por curl)

*(Doc «Frontend — Proveedor de verificación de identidad por unidad», plan
`20261014_proveedor-identidad-por-listing.md`. Aditivo, sin migración.)*
Reemplaza la regla de abajo («no se cambia por unidad»), que queda como historia.

- **Selector por unidad y por tipo de huésped**: Heredar · Avanzada · Esencial ·
  Desactivar. Solo se puede CAMBIAR el proveedor de un slot que la propiedad
  tiene ACTIVO; con el slot apagado o sin proveedor, la unidad solo hereda
  (enviar `providerId` igual → 422).
- **Escritura** (endpoints de siempre): Avanzada/Esencial = `POST
  /listing-automation-overrides {listingUuid, propertyAutomationUuid,
  statusRecordId: 6, providerId}` o `PATCH {providerId}`. Heredar = `DELETE` (o
  `PATCH {providerId: null}`). Desactivar = `statusRecordId: 7` (el backend
  OLVIDA el `providerId`; reactivar con 6 = vuelve a heredar). El proveedor
  viaja SOLO como `providerId`; dentro de `parameters` se descarta.
- **Slot de identidad**: en `GET /properties/{p}/automations`, la fila con
  `automationType: "identity_verification"` + `guestType`. Su `uuid` es el
  `propertyAutomationUuid`.
- **`providerId`** desde `GET /providers` (ids cambian por ambiente, nunca
  hardcodear). Etiqueta por `parameters.verification_type`: `session` =
  Avanzada, `document_upload` = Esencial. `GET /providers` ahora devuelve el
  catálogo en UNA página (hasta 100); forma `data/meta/links` igual.
- **Lectura** (toda respuesta de override): `providerId` (lo elegido, `null` =
  hereda), `effectiveProvider {id, name, slug, verificationType}` (lo que
  ejecuta; `null` = nada) y `providerSource` (`"listing"` | `"property"` |
  `null`). Pintar: sin override → Heredar; 6 + `property` → Heredar; 6 +
  `listing` → Avanzada/Esencial por `effectiveProvider.verificationType`; 7 +
  `null` → Desactivar; 6 + `null` → Heredar (propiedad apagada).
  `propertyAutomation` trae anidado su `provider`. `token` de un override de
  identidad viene `null` (adiós badge «TOKEN»).
- **422**: `provider_id` (con 7 o sobre override desactivado; slot no es de
  identidad o la propiedad lo tiene apagado; proveedor no es de identidad o no
  aplica al país) · `property_automation_uuid` (ya existe override para esa
  unidad y slot → `PATCH` del existente). Mensajes traducidos: mostrar tal cual.
- **DELETE y volver a crear**: antes 500 (índice único con la fila borrada);
  ahora el `POST` REVIVE la fila (mismo `uuid`) y responde 201. Borrar revoca
  el token interno; restaurar o recrear emite uno nuevo si hace falta.
- **Panel de la reserva**: `automation-status` ya NO lista las automatizaciones
  desactivadas para la unidad, y la identidad muestra en `providerSlug` el
  proveedor DE LA UNIDAD. `automation-records.providerSlug` = el proveedor que
  realmente se cobró. `dispatch`/`redispatch`/`resend-pdf` de una
  automatización desactivada para la unidad → **422** «Esta automatización está
  desactivada para el alojamiento de esta reserva» (antes 202 sin efecto). El
  front ya muestra el `message` de esos 422 (`useAutomationStatus`).
- ⚠️ Abierto: un `PATCH {statusRecordId: 6, providerId}` sobre un override en 7
  ¿se valida contra el estado guardado (422 «sobre un override desactivado») o
  contra el nuevo? Confirmar antes de pasar Desactivar → Avanzada en un paso.

**Cómo quedó en el front (2026-10-17, tras auditoría):**
- `lib/identity-providers.ts`: Avanzada/Esencial por `verification_type`
  (slug solo de respaldo) sobre el catálogo COMPLETO. ❌ Retirados los ids fijos
  1000/1004 de `automation-definitions` (commit 01b15bb): con ids por ambiente,
  un id supuesto asignaría otro proveedor. Causa probable del «solo queda la
  guardada» de la propiedad: el filtro `isAutomationProvider` descartaba los
  proveedores de identidad; `bindCatalogProviders` ahora recibe un
  `identityCatalog` resuelto antes de ese filtro.
- `lib/identity-listing-override.ts`: `readIdentityOverrideState` (tabla §3),
  `planIdentityOverrideWrite` (Desactivado → proveedor = DELETE + POST, nunca
  6 + `providerId` sobre un 7; nunca `providerId` con 7), resúmenes y borrador.
- `useIdentityProviderCatalog`: una carga compartida, sin cachear fallos, con
  Reintentar; sin catálogo, Avanzada/Esencial deshabilitadas.
- `IdentityOverrideSelector` dentro de `AutomationOverrideModal` (los dos puntos
  de entrada); 422 `provider_id` bajo el selector; 422
  `property_automation_uuid` → relee los overrides de la unidad y hace PATCH.
- Los slots de identidad se muestran con la propiedad apagada (tarjeta y
  pestaña AUTOM.); borradores guardan `providerId` y lo envían solo con 6.

### ❌ (Reemplazado 2026-10-14) El nivel de identidad NO se cambia por unidad

*(Revisado 2026-10-12 contra `API_DOCUMENTATION.md` §overrides y los tipos
de `listing-automation-overrides`; pregunta de producto: «¿dónde cambio de
Avanzada a Esencial para una unidad?».)* El override de listing solo tiene
`statusRecordId` (6 aplica / 7 apagada), `parameters` (delta que se mezcla
sobre la base) y `token`. **No tiene `providerId`**, y el proveedor vive en la
fila de la PROPIEDAD (`providerId` vía `configure`). El doc dice textual que
para didit/textract «el override típico sería solo… desactivar la
verificación en un listing específico». ⇒ Hoy el nivel es por propiedad y sus
unidades lo heredan; por unidad solo se apaga. Elegirlo por unidad es un
cambio de contrato de backend (p. ej. `providerId` en el override, validado
contra `verification_type`). No inventarlo con una clave en `parameters`: el
resolver no la leería y el PM vería un nivel que no se aplica. Contrato
completo pedido (herencia con `null`, 422, provider efectivo en los GET, en
`/identify`, estado y facturación); lo que construyó el backend es la sección
de arriba.

**Heredar ≠ override activo (corregido en front 2026-10-12, auditoría externa).**
Tres estados reales: sin override = hereda; override 6 = existe y su estado
manda («statusProviderId del override tiene prioridad», doc de overrides);
override 7 = apagada en la unidad. El modal creaba un override 6 vacío al
guardar una unidad que heredaba, la lista lo pintaba «Hereda de la propiedad»
y no había cómo borrarlo. Ahora: sin cambios no se crea nada; un 6 sin
parámetros se pinta «Override activo sin parámetros propios»; «Volver a
heredar» hace `DELETE /listing-automation-overrides/{uuid}` (en borrador solo
se descarta). ⚠️ Sin verificar: si un override 6 puede ejecutar una
automatización APAGADA en la propiedad — el doc dice que el estado del
override tiene prioridad, pero en los gates del despachador (§1) «automation
activa» va antes que «override del listing».

El proveedor se elige por tipo de huésped de forma independiente: **no existe la
regla «principal = Didit, secundarios = Textract»** — cualquier combinación vale.

### ⚠️ Verificación de identidad OPCIONAL + captura de documento — contrato 2026-09-27 (implementado en front 2026-09-28; NO reverificado por curl)

*(Doc de backend `20260926_frontend-captura-documento-sin-verificacion.md`,
commits `515076b` + `a9e02d3`, 2772 tests. Sin migración. **Despliegue
coordinado**: `/identify` devuelve un `type` nuevo que el portal viejo manda al
`default` de error.)*

**Cierra la contradicción abierta de §1 («obligatoria ¿en qué sentido?»)**:
el PM SÍ puede apagar los dos slots de identidad (`configure` con
`statusProviderId: 10` → **200**, antes 422) y también por listing
(`statusRecordId: 7` → 201/200). `POST /reservations` y el PUT que mueve de
listing **dejan de dar 422** por falta de identidad (claves eliminadas:
`missing_identity_main/secondary`, `mandatory_automation_disabled_for_listing`,
`cannot_deactivate_mandatory`, `cannot_disable_mandatory`; el front nunca las
mapeó). Sigue vigente `cannot_disable_unconfigured` (no se desactiva por listing
una automation sin proveedor).

**Portal.** Sin proveedor para su tipo de huésped, `/identify` responde
`verification: { type: "document_capture", requiresBackImage: bool }` — antes
era el 422 «not configured», que ahora solo queda para `verification_type`
desconocido. Recurrente verificado con email → sigue `contact_challenge`; sin
email → `document_capture`. Subida por el MISMO endpoint del OCR
(`POST /checkin/{r}/secondary/{g}/documents`, también para el principal):
`front_image` obligatorio, `back_image` si `requiresBackImage`, `selfie_image`
se ignora. 200 = misma forma que OCR con **`extractedData: {}`** (nada lee el
documento; `formSchema.prefilledData` trae lo declarado). 422 con
`{success:false, errorType, message, failedFields}`: `DOCUMENT_NOT_DETECTED`
(**`failedFields: ["front"|"back"]` como strings**, distinto del OCR que manda
objetos), `DUPLICATE_DOCUMENT`, `SERVICE_UNAVAILABLE` (también fallo de
guardado), `GUEST_ALREADY_COMPLETED`. Si el recorte falla, se guarda la foto
original (no se rechaza); +2–3 s por el recorte. Re-subir permitido hasta
completar. `verification.status` nuevo **`document_captured`** con
`currentStep: "form"`, `verifiedAt: null`, `isStale/canRetry: false`; en este
modo NO aparecen `pending/rejected/fail` (historial de otras estadías ignorado).
`/complete`, `/main/sign` y `/guarantee/setup-intent` sin fotos → 403/422
`identity_not_verified` como hoy; con fotos avanzan. **La captura no se cobra.**

**Panel.** `identityDocument.method` y `capturedBy` pueden valer
**`document-capture`**; `verification.status` puede valer `document_captured`.
Etiqueta obligatoria «sin verificar», visualmente distinta de didit/textract.

**Cómo quedó en el front (2026-09-28):** `VerificationDirective` +=
`document_capture`; `checkinService.identify` normaliza `requiresBackImage`
(camel/snake; ausente ⇒ `true` + warn); `VerifyScreen` en modo captura no pide
selfie, toma `requiresBackImage` de la directiva (no del catálogo), envía
directo desde el paso de fotos, salta la pantalla de confirmación de OCR (con
`extractedData` vacío bloqueaba por fecha de nacimiento) y limpia solo el lado
señalado en `failedFields` (`lib/document-capture.ts`); `verification-result`
devuelve `{status:"verified", captured:true}` (mismo patrón que `waived`) y
`doc-verification.documentNotice` decide el chip del formulario
(«Fotos del documento recibidas», nunca «verificado»); panel: enums, etiqueta
«Fotos del documento · sin verificar» (tono info), `SETTLED_STATUSES`.
Revisión 2026-09-30: `GUEST_ALREADY_COMPLETED` en la subida NO es un fallo:
`VerifyScreen` lo intercepta y lleva a `/success?entry=completion_already_recorded`
(misma recuperación idempotente que `/identify` con `isCheckinCompleted`).
Revisión 2026-09-28: identidad se puede apagar POR LISTING desde la tarjeta
(`supportsListingStatusOverride` en la definición, separado de tener campos —
antes el panel de overrides solo salía con `listingOverrideSchema`);
`failedFields` se normaliza en `buildHttpError` a `{field, reason|null}`
(`normalizeFailedFields`), única forma interna; `isMandatory` eliminado del
modelo; `npm run typecheck` / `npm run verify` como gate.

### ⚠️ iCal — valor total declarado por el huésped principal — contrato 2026-09-27 (implementado front 2026-09-29; NO reverificado por curl)

*(Doc `20260927_precio-total-declarado-main-guest-ical.md`, commits `0fdd8ce` +
`83d4d06`. **Despliegue coordinado**: con el backend nuevo, un portal que no
envíe `totalPrice` recibe 422 y el titular de Airbnb sin valor NO puede iniciar
check-in.)* Reemplaza §5.2 del plan iCal del 2026-09-04: el valor lo declara el
huésped, no el PM; TRA se desbloquea con ese valor; el PM lo corrige después.

**Portal** (`GET /checkin/{uuid}` y ruta externa) → `reservation` +=
`requiresPriceDeclaration: bool` (solo iCal sin valor y sin huéspedes
identificados; **independiente** de `requiresGuestCountDeclaration`) y
`currency: ISO4217` (siempre presente; el huésped declara EN ESA moneda —
nombrarla en el copy, nunca fijar «COP»). `POST /identify` del PRINCIPAL +=
`totalPrice`: **número JSON con punto decimal, > 0, máx. 2 decimales**, nunca
texto formateado (`"1.50"` como texto se lee 1,5). 422 estándar
`errors.totalPrice` («Indícanos el valor total…» si falta; validación
traducida si es inválido); si faltan ambos, UN 422 con `totalGuests` y
`totalPrice`. De un solo uso: después llega `false` y el campo se ignora.
Secundarios, Calry, Kunas y manuales: sin cambio.

**Panel** `GET /reservations/{uuid}` += `priceDeclaredByGuest: bool` (badge
«Valor declarado por el huésped» + corregir; baja a `false` al corregir) y
`extra.guestPriceDeclaration {amount (string decimal), currency, guestUuid,
declaredAt (ISO con zona)}` — auditoría, se conserva, **NUNCA se reenvía en el
PUT** (clave reservada, se descarta). Corregir = `PUT {totalPrice}` de siempre.
⚠️ Si TRA ya se envió, la corrección NO actualiza el reporte (no hay reenvío).
Fuera de alcance: conversión de moneda, reenviar TRA, editar desde el portal.

**Cómo quedó en el front:** `lib/declared-price.ts` (`parseDeclaredPrice`:
ambos separadores → el último es decimal; uno solo → decimal si va una vez con
1–2 dígitos, miles si agrupa de a 3, si no inválido — nunca se adivina; preview
«Vas a declarar: $ 850.000,5» con `Intl` es-CO y la moneda de la reserva);
`IdentifyScreen` recibe `initialPriceDeclaration {required, currency}` desde
las dos páginas de servidor (mismo patrón que `initialGuestCountRequired`) y
manda `totalPrice` numérico; `reservations/lib/guest-price-declaration.ts`
(`readPriceDeclaration`, flag solo con `true` explícito); detalle con badge,
«Corregir valor» (mismo `RegisterPriceDialog` en modo `correct`, precargado) e
historial; el diálogo consulta `/automation-status` al abrir y avisa si TRA ya
se envió con éxito. **Corregido 2026-09-30**: la fuente es el HISTORIAL
`GET /reservations/{uuid}/automation-records` (`classifyRecord === "tra"` +
`status: "completed"`), NO `/automation-status`, que solo lista automatizaciones
ACTIVAS y ocultaba una TRA desactivada después de reportar.
**El flujo del PM «Falta registrar el valor» (`extra.priceUnconfirmed`) SIGUE
VIGENTE por contrato** (§2.1 del doc: «no cambia, simplemente va a aparecer
mucho menos»; §0: «si el PM registra el valor antes de que el huésped se
identifique, gana el PM»). No es un legado a retirar.
Revisión 2026-09-29: el parser valida una GRAMÁTICA antes de limpiar (solo
símbolo/código de moneda alrededor de `[\d.,]+`; «85O000», «1e3», «(500)» y el
menos Unicode se rechazan, no se convierten en otro monto); la comprobación de
TRA es un estado `loading|sent|not_sent|unknown` (en corrección no se guarda
hasta saber, y «no se pudo comprobar» nunca se muestra como «no enviado»);
`currency` del detalle es `string | null` sin fallback a COP y todo monto se
pinta con `src/lib/money.ts` (`formatMoney`, Intl es-CO: EUR sale como «EUR
1.200,00», nunca «$»); el refetch del portal reemplaza los flags en los dos
sentidos; el diálogo del PM valida máximo dos decimales; tests de componente
para IdentifyScreen (QA 1–3, 7, 8), RegisterPriceDialog y ReservationPriceCard.
Revisión 2026-09-30: `parseDeclaredPrice(raw, currency)` recibe la moneda de la
reserva — UN solo código explícito y debe coincidir («USD 500» o «USD 500 COP»
en COP = inválido; `€`/`£`/`US$` se comparan, `$` es ambiguo y lo resuelve el
preview); flag `requiresPriceDeclaration` sin `currency` = incumplimiento de
contrato: el portal bloquea el envío con un aviso y el refetch vivo también
reemplaza la moneda (solo un fetch fallido conserva la del servidor).
Revisión 2026-09-30 (3): `totalGuests`/`totalPrice` se exigen y se envían
SOLO si `isMainGuest && flag` (`mustDeclareGuestCount`/`mustDeclarePrice`): un
secundario con flags en `true` no queda bloqueado por campos que no ve.
Revisión 2026-09-30 (2): el parser recoge TODOS los indicadores de moneda
(símbolo inequívoco + código) y cada uno debe coincidir («€500 COP» en COP es
inválido; «€500 EUR» en EUR vale; `$` no cuenta); `analyzeDeclaredPrice`
devuelve razón discriminada (`empty|invalid_format|duplicate_currency|
currency_mismatch|out_of_range`) y el mensaje se decide con ella.
`npm run verify` = typecheck + `lint:gate` + tests. **Revisión 2026-10-05**:
`lint:gate` (`scripts/lint-changed.mjs --no-regressions`) exige cero errores en
los archivos NUEVOS y que cada archivo MODIFICADO no tenga más errores que en el
merge-base con `@{upstream}` (o `LINT_BASE`) — conteo por archivo con la API de
ESLint, la base lintada con `lintText` sobre `git show base:path`. Antes
`verify` corría `lint:new` (solo nuevos) y dejaba pasar errores nuevos en
archivos existentes. Probado con un `any` temporal: `reservations-service.ts
17 → 18` falla el gate. `lint:changed` (todo en cero) sigue informativo: falla
por la deuda previa (66 errores en los modificados de esta rama).


### Reanudación y respaldo local del portal (auditoría 2026-10-05)

- **`/identify?guest_uuid=` reanuda en las DOS rutas** (por UUID y externa
  `/{source}/{listing}/{externalId}`) con `lib/identify-resume.ts`
  (`resolveIdentifyResume`): `verification` → `/verify`, `contact_challenge` →
  `/contact-challenge`, el resto → `/guest`. La externa no leía `guest_uuid` y
  devolvía al formulario inicial a un huésped con OTP pendiente.
- **Subida aceptada (200 de §17)**: `VerifyScreen` anota
  `uploadOutcome: "verified" | "captured"` en la sesión de identify. Los dos
  formularios lo usan SOLO si el portal y `/verify/result` fallan a la vez
  (`acceptedUploadFallback`): sin eso la directiva `document_upload/capture`
  mandaba a repetir fotos que ya están en la reserva. Una observación real del
  backend siempre gana (un reset del PM vuelve a pedir verificación), y el chip
  de una captura nunca cae al «verificado» por defecto.
- Copy de `IdentifyScreen` neutral («Identificación», «registrar tu
  documento», «Continuar»): antes de la directiva no se sabe si habrá
  verificación o solo captura.
- **Cupo agotado en `/identify` (§7)**: llega SIEMPRE como 422
  `{message, errors: {reservation: [...]}}` (las dos capas, mismo shape desde
  2026-08-12). El front lo detectaba por el TEXTO («maximum»/«máximo»); un
  mensaje traducido sin esa palabra caía como error de campo sobre un campo
  inexistente («revisa los campos marcados» sin nada marcado). Ahora decide por
  la clave `errors.reservation`: toast con el mensaje del backend y vuelta al
  hub. El match por texto queda solo como respaldo de backend viejo.

### ⚠️ Didit: KYC directo para el huésped que Didit nunca verificó — contrato 2026-10-08 (backend DESPLEGADO; front implementado 2026-10-09, sin desplegar; NO verificado por curl)

*(Doc «Frontend — Didit: KYC directo», plan backend
`20261008_reduccion-tiempos-verificacion-didit.md`.)* **No cambia ningún
payload, endpoint ni estado.** Cambia QUÉ valor de `sessionType` recibe el
huésped nuevo en `POST /identify`:

| Huésped | `verification` de `/identify` | Polling |
|---|---|---|
| Didit NUNCA lo aprobó (nuevo, creado por el PM, intento fallido previo, verificado solo por OCR) | `{type:"session", url, sessionType:"kyc"}` (**antes `"biometric"`**) | `pending/in_progress` → `approved` o rechazo (`rejected` + `canRetry` + `failureReason`). **Ya no hay escalación biometric→kyc** |
| Didit YA lo aprobó antes | `sessionType:"biometric"`, igual que hoy, incluida la escalación a KYC si la selfie no alcanza | igual |

La sesión KYC **incluye liveness**: documento (frente y reverso) + UNA selfie,
en una sola sesión (antes: dos sesiones, ~3 min, dos esperas). `expiresAt` pasa
a creación **+ 23 h** (antes 24 h); el enlace de Didit sigue valiendo 24 h.

**Lo que el front ya hace bien** (verificado en código 2026-10-09): el tipo
admite `"biometric" | "kyc"`, `identify()` normaliza `sessionType`/`session_type`,
`IdentifyScreen` guarda la sesión y navega a `/verify` sin mirar el valor,
`VerifyScreen` toma `diditStep` de `verification.sessionType` (también al
reanudar desde `checkin-pending-didit`), lanza esa URL una sola vez y el
polling sigue siendo `/verify/result`. **Cómo quedó en el front (2026-10-09):** el `?didit_error=` del callback es
una PISTA, no el veredicto: el callback redirige DE INMEDIATO al reconciliador
(sin la espera de 2 s ni el «serás redirigido para intentar de nuevo»), las
pistas solo DESCRIBEN lo que dijo Didit (sin prometer reintento), `/verify`
arranca la reconciliación con `/verify/result` SIEMPRE que llega `didit_error`,
también sin sesión ni marcador local (otro navegador, modo privado, contexto
vencido — el sondeo solo necesita los ids de la ruta; muestra «Didit reportó:
… confirmando con el servidor» mientras tanto) y el resultado final trae
`canRetry`, `failureReason` y `attemptsRemaining` — antes un rechazo definitivo
se ofrecía como reintentable con un texto fijo, y sin sesión local ni siquiera
se consultaba al backend. Sin directiva local, «Repetir» vuelve a `/identify`
(resume idempotente), no a una pantalla sin sesión. Copy de `kyc`:
documento por ambos lados + una selfie en un solo proceso (el biométrico no
cambia). Mocks: 112 = KYC directo, 113 = escalación biometric→kyc del huésped
conocido. Comentario de sesión vencida corregido (24 h / `expiresAt` +23 h).
No se calcula ningún vencimiento local nuevo: tras el TTL local de 2 h,
`/identify` es un resume idempotente (contrato 2026-09-04), sin cobro.
⚠️ Pendiente en producción: huésped nuevo → una sola sesión KYC con documento
y una selfie; huésped aprobado antes → biométrico; rechazo reparable y
definitivo vía callback; que no se cree una segunda sesión al nuevo.
### ⚠️ Contrato 2026-09-02/04: `in_review` y `abandoned` son fallos REINTENTABLES; `/identify` nunca duplica por sí solo

*(Documento de backend del 2026-09-02, commits `0095e87` + `3febcae`, con
payloads capturados; + respuesta del 2026-09-04 sobre el reinicio en stale.
Implementado en el front el 2026-09-04 — `verification-result.ts`,
`verification-failure-meta.ts`, `VerifyScreen`.)*

**Tres campos aditivos** en `verification` (portal, por-huésped y
`/verify/result`): `canRetry: bool` (discriminador reparable/definitivo),
`attemptsRemaining: int` (por reserva; máximo configurable en backend — NUNCA
hardcodear el 3), `failureReason: string|null` (código estable →
`document_image_quality`, `face_match_not_computed`, `face_match_failed`,
`document_not_approved`, `manual_review`; el copy es del front).

**Cambios de comportamiento**: `in_review` deja de ser espera — llega
`currentStep: "rejected"` + `canRetry: true` (antes: spinner infinito hasta
isStale). `abandoned` (huésped cerró la pestaña) deja de colapsar en `fail`
permanente: terminal reintentable.

**⚠️ Trampa**: en un rechazo, `verificationUrl` apunta a la sesión MUERTA.
El reintento SIEMPRE es `POST /identify` (devuelve sesión nueva, `sessionType`
"biometric" aunque haya fallado la KYC — recaptura la selfie a propósito).
422 de `/identify` = intentos agotados, `{message}` localizado, mostrar tal
cual.

**Semántica de `/identify` por estado (la pregunta del botón en stale):**

| Estado al pulsarlo | Qué hace el backend | Costo |
|---|---|---|
| `isStale` + pending/in_progress/resubmitted | RESUME idempotente: misma `verification.url`, sin fila nueva, sin cobro. La sesión vieja NO se invalida y puede aprobar después | 0 |
| `isStale` + `kyc_session_failed` | Crea la KYC que nunca existió; la vieja pasa a `superseded`; sin repetir selfie | 1 sesión |
| `canRetry: true` (in_review/abandoned/ocr_rejected) | Marca `superseded` (webhooks tardíos ignorados a propósito), crea sesión + AutomationUsageRecord nuevos | 1 intento |
| `attemptsRemaining: 0` | 422 | — |

⇒ Botón de stale = **«Continuar verificación»** (no «Reiniciar» — la etiqueta
mentiría: es un resume). `isStale` SIGUE sin significar fallo, y en terminales
llega `false`.

**Tolerancia al orden de deploy (regla del front)**: `canRetry` ausente
(backend anterior) cae al comportamiento previo — rejected/fail/expired
terminales, `ocr_rejected` reintentable. El copy de espera para el `status`
`in_review` del portal se conserva como salvavidas para backend viejo.

**Lo que hoy NO existe**: descartar una sesión `pending` sana y forzar una
nueva (enlace de Didit roto → el huésped reabre el mismo enlace hasta el TTL
de 24 h). Es decisión de negocio pendiente del lado backend.


### ⚠️ Tope de intentos en la subida OCR (Textract) — contrato 2026-10-03 (implementado en front 2026-10-05; NO verificado por curl)

*(Actualización del documento de referencia del portal, plan de backend
`20261003_intentos-verificacion-textract-indicadores.md`. El documento llegó
cortado a mitad de §16, así que el detalle de §17 sale del resumen de cambios
del encabezado, no de la sección completa.)*

- `checkin.verification.max_attempts` rige también `POST
  /checkin/{r}/secondary/{g}/documents` (§17): sin intentos responde **422
  `errorType: "VERIFICATION_ATTEMPTS_EXHAUSTED"`** con el mismo `message` que el
  422 de `/identify`, ANTES de llamar a AWS.
- **Todas** las respuestas de §17 (422 y 200) traen el objeto `verification`
  (mismo shape que el portal: `canRetry`, `attemptsRemaining`, `failureReason`…).
- `failureReason` de OCR usa el vocabulario de Didit + tres códigos nuevos:
  `document_number_mismatch`, `duplicate_document`, `service_unavailable`.
- `SERVICE_UNAVAILABLE` (caída de AWS) **no gasta intento**.
- `in_review`/`abandoned` reemplazados por un reintento quedan retirados
  (`extra.retired_at`) y siguen contando contra el tope; solo el reset del PM
  devuelve intentos. Una aprobación se cobra exactamente una vez.

**Cómo quedó en el front:** `buildHttpError` conserva el bloque como
`error.verification` (`readUploadVerification`, camel/snake, solo tipos
correctos). En `VerifyScreen`: `VERIFICATION_ATTEMPTS_EXHAUSTED` es definitivo
(mensaje del backend, sin «Repetir»); `canRetry: false` cierra el reintento aunque
el motivo sea reparable (la última foto borrosa agota el tope) y solo en ese
caso se agrega «ya no quedan intentos» — un motivo ya definitivo (duplicado)
no se atribuye al tope; un rechazo reparable avisa «Te queda N intento(s)»
(≤ 2). En **captura** (`document_capture`) el bloque se ignora: no es
verificación ni tiene tope. `verification-failure-meta` tiene copy para los
tres códigos nuevos (`service_unavailable` dice que el intento no se descontó).
⚠️ Confirmar por curl: forma exacta del bloque en el 422 (¿raíz o dentro de
`data`?; el lector acepta las dos) y si la captura también lo trae.

**Revisión 2026-10-05 con el documento COMPLETO** (`~/Downloads/20260806_referencia-endpoints-checkin-estados 2.md`,
1261 líneas, 2026-10-04; por chat llegaba truncado en §16):
- §17 dice textual: «el frontend decide entre reintentar y soporte con
  `verification.canRetry`». Ahora manda en los DOS sentidos: `canRetry: true`
  reabre un motivo que la tabla local daba por definitivo
  (`DUPLICATE_DOCUMENT`, `EXPIRED_DOCUMENT`, `DOCUMENT_NUMBER_MISMATCH`) como
  reintento de fotos; sin el bloque decide la tabla local.
- Mapeo `errorType → failureReason` (§17): LOW_QUALITY/CRITICAL_FIELD/
  NUMBER_UNREADABLE → `document_image_quality`; UNSUPPORTED_LAYOUT/EXPIRED →
  `document_not_approved`; NO_FACE → `face_match_not_computed`; FACE_MISMATCH →
  `face_match_failed`; NUMBER_MISMATCH/DUPLICATE/SERVICE_UNAVAILABLE → los tres
  nuevos. El doc pide el copy desde `failureReason`; el front muestra el
  `message` del backend (localizado y más específico: EXPIRED trae la fecha) y
  conserva los textos propios de UNSUPPORTED_LAYOUT («usa tu pasaporte») y
  DOCUMENT_NOT_DETECTED (lado señalado). Decisión consciente.
- §18 también devuelve el cupo agotado como 422 `errors.reservation`:
  `SecondaryGuestFormScreen` lo muestra y vuelve al hub (antes se quedaba en un
  formulario que no podía enviar).
- Tiempo de §17 ~10–20 s (recorte con Bedrock): el `fetch` de la subida no
  tiene timeout propio, así que no corta verificaciones que el backend completa.
- Desde 2026-10-03 el reintento OCR «va por `POST /identify`» (devuelve
  `document_upload`); el front re-sube directo, que §17 acepta (el paso 0
  revisa el tope igual).

### `parameters.slug` es lo único que separa una automation de un conector

⚠️ La tabla `providers` mezcla las dos cosas. Colasistencia, Taxxa, Webpos
Panamá y Kunas PMS viven ahí **sin `slug` ni `job_class`** — el despachador las
saltaría en su último gate. Desde que el filtro por país dejó de excluir a los
providers sin país declarado, **tampoco quedan fuera por accidente**. En
desarrollo hay además filas de prueba (`tufirmaZ`, `Test`).

Listarlas dejaría al PM «configurando» algo que no se ejecuta nunca.

### Disparadores — seis válidos, tres que dan 422

⚠️ Van en `parameters.triggerTypes` (array) y su config en
`parameters.triggerConfig`. Desde agosto de 2026 **se validan**: un string fuera
de la lista responde 422 en `parameters.triggerTypes.{índice}`.

Válidos: `on_main_guest_checkin_completed` · `on_guest_checkin_completed` ·
`on_checkin_completed` · `at_time_of_day` · `on_physical_checkout` ·
`after_automation`.

❌ **Eliminados**: `on_physical_checkin`, `after_checkin`, `after_checkout`.
Tenían rama en el despachador pero **ningún emisor** — una automation
configurada con ellos no corría nunca, en silencio. Hoy dan 422. No volver a
agregarlos.

`triggeredBy` puede traer además valores que **no** son disparadores
configurables: `on_main_guest_form_submitted`, `manual_dispatch`,
`manual_redispatch`, `manual_resend`.

### Por qué una automation activa no corre

⚠️ Once gates, evaluados en orden, y **ninguno produce error visible**: la
automation se salta en silencio, sin registro de uso. Explica casi todos los
«está activa y no pasó nada». En orden: propiedad activa · listing activo ·
automation activa · trigger coincide · override del listing · `requires_checkin`
· país · `requires_guarantee` · `guest_filter` · ya ejecutada · job registrado.
Después el job aplica un **gate de saldo** (hoy inocuo: todos los costos están
en 0).

### ⚠️ TRA/SIRE con credenciales por alojamiento — contrato 2026-11-10 (backend en rama `feat/tra-sire-credenciales-por-alojamiento`; front PARCIAL desde el 2026-11-12, fases 0b, 1 y 2 sin commit; plan `.claude/plans/20261112_tra-sire-credenciales-por-alojamiento.md`; NO verificado por curl)

Responde el análisis del 2026-10-13 que sigue abajo y lo reemplaza. Ese análisis queda como historia.

- **Modo:** `PATCH /property-automations/{uuid}/configure` con `{statusProviderId: 8, parameters: {credentials_scope: "listing"}}`.
  - Valores: `"property"` (por defecto) o `"listing"`.
  - Con `"listing"`, activar NO exige `token`/`rnt` (TRA) ni `document_type`/`document_number`/`password` (SIRE).
  - Se guarda en `parameters` y vuelve en los GET. Volver al modo propiedad: `"property"` o `null`.
  - Solo lo admiten TRA y SIRE. En cualquier otra automatización: 422 en `parameters.credentials_scope`.
- **Override de TRA:** el token del Ministerio va en **`parameters.token`**, NO en el campo `token` del override. Ese campo es interno de HIT y TRA ya no lo lee.
  - ✅ En código (2026-11-12): `AutomationOverrideModal` ya manda `parameters.token`.
  - El único escritor del `token` del nivel superior es `draftOverrideCreatePayload` (`PropertiesUnits.tsx`), que copia el token interno.
- **Override de SIRE:** `parameters.{document_type, document_number, password, company_code?}`.
- **Cómo quedó en el front (2026-11-12, fases 0b, 1 y 2):**
  - `lib/credentials-scope.ts` decide el modo con `readCredentialsScope`. Solo `"listing"` en TRA o SIRE cuenta; cualquier otro valor es `"property"`. Las claves obligatorias salen de los `required` del esquema (`getProviderParamSchema`). `listingCredentialState` usa solo los metadatos `credentialsComplete`/`missingCredentialKeys`, que el servicio lee en camelCase o snake_case (`readCredentialsComplete`, `readMissingCredentialKeys`). Si faltan, el estado es `unknown`.
  - `ConfigModal`: interruptor «Credenciales por alojamiento». En TRA/SIRE manda `credentials_scope` siempre explícito y no borra las credenciales de la propiedad.
  - `AutomationCard`: en modo `"listing"` activa sin credenciales de la propiedad y muestra la línea «Credenciales: por alojamiento». El 422 de `parameters.credentials_scope` va junto al interruptor, con `fieldErrorMessage` (`lib/notify-error.ts`).
  - Fase 0b: el modal del alojamiento ya no pone valores de la propiedad en el placeholder. Usa «Usa el valor de la propiedad», y una prueba con centinelas lo comprueba.
  - También ya están, porque no dependen del backend:
    - el texto de `credentials_missing` en `ERROR_CODE_LABELS`;
    - el `token` interno del override, que el front no escribe ni muestra (sin la insignia «Token»; los payloads ya no lo tipan);
    - los textos de los dos paneles y del modal, que en modo `"listing"` no dicen «heredar» (`LISTING_CREDENTIALS_COPY`): sin override es «Sin credenciales · no se reporta» y con el override en 7 es «Excluido».
  - Faltan, y esperan Q2: los campos obligatorios, los estados `ready`/`incomplete`/`unknown`, el conteo y el enlace directo.
- **Validación, solo en modo por alojamiento:**
  - Con el override activo (6), las credenciales tienen que estar completas. Si falta alguna: 422 por clave, p. ej. `errors["parameters.rnt"]`.
  - El `PATCH` valida lo guardado más lo enviado.
  - ⚠️ **Sin verificar: ¿`PATCH /listing-automation-overrides/{uuid}` hace merge o replace de `parameters`?** (abierto 2026-11-14). El front conserva un secreto guardado **omitiéndolo** del PATCH (nunca lo precarga ni lo reenvía, y vacío nunca es `null`: `AutomationOverrideModal.buildParameters`). Eso solo es seguro si el backend hace **merge**. Para `PATCH /property-automations/{uuid}` este skill dice que **reemplaza** `parameters` entero (§ más abajo). Si el de overrides también reemplaza, cambiar el RNT de un alojamiento borra su token. La prueba «un secreto recibido nunca se precarga ni se reenvía» fija el supuesto del front, no el del backend. Comprobar antes de desplegar: override TRA con token+rnt → `PATCH {statusRecordId: 6, parameters: {rnt: "nuevo"}}` → `GET` del override: con `credentialsComplete`, sigue `true` = merge; si pasa a `false` con `missingCredentialKeys: ["token"]` = replace (y hay que pedir merge al backend o un endpoint de secretos aparte).
  - Excluir (7) no pide nada.
  - En modo propiedad no cambia nada.
- **Alojamiento sin credenciales:** no se reporta y **no se cobra**. La ejecución queda `failed` con `lastError: "credentials_missing"` en `automation-status`, y con `lastError.message: "credentials_missing"` en `automation-records`. Se reintenta con el redispatch de siempre.
- **Interpretación fijada (revisión del 2026-11-12):** en modo `"listing"` las credenciales de la propiedad se IGNORAN. El contrato exige el override activo con las credenciales completas y dice que sin ellas no se reporta. Queda pendiente confirmarlo (Q1).
- **Pedido al backend, bloquea la UI del alojamiento (Q2):** el front no puede deducir «configurado» o «incompleto» de los valores de `token` y `password`. Si vienen omitidos, diría «falta» y obligaría a reescribirlos. Se pidió agregar al GET actual del override `credentialsComplete` y `missingCredentialKeys`, sin los valores. Sin esos metadatos, el estado es `unknown` y nunca se adivina.
- ⚠️ **Sin verificar por curl ni en Network:** si `GET /properties/{uuid}/automations` devuelve los valores reales de `token` y `password`, enmascarados u omitidos. Lo único demostrado es del front: `AutomationOverrideModal.tsx:544` ponía en claro, como placeholder (`Heredar: <valor>`), **cualquier** valor que recibiera en `parameters`, incluidos los campos `password`. Se corrige en la fase 0b del plan sin depender de la respuesta. (Revisión del 2026-11-12: acá decía «✅ devuelve en claro», que era una inferencia del código, no una respuesta observada.)
- ⚠️ El `automationUuid` de `automation-status` se usa como el `{uuid}` de `/reservations/{r}/property-automations/{uuid}/dispatch` (`automation-service.ts:776`), así que sería el `uuid` de la `PropertyAutomation`. Falta confirmarlo por curl antes del enlace directo.
- **⚠️ Respuestas del backend — nota 2026-11-12 «quién ve las credenciales, y los campos nuevos»** (rama `fix/secretos-solo-dueno`, plan backend `20261112_secretos-solo-dueno-y-fuga-providers.md`; registrada el 2026-11-14; **documentación, NO verificada por curl ni confirmado su despliegue**):
  - **Q1 ✔ (doc):** en modo `"listing"` se descartan TODAS las credenciales de la propiedad, también el `company_code` opcional de SIRE; no se mezclan por clave. Sin override = ejecuta sin credenciales → `failed` / `credentials_missing`, sin cobro. Excluir = override con `statusRecordId` ≠ 6. En modo `"property"` el override va encima de la propiedad y puede cambiar solo algunas claves.
  - **Q2 ✔ (doc):** `credentialsComplete` y `missingCredentialKeys` vienen en el override Y en la automatización de la propiedad. Valen `null` si no es TRA/SIRE, y en la automatización de la propiedad en modo `"listing"`. `missingCredentialKeys` se calcula sobre lo que usaría la ejecución (listing: solo las del override; property: propiedad + override).
  - **Q3 ✔ (doc) — quién ve los secretos.** Secretos: TRA `token`; SIRE `password`; TTLock `password` y `client_secret`; Kunas `password` y `token` en `parameters`. Los ven completos: el `property_manager` dueño de la propiedad (o de la integración), un agente HIT en sesión de soporte sobre ese PM, y `super_admin`. NO los ven: otro `property_manager` del mismo cliente, `property_staff`, `read_only`, tokens M2M — a ellos les llega `parameters` **sin esas claves**. Kunas se invierte: antes el dueño no veía su password y otros sí veían el token.
  - **Q4 ✔ (doc):** SIRE check-in y check-out son dos automatizaciones con sus propios `parameters`, `credentials_scope` y overrides; el backend no copia nada entre ellas. En modo por alojamiento cada alojamiento necesita DOS overrides; pedirlas una vez en la UI implica guardarlas en los dos. Cada una se pausa y reanuda por su cuenta.
  - **Campos nuevos** (en `GET /property-automations/{uuid}`, `GET /properties/{uuid}/automations`, `GET /listing-automation-overrides/{uuid}`, `GET /listings/{uuid}/automation-overrides` y las respuestas de guardar): `storedSecretKeys: string[]` (secretos con valor guardado; lo reciben todos → «Guardada»); `secretHints: Record<string,string>` (últimos 4 del token TRA y del `client_secret` TTLock, solo si el secreto está oculto para quien pregunta y mide ≥ 12; las contraseñas nunca traen pista; siempre objeto, `{}` si vacío).
  - **Guardar (resuelve el merge/replace de arriba PARA SECRETOS, según doc):** en `configure`, `PATCH` de la automatización, `PATCH` del override y `PATCH` de la integración, un secreto vacío (`""`/`null`) u omitido **conserva el guardado**; para cambiarlo se manda el valor nuevo; **no se puede borrar un secreto por la API** (se apaga la automatización/override). `configure` cuenta las credenciales ya guardadas al activar: no hace falta reenviarlas. Un guardado con campos de credenciales reanuda la pausa aunque el secreto vaya vacío. ⚠️ Sigue sin decir nada de las claves NO secretas omitidas (p. ej. `rnt`): el front las manda siempre.
  - **`GET /providers`:** `?includeIntegrations=1` ahora solo trae las integraciones del cliente de quien pregunta. `parameters.v1.externalData` ya no viene salvo a `super_admin` (tampoco en el `provider` anidado). **Verificado en el front 2026-11-14:** nada lo lee (solo un fixture de `sanitize-provider.test.ts`). ⚠️ El front manda `includeIntegrations=true` (`automation-service.ts:562`) y la nota dice `=1`: confirmar que acepta ambos.
  - **Pide al front:** usar los cuatro campos en TRA, SIRE y TTLock y en la lista de alojamientos; no asumir que `parameters` trae el secreto (el staff no lo recibe); confirmar que no se lee `externalData` (hecho, ver arriba).
  - **Cómo quedó en el front (2026-11-14, decisiones de producto: el dueño ve su secreto; SIRE se pide una vez):**
    - Lectura: `readSecretMetadata` en `automation-service.ts` lee los cuatro campos (camel/snake) en la automatización y en el override; una pista que no mide exactamente 4 se descarta (nunca se muestra un valor completo).
    - `lib/stored-secrets.ts` → `secretPresence(fuente, clave)`: `visible` (llegó el valor ⇒ quien mira es el dueño), `hidden` (guardado sin valor ⇒ no es el dueño; con pista si la hay), `missing`. Es el ÚNICO lugar que deduce el rol; nadie más mira valores para decidir «configurado».
    - Dueño: el secreto se precarga en un `PasswordInput` con mostrar/ocultar (modal del alojamiento y de la propiedad). Sin cambio no se reenvía (`buildParameters`).
    - No dueño: `ParameterField hiddenSecret` → `ReadOnlyField` «••••3f9a · Guardada», «Solo el dueño de la propiedad puede verla o cambiarla.». Sin campo: no puede pisar una credencial que no ve.
    - `AutomationCard.missingRequiredParams`: manda `credentialsComplete`/`missingCredentialKeys` cuando vienen; si no, cuenta lo guardado aunque no llegue (`storedSecretKeys`). Antes el staff veía «Configurar (requerido)» y no podía activar.
    - SIRE: `findCredentialSibling` encuentra la otra SIRE (las dos en modo por alojamiento). El modal ofrece «Usar estas mismas credenciales en «…»» (marcado por omisión), y guarda en la otra DESPUÉS de la principal (crea o actualiza; en borrador sintetiza). Si falla, la principal queda y un aviso dice dónde no se guardó. No se ofrece si la otra está excluida (copiar la reactivaría).
- **Otras preguntas abiertas (Q3–Q6):**
  - ¿Cada SIRE (check-in y check-out) tiene su modo y su override? → respondida arriba (Q4: sí, independientes).
  - ¿Hay overrides en producción con el token en el campo superior?
  - ¿Volver a `"property"` exige las credenciales en la misma petición?
  - ¿`credentials_missing` llega exacto?

### ⚠️ Credenciales rechazadas por el proveedor — nota 2026-11-11 (backend en rama `feat/aviso-credenciales-rechazadas`, plan `20261111_aviso-credenciales-rechazadas.md`; registrada 2026-11-16; front implementado 2026-11-16, commit `5fc25cb`; NO verificado por curl ni confirmado su despliegue)

- **Qué hace el backend:** al primer rechazo pausa ESA configuración (automatización de la propiedad, override del alojamiento o integración Kunas). Mientras está en pausa ninguna reserva llama al proveedor ni cobra. Correo al PM al primer rechazo y luego uno diario. La pausa se levanta solo al volver a guardar credenciales en HIT, y entonces reanuda las reservas en espera.
- **Campo nuevo `credentialsStatus`** (`null` = sin pausa) en `GET /property-automations/{uuid}`, `GET /properties/{uuid}/automations`, la respuesta de `configure`, `GET /listing-automation-overrides/{uuid}`, `GET /listings/{uuid}/automation-overrides`, `GET /kunas-pms/integration` y `GET /integrations`. Forma: `{status: "rejected", reason, providerMessage: string|null, since: ISO}`.
- **`reason`** (código estable, se traduce en el front): `token_rejected` (TRA), `login_rejected` (SIRE, Kunas), `company_missing` (SIRE), `account_rejected` y `app_rejected` (TTLock). `providerMessage` es el texto crudo del proveedor (p. ej. `[infoEmpresaNoActualizada]`, `HTTP 401`); nunca trae claves.
- **Dónde sale:** si la rechazada es la credencial propia de un alojamiento, en ESE override y no en la automatización. TTLock con la cuenta de HIT: no se muestra al PM.
- **Por reserva:** `automation-status` → `lastError: "credentials_rejected"`; `automation-records` → `lastError.message: "credentials_rejected"` y `responsePayload.provider_message` + `credential_rejection_id`.
- **Despacho manual en pausa:** `POST …/property-automations/{uuid}/dispatch` y `…/automation-records/{id}/redispatch` → **422 `code: "CREDENTIALS_REJECTED"`** con `errors.credentials`, antes del enfriamiento de 5 min.
- **Levantar la pausa:** cualquier guardado que INCLUYA campos de credenciales, aunque no cambien. TRA `token`/`rnt`; SIRE las cuatro; TTLock `username`/`password`/`client_id`/`client_secret` (solo `locks` no cuenta); Kunas `PATCH /kunas-pms/configuration` o `connect` (siempre). Cambiar `credentials_scope` también la levanta. Mandar el formulario completo en cada edición es «aceptable» (reintenta una vez).
- ⚠️ **Abierto (preguntar antes de implementar):**
  1. ¿Con qué `status` llega en `automation-status` una automatización en espera? Si es `pending`, `hasPendingWork` sondea cada 10 s indefinidamente y `AutomationStatusItem` solo pinta `lastError` con `failed`: el aviso no se vería.
  2. ¿El `PATCH`/`POST` de un override devuelve `credentialsStatus` actualizado? La nota solo lo garantiza en los GET.
  3. ¿El TTLock con cuenta de HIT llega como `credentialsStatus: null` (oculto en el backend) o el front tiene que filtrarlo?
- **Cómo quedó en el front (2026-11-16):**
  - `lib/credentials-rejection.ts`: `readCredentialsStatus` distingue **ausente** (`undefined`: la respuesta no lo trae, NO es «sin pausa») de `null`. Quien guarda una respuesta sin el campo conserva lo que ya sabía: `PropertiesAutomation.handleChanged`, y `useKunasIntegration.setActive` (pausar no levanta un rechazo). `updateCredentials` de Kunas pone `null` (guardar credenciales siempre levanta). Un override en pausa que se guarda y cuya respuesta no trae el campo se RELEE (`ListingOverridesPanel`, `PropertiesUnits`).
  - Aviso compartido `components/shared/credentials-rejected-notice.tsx` (FeedbackBanner danger) con «Actualizar credenciales»: tarjeta de la automatización (abre `ConfigModal`), fila del alojamiento en el panel y en la pestaña AUTOM. de la unidad (abre `AutomationOverrideModal`; va debajo de la fila, que ya es un botón), tarjeta de Kunas (abre `KunasCredentialsDialog`; oculta «Editar credenciales» para no duplicar).
  - Reserva, a la defensiva por la pregunta 1: `credentials_rejected` manda sobre el `status` (pastilla «En pausa», aviso con enlace a `?tab=automations`, sin Reintentar/Disparar, filas por huésped sin botones) y `hasPendingWork` no lo cuenta. 422 `CREDENTIALS_REJECTED` (por `code`) → toast con el mensaje del backend, `refresh()` y la automatización queda marcada (aviso persistente aunque el estado no lo diga; el sondeo la excluye y el timer se corta en el acto). La marca se levanta SOLO con una ejecución más nueva que la del 422 (`lastRunAt` o `usageRecordId` mayor, sin el código): un `pending` o `completed` sin ejecución nueva puede ser una lectura atrasada (auditoría 2026-11-16, fijado con temporizadores). Lo `completed`/`skipped` nunca se pinta en pausa aunque arrastre el código. Historial: código traducido + `responsePayload.provider_message`, que `normalizeUsageRecord` deja pasar solo como string no vacío (≤ 500); `credential_rejection_id` no entra.
  - Guardar: `ConfigModal` manda SIEMPRE los campos no secretos (RNT, documento, usuario), así que cualquier guardado reanuda la pausa. Decisión explícita, fijada por la prueba «guardar sin tocar nada manda el RNT: reanuda la pausa A PROPÓSITO». El secreto intacto sigue sin viajar.
  - ⚠️ Límite conocido: en la pestaña de automatizaciones, el panel de alojamientos carga sus overrides al expandirse, así que la pausa de un alojamiento no se ve con el panel cerrado (sí en la pestaña AUTOM. de la unidad y en la reserva). Pedir al backend un agregado en la automatización de la propiedad (p. ej. cuántos alojamientos en pausa) en vez de pedir todas las unidades de golpe.
  - Login: `lib/return-to.ts`. El 401 con sesión manda a `/login?returnTo=<ruta>` y, tras el código, `use-login` vuelve ahí. Solo rutas `/dashboard…` (sin `//`, `\`, esquemas, control ni `..` que salga del panel). Sin sesión previa NO hay redirección (comportamiento anterior del cliente HTTP, sin guardia de sesión en el layout).
- **Enlace del correo (§6.3), lo que el front ya tiene:** `/dashboard/properties/{propertyUuid}?tab=automations` (pestaña validada en `PropertyForm`, `propertyEditHref`), `?tab=units` para alojamientos (sin abrir una unidad concreta), y `/dashboard/settings?tab=integrations` para Kunas. Con la sesión vencida, el login ahora conserva el destino (ver arriba). Abierto en un navegador sin sesión, la página carga sin redirigir (no hay guardia de sesión): eso ya pasaba antes y queda fuera de esta nota.

### ⚠️ (Reemplazado 2026-11-10) TRA/SIRE solo por alojamiento (sin credenciales de propiedad) — NO soportado hoy (análisis 2026-10-13)

Pedido de producto (Didier): edificios con varios dueños donde el RNT/TRA y el
login de SIRE existen solo por apartamento. Lo que hay:
- ⚠️ El doc de overrides SÍ prevé credenciales por listing («multi-RNT en un
  mismo hotel»: `token`+`rnt` de TRA y las 4 claves de SIRE en
  `parameters` del override; efectivos = `{...base, ...override}`).
- Pero el override cuelga de una `PropertyAutomation` ACTIVA: en los gates
  del despachador «automation activa» (3) va antes que «override» (5), y el
  front solo ofrece overrides de filas activas (tarjeta y pestaña AUTOM. de la
  unidad). Activar TRA en la propiedad exige `token`+`rnt` (el front no deja
  activar sin ellos; ⚠️ sin verificar por curl que `configure` dé 422).
- ⇒ No se puede «solo por alojamiento» sin inventar credenciales de
  propiedad (que correrían en las unidades sin override). Requiere backend:
  activar sin credenciales en modo «por alojamiento», validar las claves en
  el override y registrar un motivo explícito cuando a una unidad le faltan
  (hoy sería un salto silencioso o un fallo por credencial vacía).
- Preguntas a confirmar con token de PM: (1) `configure` de TRA activa sin
  `token`/`rnt` → ¿422?; (2) fila de propiedad en 10 + override 6 con
  credenciales → ¿corre en ese listing? (el doc dice que el estado del
  override tiene prioridad; la lista de gates dice que no); (3) ¿el override
  valida `token`/`rnt`?

### Detalles por automation que cambian la UI

| Automation | Qué hay que saber |
|---|---|
| SIRE | `company_code` es un **override opcional a propósito**, no un olvido — el job lee la empresa del login. ⚠️ `guest_filter` **debe** ser `foreign_only` y **el backend no lo valida**: en `all` reporta también a los nacionales. Factura **una vez por reserva** aunque haya varias ejecuciones — ver varias con `billable: false` es normal. |
| PDF report | Activarlo sin destinatarios **no falla**: queda `completed` con `{"skipped": true, "reason": "no_recipients"}`. Revisar `responsePayload` antes de mostrar «enviado». Cada reenvío **factura de nuevo**. |
| TTLock | La validación revisa **cada** cerradura; los errores llegan indexados: `parameters.locks.0.lock_id`. |
| Stripe card | `requires_guarantee: true` — se salta aunque esté activa y se dispare manualmente, si el contrato no exige garantía (422). |
| Firma nativa | Los tipos que firma salen de `provider.parameters.signature.contract_types`, nunca de una lista del front. Hoy producción publica solo `agreement_only`; con garantía (`agreement_and_guarantee`, `guarantee_only`) ver la nota 2026-12-23 más abajo. `billable: false` — la única gratuita. |

### ⚠️ Tarifas en la pestaña de automatizaciones (front 2026-11-11; NO verificado por curl)

Cada tarjeta dice su costo con `provider.parameters.billing`
(`{billable, unit_cost, scope?}`), el mismo dato de WhatsApp/OTA. Nada escrito
a mano: `lib/automation-cost.ts` (`describeAutomationCost`) y, para los canales
del link, `describeChannelCost` en `checkin-link-delivery.ts`.

- Sin `billing` → «Puede generar costo». `billable: false` → «Sin costo»
  **aunque traiga `unit_cost` > 0** (el link también lo respeta). Tarifa 0 →
  «Sin costo por ahora». Positiva → `formatUsdRate` (hasta 4 decimales).
- Unidad solo por `scope` documentado: `per_execution` → «cada vez que se
  ejecuta»; otro `scope` → monto sin unidad. **SIRE nunca lleva unidad**
  (`hideCostUnit` en sus dos definiciones): factura una vez por reserva aunque
  haya varias ejecuciones.
- `unit_cost` se acepta como número o como decimal en texto limpio (`"0.5000"`);
  negativo, no finito o ambiguo (`"0,5"`) se descarta.
- Identidad: la tarifa sigue a la opción elegida y cada opción del selector
  dice la suya. Contrato: la tarifa va por canal, la del firmante de ese canal.
- **Abierto con backend**: (1) qué `billing` trae cada provider en producción,
  con las dos consultas (didit/textract no salen con `?country=`):
  `curl -s "$API/providers?country=CO" "${H[@]}" | jq '.data[] | {slug: .parameters.slug, billing: .parameters.billing}'`
  y lo mismo con `?statusProviderId[eq]=8`; (2) qué `scope` manda SIRE y qué
  valores de `scope` existen; (3) si `unit_cost` llega como número o texto;
  (4) si toda tarifa es en USD (el front lo asume, `billing` no trae moneda).

### Dónde vive esto en el código

- `lib/automation-catalog.ts` — cruza filas existentes con `default_setup.slots`.
- `data/automation-definitions.ts` — **solo presentación** (ícono, color, título,
  cómo se dibuja cada campo). El backend dice QUÉ hay; el front, cómo se ve.
  Una clave que el backend pida y el esquema no conozca se renderiza como texto,
  **nunca se descarta**.

### `POST /properties` → `automations[]` — CONTRATO REESCRITO (2026-08-12)

❌ Lo anterior ya no aplica: el array **era** obligatorio y descartaba su
contenido en silencio (se mandaba `didit` + inactiva y creaba `textract` +
activa). Eso se corrigió.

⚠️ *(del tracker del backend; no reverificado por curl)* **Este es el punto de
aprovisionamiento.** «Se crea sola» aplica al alta por **import** (Kunas PMS,
Calry), **no** a `POST /properties`: una propiedad creada por API recibe
**únicamente lo que venga en su array `automations`**, más los 2 slots
estructurales de identidad. Para dejarla con el set completo de un país hay que
**enviar TRA, SIRE ×2, TTLock y PDF explícitamente**.

⇒ El seed **debe construirse por país**, desde `GET /providers?country=` +
`default_setup.slots`. Mandar TRA a una propiedad de otro país ahora responde
**422** (antes se descartaba en silencio).

| Campo | Regla nueva | Antes |
|---|---|---|
| `automations` | **nullable** | `required\|min:1` + reglas ocultas |
| `providerSlug` | nullable, debe resolver | validaba por un campo y persistía por otro |
| `executionOrder` | **nullable** — el servidor renumera igual | requerido |
| `statusProviderId` | requerido, **`in: 8,10`** | `integer` a secas (un `999` explotaba como error de FK) |

**Siete casos que ahora dan 422** (antes: 201 con una fila degradada, sin
provider y en status 10, y solo un log del lado del backend): slug inexistente ·
provider que no aplica al país · `statusProviderId: 8` sin `providerSlug` ·
status fuera de `{8,10}` · dos entradas de identidad para el mismo `guestType` ·
`triggerType` desconocido · `after_automation` (siempre rechazado ahí: encadena
por id y ninguna automation existe todavía).

Las claves de error van en **camelCase con índice**:
`automations.{i}.providerSlug`, `automations.{i}.parameters.triggerTypes.{j}`.

**Orden final: lo impone el servidor.** 1 = identidad `main_guest`, 2 = identidad
`secondary_guest`, 3, 4, … = el resto preservando el orden relativo enviado.

**Dos señales distintas para «esto es identidad», según el momento:**

- **Al crear**: lo decide el **provider** — lo es si declara
  `parameters.verification_type` (hoy solo `didit` y `textract`). El
  `executionOrder` que mande el cliente es irrelevante.
- **Ya creadas**: `guest_type` + `execution_order <= 2`.

### ⚠️ `POST /property-automations` NO pina el orden — enviar `executionOrder` SIEMPRE

El pinning de identidad de arriba cubre solo `POST /properties`. En el store
directo `executionOrder` es `nullable · entero ≥ 1` y el tracker **no documenta
ningún pinning ni validación de rango** (⚠️ no verificable por curl: el token de
PM da 403 `admin:create` en ese endpoint). Una fila `main_guest` con orden en
rango de identidad (≤ 2 o null) **es identidad para el backend** por la señal
"ya creadas", venga de donde venga.

Bug real (2026-08-15, deploy Vercel): una fila de firma `main_guest` quedó
indesactivable con error de verificación y primera en el listado (✅ observado
por el PM). Eso implica orden ≤ 2 o null — es el único camino documentado a ese
bloqueo — ⚠️ pendiente de confirmar el valor exacto con
`GET /properties/{uuid}/automations`. Quién creó esa fila NO fue el frontend
desplegado (verificado contra `git show bd2d1be`: ningún camino de creación).
⚠️ Hipótesis plausible, no confirmada: al activarla con `providerId`, la regla
"asignar provider a un slot de identidad desactiva el otro slot activo del mismo
`guest_type`" apagó la fila Didit real.

Regla del frontend: **toda creación por este endpoint envía `executionOrder`
explícito ≥ 3**, tomado del `slot.order` del `default_setup` (firma = 10).
Precedente: `src/features/properties/lib/signature-automation.ts`
(`buildSignatureAutomationCreatePayload`). Reparación de una fila ya rota:
`PATCH /property-automations/{uuid}` (update genérico, edita orden) con
`executionOrder ≥ 3`, luego ya se puede desactivar. ⚠️ Pedido al backend
pendiente: pinear/validar orden también en el store.

✅ La respuesta incluye ahora **`providerSlug` en cada automation**, para
identificar el provider sin resolver ids ni depender del objeto sideloaded.

### ⚠️ Envío del link de check-in por email + WhatsApp — contrato del 2026-09-19 (implementado en front el 2026-09-22; NO reverificado por curl)

*(Documento de backend, commit `bea1323`, 2661 tests. Requiere `migrate` +
`db:seed --class=ProviderSeeder`. No envía ningún WhatsApp hasta que HIT cargue
credenciales de Meta; mientras tanto el envío se salta con
`responsePayload.reason: "whatsapp_not_configured"` y el email sale igual.)*

**Modelo**: provider global `parameters.slug: "whatsapp_checkin_link"`
(`automationType: "checkin_link_delivery"`, `billing: {billable: true,
unit_cost: 0, scope: "per_execution"}`) → `PropertyAutomation` con
`parameters.channels: ["email"|"whatsapp"]` (8 activa / 10 inactiva) →
`ListingAutomationOverride` opcional cuyo `channels` REEMPLAZA entero el de la
propiedad (`statusRecordId: 6` aplica; otro valor = apagada en ese listing).
Tabla de verdad: sin automatización, inactiva, override inactivo o `channels`
vacío ⇒ `["email"]`. **El backend nunca resuelve a lista vacía.**

**Endpoints**: `GET /providers?name[has]=WhatsApp` (identificar por slug, NUNCA
por nombre ni por id) · `GET /properties/{uuid}/automations` · **`POST
/property-automations` (paso 1, inactiva y `parameters: {}`) → `PATCH
/property-automations/{uuid}/configure {statusProviderId: 8, parameters:
{channels}}` (paso 2)** — el POST no valida `channels`, solo configure ·
`GET /listings/{uuid}/automation-overrides`, `POST|PUT|DELETE
/listing-automation-overrides[/{uuid}]` · `POST /reservations/{uuid}/send-checkin-link`
(sin cambio de contrato; ahora enruta por los dos canales y **cada reenvío por
WhatsApp cobra**). 422 de configure: `parameters.channels` (ninguno) o
`parameters.channels.{i}` (valor desconocido); solo valida al ACTIVAR.
Permiso: `automation.configure`, solo dueño de la propiedad; `property_staff` no.

**Reenvío sin correo (aviso del backend, 2026-11-27; ⚠️ no verificado por
curl):** `send-checkin-link` acepta una reserva SIN email cuando un canal
cobrado (chat de la OTA o WhatsApp) puede llegarle al titular. Si no hay
ningún camino responde **422 `reservation.checkin_link.no_email`** con el texto
«La reserva no tiene correo del huésped, y ningún otro canal configurado puede
hacerle llegar el link.» Regla del front: el botón «Enviar link de check-in»
NO se deshabilita por falta de correo (el backend decide) y el 422 se muestra
tal cual (`notifyError` → `message`); nunca se detecta por el texto. Ya era
así desde la auditoría del 2026-10-01 (`OperationsPanel.tsx`: el botón depende
solo de `canUseCheckinLink`, el correo del diálogo es opcional). «Escribir al
huésped» sí exige correo: abre un `mailto:`.

**Estado del envío en `GET /reservations/{uuid}` → `extra`** (camelCase al leer):
`checkinLinkSentAt/To`, `mailDeliveryStatus` (`delivered|failed|complained`) +
`mailDeliveryReason`; `checkinLinkWhatsappSentAt/To` (E.164),
`checkinLinkWhatsappMessageId` (**wamid, no mostrar**), `whatsappDeliveryStatus`
(`sent|delivered|read|failed`, se PISA por reserva: histórico en
`automation-records` con `providerSlug: whatsapp_checkin_link`),
`whatsappDeliveryStatusAt/Reason`, `guestPhone`. Un `failed` se reembolsa solo.
Sin teléfono usable: no envía WhatsApp, no cobra, manda email igual y avisa a
soporte (`skipped.reason: no_whatsapp_phone`). **Teléfono se ESCRIBE
`extra.guest_phone` (snake) y se LEE `extra.guestPhone` (camel)** — el front ya
lo hace así en `ReservationDialog.tsx:466/393`.

**⚠️ Contradicciones con lo verificado en este skill — resolver por curl ANTES de construir:**

1. ✅ **Resuelta 2026-11-30**: el PM ya crea filas (§1, sonda 422). Antes
   respondía 403 `admin:create`.
2. ✅ **Resuelta 2026-11-30**: acepta camelCase (§1). El doc muestra el body del POST en **snake_case** (`property_uuid`,
   `provider_id`, `status_provider_id`); el repo manda **camelCase**
   (`PropertyAutomationCreatePayload`). Confirmar cuál acepta.
3. El body del doc **omite `executionOrder`**. Regla vigente de este skill: en
   ese endpoint SIEMPRE enviar `executionOrder ≥ 3` (orden null/≤2 = identidad
   para el backend). El doc muestra `executionOrder: 7` en la fila creada, sin
   decir quién lo asignó. ¿El provider trae `default_setup.slots[].order`?
4. Si el provider llega **sin `applicable_countries`**, `GET /providers?country=`
   no lo devuelve (misma trampa de didit/textract, §1) y el catálogo no puede
   ofrecerlo. Confirmar con `jq '.data[] | select(.parameters.slug=="whatsapp_checkin_link")'`.
5. El tablero de consumo (`billing/lib/pricing.ts` → `classifyRecord`) no tenía
   categoría para este slug: sus registros facturables quedaban FUERA de
   «Consumo por reserva» en silencio. ✅ Corregido 2026-09-22: columna
   «WhatsApp» (`checkinLink`), clasificada ANTES que identidad porque el nombre
   «Check-in Link Delivery» matchea la regex de verificación.

**⚠️ Addendum 2026-09-27 — tercer canal `ota_inbox` (implementado en front 2026-10-01, NO verificado por curl).**
Mismo `checkin_link_delivery`; `channels` admite `email | whatsapp | ota_inbox`.
Publica el link en el chat de la OTA vía el PMS de origen (Kunas o Calry).
Precio de OTRO provider: `ota_inbox_checkin_link` (`GET /providers?name[has]=OTA Inbox`),
`billing.unit_cost: 0.0625` — cobra desde el día uno. Ese provider **no es
automatización** (sin `automationType`): no debe aparecer como tarjeta.
422 en `parameters.channels` si la propiedad no está conectada a Kunas/Calry
(pista en UI: `pmsIdentifiers` no vacío; el 422 manda). **Los overrides de
listing ahora validan `channels`** con los mismos 422. Detalle de reserva:
`extra.checkinLinkOtaSentAt`, `checkinLinkOtaVia` (`kunas_pms|calry`),
`checkinLinkOtaMessageId` (NO mostrar); **sin estado de entrega** — solo
«Enviado». Solo aplica a reservas con `importSource` Kunas/Calry; en manual/iCal
cae a email en silencio. ⚠️ **Cambia el histórico de cobros**: un cobro de OTA
también llega con `providerSlug: "whatsapp_checkin_link"` — distinguir por
`responsePayload.channel` (`whatsapp | ota_inbox`), NO por slug. `skipped`
nuevos (ninguno cobra): `not_imported_from_pms`, `pms_integration_unavailable`,
`kunas_messaging_not_configured`, `calry_not_configured`, `no_ota_thread`,
`already_posted`. ⚠️ **Email de respaldo tardío**: si un canal cobrado falla
3 veces tras despacharse y email no estaba marcado, el backend lo manda igual —
`checkinLinkSentAt` puede aparecer con `channels` sin email («Email (respaldo)»).

**Cómo quedó el addendum en el front (2026-10-01):**
- Frontera: `normalizeUsageRecord` expone `channel: "whatsapp" | "ota_inbox" | null`
  como campo tipado (el allowlist genérico de `responsePayload` lo descartaba —
  sin esto todo caía en WhatsApp). `sanitizeProvider` y la fila conservan
  `automationType` en TRI-ESTADO: string · `null` explícito (no es
  automatización) · clave ausente (el backend no lo dice).
- Catálogo: `isAutomationProvider` = slug presente y `automationType !== null`.
  Sin la clave se CONSERVA (providers históricos sin verificar: filtrar por la
  ausencia escondería todo) — compatibilidad declarada, no cumplimiento.
  Además la partición saca por slug los providers de WhatsApp y OTA.
- Fila detectada por `automationType === "checkin_link_delivery"`, con el slug
  como respaldo. Providers resueltos con `automationService.findProviderBySlug`.
- Pista PMS: el formulario guarda `pmsIdentifiers` como `externalPmsIds`
  (`watch("externalPmsIds")`). Casilla OTA: oculta sin pista ni valor guardado;
  visible con pista; si está guardada sin pista, visible, marcada, con aviso y
  removible. 422 de `parameters.channels(.N)` anclado junto a las casillas
  (tarjeta y cada unidad).
- Overrides: «heredar» (borra) o «configurar distinto» con casillas; email fijo.
- Tablero: columnas «WhatsApp» y «Mensaje OTA» por `channel`; sin `channel` =
  WhatsApp; cualquier `skipped: true` suma cero aunque llegue completed+billable.
- Historial: canal por registro y mapa cerrado de 9 motivos `skipped`.
- Reserva: fila OTA «Enviado» + vía, sin estado; «Email (respaldo)» solo con
  configuración resuelta (es la actual, no la del envío); aviso de OTA no
  aplicable con `originKnown` + `importSource` fuera de Kunas/Calry; reenvío
  con `describeResendCharges` (canales aplicables, certeza por tarifa).
- Auditoría externa 2026-10-01 (5 ajustes): el diálogo de reenvío deja el
  email OPCIONAL (vacío = se omite del body y el backend usa el correo
  registrado — exigirlo bloqueaba reenviar solo por WhatsApp/OTA en reservas
  iCal sin correo); tarifas unitarias con `formatUsdRate` (hasta 4 decimales:
  0.0625 ya no se mostraba 0,06, un 4 % menos); en el historial `skipped: true`
  manda sobre `billable` (`chargeLabel` → «Sin cargo», misma regla del
  tablero); con origen DESCONOCIDO (`otaApplicable: null`) el reenvío anuncia
  la OTA condicionada («solo si la reserva lo permite; si sale, cuesta…»), sin
  afirmar envío ni cobro; y en el override por unidad volver a «configurar
  distinto» restaura los canales persistidos y la casilla OTA también es
  visible por lo GUARDADO (pasar el borrador por «heredar» la ocultaba y
  guardar borraba la OTA sin tocarla).
- Curls nuevos: `automationType` en providers históricos y en
  `ota_inbox_checkin_link`; `channel` en registros de WhatsApp; forma de los
  `skipped` (status/billable); reembolso de WhatsApp fallido (¿el registro pasa
  a failed?).

**Cómo quedó en el front (2026-09-22):**
- Tarjeta propia `CheckinLinkDeliveryCard` en la pestaña Automatizaciones (no
  una `AutomationCard` genérica: aquella exige disparadores y modal de
  credenciales). La fila se separa del catálogo genérico con
  `partitionCheckinLinkDelivery` (`lib/checkin-link-delivery.ts`), que también
  tiene la tabla de verdad `resolveEffectiveChannels` — la ÚNICA forma válida
  de responder «¿por dónde sale el link?» (el backend no expone los canales
  efectivos, gap #4).
- **Decisión de producto tomada en el front (pregunta 2 de §12): email SIEMPRE
  marcado, WhatsApp es el extra.** Elimina el estado «cero canales» y no
  promete «solo WhatsApp», que con Airbnb sin teléfono cae a email en silencio.
- Creación en dos pasos con `automationService.create` (camelCase, como el
  resto del repo, `executionOrder` ≥ 3 siempre) → `configure` con
  `{statusProviderId: 8, parameters: {channels}}`. Un 403 en el POST se avisa
  con copy propio: «tu cuenta no puede crear esta automatización todavía».
- Provider: primero en `GET /providers?country=`; si no está, segunda búsqueda
  `listProviders({ nameHas: "WhatsApp" })` (`name[has]`), identificado por slug.
- Override por unidad dentro de la misma tarjeta (`CheckinLinkDeliveryOverrides`):
  heredar (borra el override) · email+WhatsApp · solo email (override ACTIVO con
  `channels: ["email"]`; un override inactivo se lee igual que «solo email»).
- Detalle de reserva: `ReservationDetailData` ganó `propertyUuid`,
  `listingUuid` y `checkinLinkDelivery` (lector `lib/checkin-link-delivery-status.ts`,
  nunca lee el wamid); `useCheckinLinkChannels` resuelve los canales de ESA
  reserva y alimenta el aviso «sin teléfono» (con botón que abre el diálogo de
  edición existente; la ficha se recarga por el evento `reservationCreated`) y
  el aviso de costo en el diálogo de reenvío.
- Pendiente a propósito: contador «N de M reservas sin teléfono» (pregunta 1 de
  §12, pantalla nueva) y ocultar el control a `property_staff` (el rol por
  usuario todavía no llega en `GET /user`; el 403 se muestra con su mensaje).

### ⚠️ `ota_chat_not_enabled`: Kunas rechaza el link por chat de OTA — nota 2026-12-17 (front 2026-12-18; NO verificado por curl)

*(Plan backend `20261217_sesion-kunas-12h-chat-ota-e-indice-sesiones.md`. No
cambia la forma de ningún endpoint: es un valor nuevo.)*

- **Qué es:** ⚠️ corregido por la nota 2026-12-18 (sección siguiente): el
  ajuste es **por propiedad**, no por cuenta, o el usuario de HIT en Kunas no
  tiene permiso para el chat en esa propiedad. Antes llegaba como un error genérico en inglés («KunasPMS rejected the
  reservation message (HTTP 401).») y se reintentaba 3 veces.
- **Qué hace el backend ahora:**
  - no reintenta y no cobra;
  - si la reserva tiene email, el link sale al instante por correo;
  - el dueño de la cuenta recibe un correo explicativo, como máximo uno al día.
- **Dónde llega:** `GET /reservations/{uuid}/automation-records`, en el
  registro de «Check-in Link Delivery»:
  - `status: "failed"`;
  - `lastError.message: "ota_chat_not_enabled"`. Es un código estable, como
    `credentials_missing`, no un texto para mostrar;
  - `responsePayload: {error: "ota_chat_not_enabled", job_response: {channel: "ota_inbox", reason: "ota_chat_not_enabled"}}`.
- **Texto sugerido por el backend (es):** «La cuenta de Kunas no tiene
  habilitado el chat de OTA, así que el link no se pudo enviar por ese chat. Si
  la reserva tiene correo, se envió por correo. Activa el chat de OTA en Kunas
  (o pídeselo a Kunas) y luego reenvía el link.»
- **Después de habilitar el chat:** el reenvío normal (`send-checkin-link`) ya
  sale por el chat. No hay nada que reconfigurar en HIT.
- **No cambia:** cualquier otro rechazo de Kunas sigue llegando en inglés en
  `lastError.message` (p. ej. el 403 «Invalid request..»).
- ⚠️ **Abierto: ¿el registro trae `responsePayload.channel` en el primer nivel?**
  En el ejemplo de la nota, el canal solo aparece dentro de `job_response`.
  `normalizeUsageRecord` (`automation-service.ts`) lee únicamente
  `responsePayload.channel`, y `latestLinkAttempts` (`lib/link-attempts.ts`)
  trata un registro sin canal como WhatsApp.
  - **Qué se rompe si falta:** el fallo se mostraría como «WhatsApp · falló» y
    no como «Mensaje en la OTA».
  - **Cómo verificarlo:** con un registro real,
    `curl -s "$API/reservations/{uuid}/automation-records" "${H[@]}" | jq '.data[] | select(.lastError.message=="ota_chat_not_enabled") | .responsePayload'`
- **Cómo quedó en el front (2026-12-18):**
  - `ERROR_CODE_LABELS` (`automation-status-meta.ts`) traduce el código con el
    texto del backend. Lo usan el historial, el detalle del envío del link y
    las celdas de Operaciones.
  - `normalizeUsageRecord` lee `responsePayload.job_response.channel` como
    respaldo cuando falta `responsePayload.channel`. El de arriba manda, y solo
    acepta `whatsapp` u `ota_inbox`. Es inocuo si el backend ya manda el campo
    arriba.
  - Pruebas: `automation-usage-record.test.ts` (incluye una de punta a punta con
    el JSON de la nota) y `automation-status-meta.test.ts`.

### ⚠️ Kunas: `displayMessage`, `kunas_token_rejected` y 503 al conectar — nota 2026-12-18 (front 2026-12-21, sin commit; NO verificado por curl)

*(Planes backend `20261217_sesion-kunas-12h-chat-ota-e-indice-sesiones.md` y
`20261218_limites-kunas-logins-escrituras-token.md`. La nota remite a
`20261218_frontend-mensajes-listos.md`, que el front NO tiene: de ahí solo se
sabe que existen `displayMessage`, `lastErrorMessage` y `mailDelivery.message`.)*
Ningún endpoint cambia de forma.

- **`displayMessage` en `automation-records`:** el texto para el PM, redactado
  por el backend. Se muestra tal cual. `lastError.message` sigue siendo el
  código, para lógica.
- **`ota_chat_not_enabled`:** la propiedad no tiene el chat de OTA habilitado en
  Kunas (ajuste por propiedad), o el usuario de HIT en Kunas no tiene permiso
  para el chat en ella. No se reintenta ni se cobra; el link sale por correo si
  hay email; el dueño recibe un correo, como máximo uno al día por propiedad.
- **`kunas_token_rejected`:** Kunas respondió 403 «Invalid token» o «Partner
  account disabled». Es el token de HIT: soporte ya recibió la alerta. No se
  reintenta ni se cobra; el link sale por correo si hay email. No le pide nada
  al cliente. Mismo formato que el anterior
  (`responsePayload.job_response: {channel: "ota_inbox", reason}`).
- **503 en `POST /kunas-pms/connect` y `PATCH /kunas-pms/configuration`:** no se
  pudo validar con Kunas por una causa de HIT o de Kunas. Cuerpo
  `{message}`, ya traducido según el idioma del request, **sin
  `errors.credentials`**. La integración no se crea ni se modifica. El 401 de
  credenciales inválidas no cambia. Textos (es):
  - token de HIT rechazado: «La conexión de HIT con Kunas no está disponible en
    este momento. Ya avisamos a soporte.»
  - Kunas limitando: «Kunas está limitando los inicios de sesión. Intenta de
    nuevo en unos minutos.»
  - otro inicio en curso: «Otro inicio de sesión con Kunas está en curso.
    Intenta de nuevo en un minuto.»
  - 4 intentos cada 15 min con el mismo usuario: «Hubo demasiados intentos con
    este usuario de Kunas. Espera unos minutos y vuelve a intentarlo.»
- **No cambia:** otro rechazo de Kunas sigue en inglés en `lastError.message`.
  Un mensaje de OTA que espera turno (15 por minuto por cuenta) no aparece en
  el historial hasta que sale.
- **Cómo quedó en el front:**
  - `normalizeUsageRecord` lee `displayMessage` (o `display_message`): un string
    no vacío, recortado a 500. Si no, `null`.
  - `recordFailureText` (`automation-status-meta.ts`): `displayMessage` manda;
    sin él, `errorMessage(lastError)`. Lo usan `recordDetail` (historial) y
    `latestLinkAttempts` (detalle del envío del link). `recordDetail` agrega
    «Respuesta del Ministerio» o «Mensaje del proveedor» solo si
    `displayMessage` no lo trae ya.
  - `ERROR_CODE_LABELS` conserva textos para `ota_chat_not_enabled` (corregido:
    por propiedad o permiso) y `kunas_token_rejected`, solo como respaldo de
    registros sin `displayMessage` y de `lastError` en `automation-status`.
  - `kunasUnavailableMessage` (`integrations/lib/integration-errors.ts`) lee el
    503 y `extractFieldErrors` lo deja en `unavailable`. `KunasConnectForm` y
    `KunasCredentialsDialog` lo muestran en un `FeedbackBanner` `warning`, sin
    toast y sin marcar campos. Un 503 sin texto propio («Service Unavailable»,
    respuesta no JSON) sigue con el «Intenta más tarde» genérico.
  - ⚠️ Sin implementar, a la espera de la nota de mensajes listos:
    `lastErrorMessage` (no se sabe en qué recurso llega) y
    `mailDelivery.message`. Hoy el panel de estado y Operaciones traducen
    `lastError` con `ERROR_CODE_LABELS`.
  - Pruebas: `automation-usage-record.test.ts`, `automation-status-meta.test.ts`
    y `KunasConnectForm.test.tsx`.
- **Cómo verificarlo:**
  `curl -s "$API/reservations/{uuid}/automation-records" "${H[@]}" | jq '.data[] | {lastError, displayMessage}'`

### ⚠️ Ciudad de residencia para TRA + `guest_residence_missing` / `tra_data_rejected` — nota 2026-12-17 (front 2026-12-19; NO verificado por curl)

*(Plan backend `20261217_tra-ciudad-residencia-y-respaldo.md`.)* TRA rechazaba
todo reporte sin `cuidad_residencia` (400 «Este campo no puede ser nulo.») y
nadie la pedía: **TRA no había reportado ningún huésped en producción.**

**Portal:**
- `GET /checkin/{r}/form/{g}` trae en `formSchema.user_fields`
  `{ key: "city_of_residence", type: "text", required: false, max: 100 }`,
  primero (antes de `city_of_origin`), en propiedades con TRA activo, para el
  titular y los acompañantes.
- Pre-llenado en `formSchema.prefilledData.cityOfResidence` (huésped recurrente).
- Se envía en `extra.cityOfResidence` / `extra.city_of_residence`; también
  vale `profile.cityOfResidence`. **Si llegan los dos, gana `profile`.**
- Hoy es opcional. Cuando el front confirme, el backend pasa a
  `"required": true` sin deploy, y completar sin la ciudad da 422 en
  `errors["extra.cityOfResidence"]`. Mientras tanto, si falta, HIT manda la
  ciudad de procedencia.

**Registro de uso de TRA** (`response_payload.error`):
- `guest_residence_missing`: el huésped no tiene ciudad de residencia ni de
  procedencia; no se ejecutó ni se cobró. El backend dice que se corrige con
  `PUT /api/v1/guests/{uuid}` `{cityOfResidence}` y redespachando.
- `tra_data_rejected`: el Ministerio respondió 400; no se reintenta y se
  reembolsó. Su texto está en
  `job_response.primary_guest_error.http_body` o
  `job_response.secondary_guest_error.http_body`. Antes, ese 400 llegaba en
  `error` como texto crudo («HTTP request returned status code 400: …»).
- `job_response.primary_guest.residence_source` y
  `secondary_guests[].residence_source`: `residence` o `city_of_origin`.

**Cómo quedó en el front (2026-12-19):**
- El portal ya pintaba el campo: `city_of_residence` no está en
  `CORE_CHECKIN_FIELD_KEYS` y tiene etiqueta en `DynamicCheckinFields`. Lo que
  faltaba: el pre-llenado iba al campo fijo `cityOfResidence`, oculto, y salía
  en `profile`, que gana. Así, la corrección de un huésped recurrente se perdía
  y al Ministerio llegaba la ciudad vieja.
  `lib/city-of-residence.ts` (`syncCityOfResidence`) deja un solo valor escrito
  en los dos lugares (`form.cityOfResidence` y `dynamicExtra.city_of_residence`).
  Si el huésped ya escribió algo, manda eso. Con el campo dinámico, el fijo no
  se pinta, para no duplicarlo. Esto aplica a `GuestFormScreen` y
  `SecondaryGuestFormScreen`.
- `max` → `CheckinUserField.maxLength`, solo en `text`, y llega a
  `FormInput maxLength`.
- No hay i18n: solo la etiqueta en español, como el resto del portal.
- Panel: `ERROR_CODE_LABELS` traduce los dos códigos. `normalizeUsageRecord`
  guarda, solo con `tra_data_rejected`, `responsePayload.ministry_message`
  (`lib/tra-rejection.ts`). Acepta errores por campo o texto plano, nunca
  HTML, con tope de 300 caracteres. El resto de `job_response` no entra al
  estado. `recordDetail` agrega «Respuesta del Ministerio: …».
  `residence_source` no se muestra.
- ⚠️ El panel **no tiene edición de huésped**. El texto de
  `guest_residence_missing` no promete un botón. El `PUT /guests/{uuid}` queda
  como feature aparte, sin verificar.
- ⚠️ Sin verificar por curl:
  - si el `GET /form` real también trae `cityOfResidence` en
    `requiredFields`/`optionalFields`. El front ya no lo duplica, pero conviene
    saberlo;
  - la forma real de `http_body`: string JSON u objeto; el lector acepta los
    dos.
  ```bash
  curl -s "$API/checkin/$RES/form/$GUEST" -H "Authorization: Bearer $APP_TOKEN" \
    -H "X-Checkin-Verification-Token: $VT" | jq '.formSchema | {user_fields, requiredFields, optionalFields, prefilled: .prefilledData.cityOfResidence}'
  ```

### ⚠️ SIRE por huésped, `dispatchBlockedMessage` y `parameters.movement` — nota 2026-12-19 (backend en producción 19-dic 14:35 COT, plan `20261219_hora-programada-y-sire-por-huesped`; front 2026-12-22, commit `a830cf3`; NO verificado por curl)

Aditivo. El portal no cambia.

- **SIRE es por huésped con cualquier disparador.** Antes, con «A una hora
  programada» o «Al completar el check-in», corría una vez sin huésped y no
  reportaba a nadie. En `automation-status` llega `isPerGuest: true` y
  `guests[]` (mismas columnas que las demás por huésped). Un nacional en una
  SIRE «solo extranjeros» llega con `canDispatch: false`. El `canDispatch` de
  arriba es `true` solo si algún huésped se puede despachar. El front ya
  pintaba por huésped con `isPerGuest`: no cambió nada para esto.
- **`dispatchBlockedMessage`** (string | null) en cada automatización: texto
  listo de por qué no se ofrece el despacho. Dos casos hoy: la salida a SIRE
  antes del día de salida («El reporte de salida a SIRE solo se puede enviar
  desde el día de salida de la reserva.», con `canDispatch: false` también por
  huésped) y ningún huésped con check-in completo que cumpla el filtro.
- **Dispatch manual**, 422 nuevos con `code` y `message` listo:
  `sire_checkout_before_departure` y `no_eligible_guest`. El 422 de «todos
  los aplicables ya tienen ejecución» sigue sin `code`. El front ya mostraba
  el `message` de cualquier 422 (`useAutomationStatus`); no se ramifica por
  `code`.
- **`parameters.movement`**: `"checkin"` | `"checkout"`, ya lleno en todas las
  SIRE. En PATCH/`configure`, omitido o vacío = conserva el guardado. En el
  override de alojamiento → 422 (como `triggerTypes` o `guest_filter`). El
  front no lo envía en overrides: no está en `getOverrideFieldSchema`. Mostrar
  «Entrada / Salida» quedó como opcional y NO se hizo.

**Cómo quedó en el front (2026-12-22):**
- `AutomationStatusItem.dispatchBlockedMessage`, normalizado en
  `automation-service.ts` (`readBlockedMessage`: camelCase o snake_case,
  recortado, vacío → `null`).
- `AutomationStatusItem.tsx`: si hay despacho manual (`canManual`) y ni
  `canDispatch` ni `canRedispatch`, el texto del backend manda sobre las
  compuertas calculadas en el front (`getCheckinBlockedMessage` /
  `getRedispatchBlockedMessage`). Se pinta con el mismo `Note` con candado que
  esas compuertas, **sin** botón deshabilitado al lado (la nota pedía
  «junto al botón deshabilitado»; se eligió consistencia con los avisos que ya
  existían). Pruebas: `AutomationStatusItem.perGuest.test.tsx` y
  `automation-identity-status.test.ts`.
- Pregunta del backend (dos despachos del 19-dic, reserva 01a28acd…):
  respondida. Cada botón usa el `automationUuid` de su fila, un POST por clic;
  no hay despacho en lote. Código idéntico en los builds de ese día. Sugerido:
  comparar IP y user agent de las dos peticiones en el log.

### ⚠️ SIRE: quién aparece en `guests[]`, `statusMessage` y `lastErrorMessage` por huésped — nota 2026-12-22 (backend en producción 22-dic 19:51 COT; front 2026-12-24, commit `be78c70`; NO verificado por curl)

Motivo: soporte del 23-dic (reservas de Brenda, Jessica y Carolina). El front
contaba como «a reportar» a nacionales que en realidad no aplicaban.

- **Cómo arma el backend `guests[]`** en una automatización por huésped (SIRE),
  en este orden:
  1. Si el huésped ya tiene ejecución, va el estado de esa ejecución.
  2. Si el filtro lo excluye, va `status: "skipped"` con `statusMessage`
     («No aplica: es solo para huéspedes extranjeros.»).
  3. En «solo extranjeros», si no se conoce la nacionalidad y el check-in no
     terminó, **el huésped no aparece**.
  4. En cualquier otro caso, `not_started`.
- **Caso raro**: check-in completo pero sin nacionalidad → `skipped` con «No se
  envía: falta la nacionalidad del huésped.». Ese caso sí pide acción, pero el
  front **no** lo distingue por el texto: se muestra igual que los demás
  skipped.
- **`statusMessage`** (string | null) en cada huésped: el porqué de su estado.
- **`lastErrorMessage`** (string | null) en cada huésped: el último error ya
  redactado. Manda sobre la traducción local de `lastError`.
- **Código nuevo en el historial**: `sire_guest_checkin_not_completed`. Su
  texto llega en `displayMessage` / `lastErrorMessage`. No está en
  `ERROR_CODE_LABELS`: sin el texto del backend, `errorMessage()` lo mostraba
  crudo.
- **Corrección de soporte**: Carolina sí tenía nacionalidad conocida
  (colombiana, se identificó con cédula) y por eso es `skipped`. El campo de
  «Editar reserva» solo lee `extra.guest_country` de cuando se creó la
  reserva; no es la nacionalidad verificada.

**Cómo quedó en el front (2026-12-24):**
- `AutomationGuestStatus.statusMessage` y `.lastErrorMessage`, normalizados en
  `readAutomationGuests`. Aceptan camelCase o snake_case, se recortan, y un
  valor vacío o que no es texto queda en `null`.
- `AutomationStatusItem.tsx`:
  - la lista de reporte sigue mostrando solo a los no-skipped (48b2ce5);
  - debajo va una línea gris por skipped («Nombre · statusMessage», o «No
    aplica» si no hay texto), sin acciones;
  - un huésped listado muestra su `statusMessage` bajo el nombre;
  - el error del huésped es `lastErrorMessage ?? errorMessage(lastError)`.
- `automation-cells.ts` (`guestLine`): usa la misma preferencia para el error.
  El `statusMessage` de los skipped NO va a la celda: una celda en estado
  `none` («no aplica») es un `StatusTile` deshabilitado y no abre detalle
  (`AutomationCellView` en `columns.tsx`). Comprobado en Chrome el 2026-12-24.
- Arreglo de layout en el mismo archivo: el pie y la fila del huésped usan
  `flex-wrap`. Antes, a 1366 y 390 px, «Despachar pendientes» se salía de la
  tarjeta y el nombre se recortaba a «Bre…».
- Pruebas: `automation-guests.test.ts`,
  `AutomationStatusItem.perGuest.test.tsx` y `automation-cells.test.ts`; las
  mutaciones fallan las pruebas. Recorrido en Chrome (lista de Operaciones y
  panel) con la API simulada.

### ⚠️ `status: "blocked"` en `automation-status` — nota 2026-12-24 (backend en producción; front 2026-12-25, commit `09ec640`; NO verificado por curl)

Motivo: soporte del 24-dic (reserva 356, Victor Hugo, Casa de Pinos). La TRA
programada de las 22:00 no salió porque faltaba el check-in, y la celda seguía
en blanco («todavía no corre»): el despachador saltaba en silencio.

- **Cuándo**: una programada (hora del día o check-out físico) que ya debía
  salir y algo la frena.
- **Forma**: `status: "blocked"`; `lastError` = `checkin_not_completed` |
  `main_guest_checkin_not_completed` | `listing_inactive` | `property_inactive`;
  `lastErrorMessage` con el texto listo («1 de 10 huéspedes…»).
- Es **calculado**: sin `usageRecordId` ni `lastRunAt`, `canRedispatch: false`.
  Se quita solo cuando se completa lo que falta, y ahí sale sola.
- `guests[]`: las filas sin registro «vienen igual»; `skipped` se mantiene.
  ⚠️ Ambiguo si una fila de huésped puede llegar en `blocked`: el front acepta
  las dos cosas.
- `canDispatch` y `dispatchBlockedMessage` no cambian.
- ❌ **Lo que rompía** (antes del arreglo): `normalizeStatusItem` dejaba pasar
  cualquier `status`, `STATUS_META["blocked"]` era `undefined` y `meta.tone`
  lanzaba `TypeError`: el panel de automatizaciones de la reserva se caía.

**Cómo quedó en el front (2026-12-25):**
- `AutomationLiveStatus` incluye `blocked`. `normalizeStatusItem` y
  `readAutomationGuests` solo aceptan estados conocidos (`LIVE_STATUSES`); uno
  nuevo se lee como `not_started`, nunca tumba el panel.
- `AutomationStatusItem.lastErrorMessage` (camelCase o snake_case, recortado,
  vacío → `null`). Manda sobre `errorMessage(lastError)` también en `failed`.
- Panel: pastilla «Bloqueada» (`danger`) y aviso con
  `lastErrorMessage ?? errorMessage(lastError)`, también en las por huésped.
  Sin Reintentar. Una fila de huésped `blocked` muestra «Bloqueada» y su
  porqué. Los 4 códigos tienen respaldo en `ERROR_CODE_LABELS`.
- Celda de Operaciones: `blocked` = rojo (`failed`), resumen «bloqueada»,
  línea «Bloqueada: <porqué>», sin hora. En SIRE por huésped el `blocked` de la
  fila manda sobre los huéspedes, aunque en `guests[]` solo vengan `skipped`
  (en «solo extranjeros» los desconocidos no vienen).
- Pruebas: `automation-identity-status.test.ts`,
  `AutomationStatusItem.perGuest.test.tsx`, `automation-cells.test.ts`;
  14/14 mutaciones fallan las pruebas. Chrome (1366 y 390 px) con la API
  simulada: lista, detalle de la celda y panel.

### ✅ Propiedad importada inactiva + envío masivo de links pendientes — contrato 2026-11-28 (front 2026-11-30)

*(Plan de backend `20261128_onboarding-propiedad-importada-inactiva.md`. Motivo:
una importación de KunasPMS envió 17 links 3 s después de aparecer la propiedad.)*

- Una propiedad **nueva** importada (Kunas/Calry) nace con `statusRecord` 7 y
  alojamientos inactivos, y SOLO con los dos slots de identidad vacíos
  (`statusProviderId: 10`, sin proveedor). Ya NO se crean firma, TTLock, PDF,
  TRA ni SIRE: el PM los crea (`POST /property-automations`, permitido desde
  2026-11-30, §1). Las reservas se siguen importando pero no se operan.
- ✅ `linkDeliveryConfigured` (bool) en `PropertyResource` index y show
  (verificado 2026-11-30: llega `true` en las 15 propiedades existentes).
  `false` = importada sin «Check-in Link Delivery» activa → **no sale ningún
  link, ni email**. El front solo actúa con un `false` explícito
  (`readLinkDeliveryConfigured`; ausente = `null` = comportamiento histórico).
- ✅ `GET /properties/{uuid}/pending-checkin-links` → `200 {data: {pending,
  reachable, unreachable, linkDeliveryConfigured}}` (verificado: una propiedad
  con 3/3/0). Con la propiedad inactiva → ✅ **422 `code: PROPERTY_INACTIVE`**,
  `message` «La propiedad está inactiva. Actívala antes de enviar los links de
  check-in pendientes.» (es, verificado).
- ⚠️ `POST /properties/{uuid}/send-pending-checkin-links` → 202 `{message,
  data: {dispatched, unreachable}}`, idempotente; NO probado (enviaría links
  reales y puede cobrar). 422 `PROPERTY_INACTIVE` / `LINK_DELIVERY_NOT_CONFIGURED`;
  403 al staff (solo el dueño).
- ⚠️ `POST /reservations/{uuid}/send-checkin-link` también puede responder 422
  `LINK_DELIVERY_NOT_CONFIGURED` (no reproducido: no hay propiedad en `false`).

**Cómo quedó en el front:**
- `lib/pending-checkin-links.ts`: lectores (`readLinkDeliveryConfigured`,
  `readPendingCheckinLinks` → `null` sin las tres cifras enteras,
  `readPendingLinksDispatch`), `canSendPendingLinks` (reachable > 0 Y
  `linkDeliveryConfigured === true` del propio resumen) e
  `isLinkDeliveryNotConfigured` (por `code`).
- `resolveEffectiveChannels({..., linkDeliveryConfigured})`: con `false` y sin
  fila activa devuelve `[]`. `useCheckinLinkChannels` lee la propiedad
  (`getByUuid`; si falla, `null`) y expone `deliveryNotConfigured`; el diálogo de
  reenvío lo avisa con atajo y deshabilita «Enviar».
- `PendingCheckinLinks.tsx`: tarjeta en Automatizaciones (con confirmación) y
  diálogo tras activar. ⚠️ Trampa: el de la lista vive en `PropertiesList`, NO
  en `PropertyCard`, porque la tarjeta lleva el estado en su `key` y se remonta
  al activarse (el diálogo se perdía; detectado por revisión, fijado en
  `PropertiesList.test.tsx`). Tras un 202 el botón se oculta mientras las cifras
  sigan iguales (la cola aún no se refleja; evita un segundo envío cobrado).
  `linkDeliveryConfigured` ausente en el resumen ≠ `false`: no se ofrece el
  envío, pero tampoco se afirma que falte configurarlo. Desde Detalles,
  «Configurar envío» recarga la ficha entera (los datos del formulario quedan
  viejos tras guardar en el sitio). Solo para
  `user.isAccountOwner` (se interpretó «dueño de la propiedad» = dueño de la
  cuenta); un 403 igual se explica. Tarifas por canal, nunca un total.
- `CheckinLinkDeliveryCard deliveryRequired`: «Sin configurar», aviso y botón
  «Activar envío» que guarda «solo email» sin tocar casillas.
- Avisos con atajo en la tarjeta de la propiedad y en la ficha. ⚠️ Trampa: la
  ficha recibe `apiResponseToFormData(...)`, que DESCARTA campos que no son del
  formulario; `[id]/page.tsx` agrega `linkDeliveryConfigured` a mano (fijado por
  `page.test.tsx`).

### ⚠️ Identificadores externos de PMS (`external_identifiers`) — contrato reescrito por backend el 2026-08-23

*(del handoff de backend del 2026-08-24; ⚠️ no reverificado por curl — pero los
tests de backend están en verde y el cambio YA está en producción.)*

Aplica a `POST|PUT|PATCH /properties/{uuid}` y `/listings/{uuid}`:

1. **Cada fila de `pmsIdentifiers` trae `id` nuevo, y reenviarlo en el PATCH es
   OBLIGATORIO para editar esa fila.** Sin `id`, mismo `sourcePmsId` → **422
   `property_source_taken` / `listing_source_taken`** (el validador de unicidad
   solo excluye la fila cuyo `id` venga en el payload). Sin `id` con `sourcePmsId`
   distinto → 200, borra la fila vieja y crea una nueva (id nuevo). `id` obsoleto
   o de otro modelo → 422 en `externalIdentifiers.N.id`. ⇒ regla: **rehidratar el
   estado SIEMPRE desde la última respuesta del servidor** tras cada guardado.
2. **`externalPmsIds: []` ahora BORRA todas las filas** (antes era no-op). Clave
   omitida = no toca nada (vale igual para PUT). ⇒ el frontend solo puede enviar
   la clave cuando la sección se editó de verdad (dirty-gating), y `[]` tras
   borrar la última fila es el único uso legítimo (confirmación destructiva).
3. `sourcePmsId` inválido → 422 (`exists` contra catálogo categoría 12). No
   hardcodear ids: la categoría crece con cada PMS de Calry.
4. **Tres nombres para lo mismo** (deuda #1 declarada, sin resolver): se ENVÍA
   `externalPmsIds`, se RECIBE `pmsIdentifiers`, los ERRORES llegan como
   `externalIdentifiers.N.campo`. Mensajes ya localizados por `X-Locale` (en/es;
   pt cae a fallback) — mostrarlos tal cual. `duplicate_source` = dos filas con
   el mismo PMS en el propio payload (máx. una por PMS).
5. Filtros nuevos aditivos en `GET /properties`, `GET /listings` y
   `GET /properties/{uuid}/listings`: `externalId[eq|has|neq]`,
   `sourcePmsId[eq|neq]`; combinados exigen la MISMA fila (whereHas único);
   `neq` = "ninguno de mis identificadores" (whereDoesntHave). Tenant-scoping
   se aplica antes: filtrar por el id de otro cliente da lista vacía.
6. Chocar con el identificador de OTRO cliente guarda con 200 y solo levanta un
   `ClientRiskFlag` interno — **invisible en la API**, no mostrar nada.

**✅ Corregido en frontend el 2026-08-26** (pendiente de deploy): `ExternalPmsId`
ganó `id?`, `normalizeExternalPmsIds` lo conserva y `toExternalPmsIdsPayload` lo
reenvía (filas nuevas sin él); la clave `externalPmsIds` viaja SOLO con edición
real — PropertyForm por `formState.dirtyFields`, diálogo de unidades por
`sameExternalPmsIds(snapshot, actual)`; quitar la última fila muestra aviso
destructivo antes de guardar; tras cada guardado se rehidrata desde la
respuesta con `readExternalPmsIds` (que distingue `[]` afirmado de clave
ausente → `null`); y los 422 `externalIdentifiers.N.campo` se atribuyen a la
fila real vía `readExternalIdentifierServerErrors` en ambos formularios. Todo
lo derivable vive en `lib/external-pms-ids.ts` (19 tests). Ya estaba resuelto:
select desde `catalogService.getPmsSources()` (categoría 12) y dedupe cliente.

### ✅ Catálogo `status_reservation` (categoría 7) — hay DOS estados que el front no mapea

✅ **Verificado por curl el 2026-10-09** (app token, endpoint público):

```bash
curl -s "$API/catalogs?catalogCategoryId[eq]=7" -H "X-Locale: es" -H "Authorization: Bearer $APP_TOKEN"
# 27 Confirmada · 28 En Progreso · 29 Cancelada · 30 Finalizada · 108 Eliminada
# 109 Desconocido · 859 Abandonada · 860 Incompleta
```

❌ `RESERVATION_STATUS_BY_ID` (`reservations-service.ts`) solo conoce 27, 28, 29,
30, 108 y 109. **859 y 860 caen al respaldo `UNKNOWN`** y la lista los pinta con
el «?» de «Desconocido» — el reporte de Ricardo del 2026-10-09 («en varias vi
desconocido»). Antes de unificar el normalizador (commit `8443b8d`), el listado
ponía `CONFIRMED` por defecto a todo lo que no reconocía: estas reservas salían
como Confirmadas, que era peor (mentía). Ningún documento del backend describe
859/860 ni qué los dispara (¿un job que marca reservas sin check-in tras la
llegada?). ⚠️ Pendiente: confirmar con backend el significado y si `checkinAllowed`
los excluye (hoy solo 27 y 28 habilitan automatizaciones).

**Corregido en front 2026-10-09:** 859 → `ABANDONED` («Abandonada») y 860 →
`INCOMPLETE` («Incompleta»), con icono propio, por id y por nombre. Para
cualquier estado futuro que el front no mapee, la lista y el panel muestran el
NOMBRE que manda el backend (`readReservationStatusLabel`, español de
`statusReservation.name` en objeto, JSON o texto) en vez de «Desconocido»;
sin nombre pero con id desconocido, «Estado no reconocido (ID N)»; sin estado,
la etiqueta por defecto (el 109 es «Desconocido» de verdad). **Revisión tras
auditoría:** 859 y 860 SÍ bloquean las acciones sobre el huésped (enviar o
copiar el link, escribirle): no sabemos si son terminales, pero el portal solo
admite check-in con 27 y 28 (`checkinAllowed`), y un WhatsApp enviado acá se
cobra para llevar a «check-in no disponible». ⚠️ Sin confirmar: que las filas
reportadas («Test Kunas», «Test User») tengan 859/860 — es la causa más
probable; falta verlo en `GET /reservations`. Preguntas abiertas a backend: qué
proceso y condición temporal asigna cada uno, si Abandonada es terminal, si
Incompleta puede retomarse, si permiten reenviar el link y si activan
automatizaciones. La lista se relee al volver a la pestaña, como mucho una
vez por minuto. **2026-11-05:** `list()` ya NO pide el semáforo
(`GET /reservations/{uuid}/automation-status`) de cada reserva: salían N de
golpe, también para el Tablero, que no lo usa. Operaciones lo pide por fila
visible con `useAutomationStatusLoader` (6 a la vez, lo visible primero, el
resto de fondo); `Reservation.automationStatus === undefined` significa
«cargando», no «sin automatizaciones».
**2026-11-05 (2):** un FALLO de `automation-status` ya no se convierte en
`[]` («—», no configurada): `loadAutomationStatus` lo lanza, la fila queda
con `automationStatusFailed` y se pinta «No disponible» con reintento por
fila. ⚠️ Sin verificar por curl: qué responde `automation-status` para una
reserva sin alojamiento o con el alojamiento borrado (¿`[]` o 4xx?). Si es
4xx, esas filas dirán «No disponible» siempre; en ese caso, tratar ESE
status concreto como «sin automatizaciones» en el servicio, nunca con un
catch genérico.

### ✅ Catálogo `property_type` — los ids NO son 100/101/102 = Casa/Hotel/Apartamento

✅ **Verificado por curl el 2026-10-06** (app token, endpoint público):

```bash
curl -s "$API/catalogs?status[eq]=ACT&catalogCategoryName[eq]=property_type" -H "Authorization: Bearer $APP_TOKEN"
# sin X-Locale: 102 Hotel · 103 Apartment · 104 Condominium · 105 Studio · 106 House
# con X-Locale: es (lo que manda CatalogService): Hotel · Apartamento · Condominio · Estudio · Casa
```
Sin `uuid` en las filas (claves: `id, name, name_translations, order,
parameters, status, catalogCategoryId`), así que el `String(item.uuid || item.id)`
de `fetchCatalog` usa el id y el cruce con `propertyTypeId` funciona.
❌ Corregido el 2026-10-06: acá se dijo que los nombres llegaban en inglés; eso
pasaba solo con el curl sin `X-Locale`. La app los recibe en español.

❌ El front asumía 100 = Casa, 101 = Hotel, 102 = Apartamento (switch en
`PropertyCard`, opciones de respaldo del formulario, `extra.type` derivado de
`=== 101`) y **completaba un tipo ausente con `102`**. Como 102 es Hotel, toda
propiedad sin tipo salía «HOTEL» — el reporte del 2026-10-06 sobre las
importadas de Kunas — y al editarla el PUT guardaba Hotel.

**Corregido 2026-10-06:** `lib/property-type.ts` (`readPropertyTypeId`:
`propertyType.id` → `propertyTypeId` → `property_type_id` →
`extra.propertyTypeId`, entero > 0, si no `null`; ignora el `extra.type` de
texto). Sin tipo: la tarjeta dice «Sin tipo», el formulario queda vacío y la
validación obliga a elegir (nunca se guarda un tipo inventado). La etiqueta sale
SOLO del catálogo; mientras carga no se muestra ninguna.

⚠️ **Sin verificar (falta token de PM): qué `propertyTypeId` trae una propiedad
importada de Kunas.** Si llega `null`, el arreglo del front resuelve el reporte
(dirá «Sin tipo»). Si el import la crea con 102, el front muestra la verdad del
dato y el arreglo es de backend (mapear el tipo de Kunas o dejarlo nulo):
`curl -s "$API/properties" "${H[@]}" | jq '.data[] | {name, propertyTypeId, propertyType, pmsIdentifiers}'`

Auditoría 2026-10-06: `fetchCatalog` nunca rechaza (un fallo devuelve `[]`),
así que `usePropertyTypeLabel` trata un catálogo vacío como fallo y NO lo guarda
(antes quedaba vacío toda la sesión). El selector del formulario muestra
«Cargando tipos…» mientras `isLoadingCatalogs`, y «No se pudo cargar…» solo con
la carga terminada y vacía. **El incidente de Kunas sigue abierto** hasta ver el
payload real con el curl de arriba.

✅ **Verificado en vivo el 2026-12-14 (GET con sesión de agente HIT, nada
escrito): el import de KunasPMS crea las propiedades como Hotel. El arreglo es
del backend.**
- «Casa Veranera Guatapé», importada el 2026-12-11, llega con `propertyType:
  {id: 102, name: "Hotel"}`. El front muestra el dato tal cual.
- De las 46 propiedades con `pmsIdentifiers[].sourcePmsId === 134` (Kunas),
  34 son Hotel. Entre ellas están «Casa Roma», « Villa Vacacional en San Luis»,
  «Cabañas en Santiago de Tolú» y varios «Loft». Las demás son Casa o
  Apartamento, probablemente porque alguien las editó después.
  ⇒ El import pone 102 por defecto en vez de mapear el tipo de Kunas o dejarlo
  `null`. Con `null`, el front ya diría «Sin tipo» y obligaría a elegir uno.
- **Fotos:** viven en `extra.picturesUrl` (la portada es la primera) y el
  alojamiento trae `thumbnailUrl`. Esta propiedad llegó con `picturesUrl: []`
  y un `thumbnailUrl` vacío en su único alojamiento. Otras 7 de Kunas tampoco
  tienen fotos, mientras la mayoría trae entre 1 y 147. Desde el front no se
  puede saber si Kunas no tiene fotos de esa propiedad o si el import falló. Hay
  que preguntarle al backend.
- Para repetirlo: dentro de la página, `fetch('/api/guest/properties?page=N')`
  recorriendo `meta.last_page` y filtrando por `sourcePmsId === 134`.
- ✅ **`GET /properties` pagina en el servidor** (`{data, meta: {last_page}}`):
  51 propiedades llegaron en 4 páginas. `propertiesService.list()` leía solo la
  primera, así que el formulario de reservas no veía las demás. «Editar
  reserva» abría con «Propiedad» vacía y «Nueva reserva» no las ofrecía. Desde
  el 2026-12-14 recorre todas las páginas, y si una falla, falla la carga
  entera (`properties-service.list.test.ts`).
  - El 2026-12-16 apareció el mismo error en las rutas BFF que alimentan la
    pantalla de Propiedades: `/api/bff/properties`, `properties-with-listings`
    y `/api/bff/properties/{uuid}/listings`. Ahora las tres usan
    `serverFetchAllPages` (`lib/server-api.ts`), que hace una sola petición si
    la respuesta no trae `meta`.
  - ⚠️ No está verificado si `/properties/{uuid}/listings` pagina. Un edificio
    con una habitación por alojamiento (contrato 2026-12-07) puede pasar de 15.
    `listingsService.listByProperty` (cliente) sigue leyendo una sola página.

### ❌ `extra.currency` de un Listing NO persiste — el backend la descarta en silencio

✅ **Verificado por curl el 2026-09-03** (cuenta de prueba, propiedad y listing
creados y borrados en la misma sesión):

```bash
POST /listings  {"extra":{"currency":"USD","startPrice":150,...}}  → 201
# extra devuelto: {bedRoom, bathRoom, maxOccupancy, startPrice, amenities} — SIN currency
PUT  /listings/{uuid}  {"currency":"USD","extra":{"currency":"USD"}}  → 200
GET  /listings/{uuid}  → extra sin currency, currency top-level ausente
```

Ni `extra.currency` ni un `currency` top-level sobreviven: el backend tiene una
whitelist de claves de `extra` (conserva `startPrice`, `maxOccupancy`,
`bedRoom`, `bathRoom`, agrega `amenities`) y descarta el resto **con 200/201**.
Mismo patrón que `internal_name` en el extra de Propiedades.

**Qué rompe**: el selector de Moneda del formulario de unidades es una ilusión
— el PM elige USD, la pantalla lo muestra "guardado" (la rehidratación cae al
estado local: `apiData.extra?.currency || unitForm.extra.currency`), pero el
servidor no tiene ninguna moneda. Por eso el prefill de moneda del diálogo de
Nueva Reserva (que SÍ está bien escrito y desplegado: `handleListingChange` lee
`extra.currency` del `GET /listings/{uuid}`) nunca encuentra nada y cae al
default COP. Reporte de Didier del 2026-09-03: "el anuncio fue creado en USD y
la reserva sale en COP".

**El fix es de backend** (persistir la moneda del listing); en el front no hay
nada que inventar — cuando la clave llegue, el prefill existente la usa solo.

### ⚠️ `extra.amenities` de Listings: se ESCRIBE con ids, se LEE con objetos

*(Reporte de backend del 2026-09-06, con el PUT real en el log de producción.)*

El backend espera **`amenities: [46, 47, 52]`** (array de IDs) al crear/editar
un listing, pero el GET los devuelve **enriquecidos**: `[{id: 46, name:
"WiFi"}, …]`. Round-trip asimétrico: re-enviar lo leído tal cual manda objetos
y dispara el warning del backend. Además el backend AGREGA `amenities: []` al
extra aunque nunca se haya mandado (observado en el curl del 2026-09-03 del
caso currency), así que `raw.extra?.amenities === undefined` NO sirve como
señal de "el PM nunca configuró amenities propias".

Regla: normalizar a ids en la frontera del payload, siempre.

### ❌ `internal_name` NO existe a nivel Propiedad — solo Listings

Confirmado por el dueño del backend (2026-08-18): *«El campo `internal_name` solo
lo manejamos para Listings… no aplica para Properties»*. El síntoma que lo
destapó: el `extra` de la propiedad **no persiste** el nombre interno — se
mandaba y se perdía en silencio.

El frontend tenía el campo «Nombre Interno (ID)» en el formulario de propiedad,
mapeado a `external_id` y escrito en `extra.internal_name` al guardar. Se quitó
entero (vista, esquema zod, payload y lectura de la respuesta).

**No confundir con los dos que sí existen** y que quedan intactos:

- `Listing.internal_name` — el nombre/número interno de la unidad. **Máx 15
  caracteres**, es el límite más estrecho y menos evidente del formulario.
- `Property.externalPmsIds[]` — los identificadores del PMS
  (`{sourcePmsId, externalId}`). Son otra cosa: hubo un bug por rellenar el
  nombre interno vacío con el id del PMS, que así se convertía en silencio en el
  nombre interno de la propiedad.

### ⚠️ Los slots NO traen la configuración de ejecución

✅ **Verificado el 2026-08-13**: `default_setup.slots[].parameters` trae
**únicamente claves de credenciales** — `{rnt, token}`, `{recipients}`,
`{username, password, client_id, client_secret, locks}`,
`{document_type, document_number, password, company_code}`. En **toda** la
respuesta de `/providers?country=CO` no aparece ni un `triggerTypes`, ni un
`triggerConfig`, ni un `guest_filter`:

```bash
curl -s "$API/providers?country=CO" "${H[@]}" \
  | jq '[.. | objects | select(has("triggerTypes") or has("guest_filter"))] | length'   # → 0
```

**Consecuencia**: sembrar copiando literalmente `slot.parameters` crea filas sin
disparador. El PM carga credenciales, activa, y el despachador la salta en el
**gate 4** — en silencio, sin registro de uso ni error. Es el peor modo de
fallo del sistema.

Antes de implementar el seed por país hay que confirmar con backend **si los
slots van a incluir los triggers operativos** (y el `guest_filter: foreign_only`
de SIRE). No inventar un mapa de triggers en el frontend.

### ⚠️ El `provider` sideloaded trae credenciales

Hallazgo del backend, **abierto y priorizado**: cuando una automation viene con
su provider cargado, se serializa el modelo `Provider` **completo**, incluidos
sus `parameters` — donde TuFirma y Stripe Card On File guardan tokens y llaves.
Ocurre en la respuesta de `POST /properties` y en **todo** el CRUD de
automations.

**Regla mientras tanto: no loguear ni cachear el objeto `provider` completo.**
Identificar por `providerSlug` / `providerId`. Ya se eliminó por esto el
`console.log` de la respuesta cruda en `propertiesService.getByUuid()`.

---

## 2. Contrato y firma

### Se llama «Contrato», NO «Firma Digital»

✅ **Regla de producto, respaldada por la spec del backend** (`RICARDO_API_CONTRACTS.md`
§8.1.5): *«"Firma Digital" deja de ser un nodo independiente: la firma es
atributo del contrato»*. La automatización agrupa **el contrato completo** —qué
documento se envía, por qué canal y quién lo firma—, así que nombrarla por uno
solo de sus atributos hacía leer la tarjeta como si ahí se eligiera el firmante,
que es justamente el error que la regla de abajo prohíbe.

**Un solo lugar decide el nombre**: `title` en
`features/properties/data/automation-definitions.ts` (`id: "digital-contract"`).
De ahí lo leen **las dos** pantallas donde aparece — la tarjeta de
Automatizaciones de una propiedad y el panel de automatizaciones de una reserva,
vía `TITLE_BY_DEFINITION_ID` / `AUTOMATION_TITLE_OVERRIDES` en
`reservations/components/automations/automation-status-meta.ts`. Cambiarlo en un
solo sitio alcanza; escribir el texto a mano en una pantalla las hace divergir.

**Lo que NO se renombra, porque es otra cosa:**

| Sigue diciendo «firma» | Por qué |
|---|---|
| `SignaturePad.tsx` («Firma Digital») | Es el canvas donde el huésped **dibuja su firma**. No firma un contrato ahí: firma. |
| Textos de `ContractScreen` / `SuccessScreen` | Describen el **acto o el resultado** de firmar («la firma fue rechazada»), no la automatización. |
| `"TuFirma Digital"` | Es el **nombre del proveedor** que manda el backend (`provider.name`), no copy nuestro. |
| `automationName: "Firma Digital"` en fixtures | Es el dato **del backend**, que sigue mandando su propio nombre. Cambiarlo haría que el fixture mienta. |

⚠️ El `id` de la definición sigue siendo **`digital-contract`** y el
`automationName` del backend sigue siendo el suyo: son **llaves de cruce**, no
texto de producto. Renombrar el `id` rompería
`DEFINITION_ID_BY_AUTOMATION_NAME`, que es lo único que une el nombre que manda
`/automation-status` con la definición del front.

✅ El semáforo de la reserva clasifica con `CONTRACT_NAME_RE = /firma|contrato|signature/i`
(`reservations-service.ts`), así que **tolera los dos nombres** — el rename del
front no lo rompe, y tampoco lo rompería que el backend renombre su lado.

### ⚠️ Contratos por canal: claves reales, `contractRouting` y contrato por unidad — contrato 2026-10-19 (backend implementado y probado según el plan `20261019_contratos-por-canal-claves-y-claridad.md`; front implementado PARCIALMENTE 2026-10-23; NO verificado por curl)

**✅ Causa de las claves 0, 1, 2 (reporte de Didier, 2026-10-18).** La
hipótesis de entonces («el backend reindexa al persistir») era ❌ **falsa**: el
backend guardaba bien (`{"22": …, "135": …}`) y la falla estaba **solo al
responder**. Laravel convierte en lista cualquier objeto anidado con todas sus
claves numéricas, así que `configure`, los `GET` y los listados devolvían
`[{…}, {…}]`. Con `all_sources` la clave es `"all"` y nunca fallaba.
- No hay datos que corregir: producción tiene sus 3 automations por canal con
  ids reales (16, 103 y 174).
- La firma del check-in siempre leyó los ids reales: los huéspedes sí firmaron.
- Desde el deploy, `by_source` vuelve a ser **objeto** en todas las respuestas:
  `configure`, `GET /property-automations/{uuid}`,
  `GET /properties/{uuid}/automations`, `GET /property-automations`,
  `POST /properties` (embebidas) y `listing-automation-overrides`.

**✅ Merge o replace (pregunta abierta desde 2026-08-21, §5):**
`PATCH …/configure` reemplaza **cada clave de primer nivel que se envía**, así
que `by_source` se reemplaza completo y lo no enviado se conserva.
`PATCH /property-automations/{uuid}` reemplaza `parameters` entero.

**Canales con `slug`.** `GET /reservation-sources` trae `slug` en cada canal
(`direct`, `airbnb`, `booking`, `vrbo`, `expedia`, …). En los documentos,
`source` pasa a ser `{id, name, slug}`. El backend no sirve imágenes: el logo
lo pone el front por `slug` (`ReservationSourceIdentity`, con `simple-icons`;
Vrbo, Despegar y Agoda no están ahí y usan una marca propia). Mientras un
backend no mande `slug`, se usa un respaldo por id de producción.

**`contractRouting`** viene solo en la automation de firma (la de
`provider.parameters.signature`), en `configure` y en los `GET` de automations.
Los textos llegan en el idioma de `X-Locale`:

```json
"contractRouting": {
  "mode": "per_source", "modeLabel": "Un contrato distinto por canal",
  "channels": [{
    "key": "21",
    "channel": { "id": 21, "slug": "direct", "name": "Directo" },
    "contractType": "agreement_and_guarantee", "contractTypeLabel": "Contrato de alquiler y garantía",
    "provider": { "slug": "tufirma", "name": "TuFirma Digital", "label": "Firma digital (TuFirma)", "signsInPortal": false },
    "document": { "uuid": "…", "updatedAt": "2026-10-19 21:11:50" },
    "status": "ready", "statusLabel": "Listo",
    "summary": "Directo · Contrato de alquiler y garantía · Firma digital (TuFirma)"
  }],
  "needsAttention": false
}
```

- `channels` viene en el orden del catálogo. Con `all_sources` hay un solo
  canal: `{"key": "all", "channel": {"id": null, "slug": "all", "name": "Todos los canales"}}`.
- `document` es `null` si el canal no necesita texto (solo garantía) o si falta.
- `status`: `ready` · `missing_document` (los huéspedes completan sin contrato;
  si el backend sabe quién borró el texto, el `statusLabel` lo dice) ·
  `unknown_channel` (clave que no es canal; ya no debería existir) ·
  `provider_unavailable` (el método no firma ese tipo de contrato).
- `needsAttention` = algún canal no está `ready`.

**Contrato por unidad.** Apagar el contrato en una unidad **ahora sí tiene
efecto**. Antes el check-in lo ignoraba y se firmaba y cobraba igual. Ahora el
portal no muestra el paso (`contract.signingProvider = null`), no se despacha,
no se cobra y no se envía nada. Una unidad puede tener su propio ruteo
(`contract_mode` + `by_source` en `parameters` del override, mismas reglas).
Mandar los dos en `null` vuelve a heredar. El `contractRouting` del override
trae además `disabled: true` (sin canales) o
`routingSource: "listing" | "property"`.

**Un solo texto para todos los canales, aunque cada canal firme distinto.**
El texto con `reservationSourceId: null` sirve a todos los canales también con
`contract_mode: "per_source"`. El 422 `mode_mismatch_per_source` ya no
existe, y ya no hace falta convertir el texto general en el de un canal al
pasar a por canal. Lo que **sigue sin poderse** es tener el texto general y
textos propios de algunos canales a la vez; eso queda para después.

**422.** Vienen redactados para el PM y nombran el canal («Airbnb ya tiene un
contrato activo…», «Falta el texto del contrato para: Booking.com…»). Hay 422
nuevos:
- `PATCH`/`POST /property-automations` ahora validan `by_source`.
- `configure` valida `by_source` también al desactivar, si cambia.
- `POST …/documents/{uuid}/restore` rechaza un contrato si el canal ya tiene
  otro activo o si mezclaría modos.

Borrar el contrato de un canal y volver a crearlo ya **no** da «duplicado».

**Pendiente, con documentos que NO tenemos.** Según el plan hay dos
actualizaciones del 2026-10-20, en `20261020_frontend-texto-contrato-por-unidad.md`:
- el override de una unidad puede cambiar también el **texto**;
- un cambio de textos de la propiedad que pise lo de una unidad responde 422
  con `errors.confirmUnitOverrides` y espera confirmación.

No implementadas: pedir el documento antes de tocarlo.

**Cómo quedó en el front (2026-10-23):**
- **Lectura de `contractRouting`.** `readContractRouting` en
  `types/contract-routing.ts` lo lee como `unknown`. Un `status` desconocido
  cuenta como «requiere atención» (falla cerrado). `automation-service` lo
  normaliza en la automation y en el override.
- **Tarjeta de Contrato** (`AutomationCard`). Pinta desde `contractRouting`:
  logo y nombre del canal, `contractTypeLabel · provider.label`, un ícono por
  estado y un aviso con los `statusLabel` que no están `ready`. Sin
  `contractRouting` (backend anterior) sigue el `by_source` crudo.
- **Bloqueo de edición** (`ContractRoutingSection`). Se dispara SOLO si
  `by_source` llega como lista (`bySourceArrivedAsList`). Así quitarlo no
  depende del orden de los deploys. Una clave de objeto que no es canal ya no
  bloquea la edición, pero tampoco se borra sola. El payload nunca la reenvía
  (`routingForMode` con el catálogo) y `by_source` se reemplaza completo, así
  que cualquier guardado la borraría de rebote. Por eso el guardado queda
  deshabilitado hasta que el PM pulse «Quitar configuración desconocida»
  (auditoría 2026-10-23). En cada canal, si el servidor dice que no está
  `ready`, se muestra su `statusLabel`.
- **422.** `validationMessages()` (`lib/notify-error.ts`) muestra todos los
  mensajes de `errors`, tal cual, en Documentos y en el modal de documento.
  A diferencia de `normalizeApiError`, no descarta el error que coincide con
  `message`.
- **Tarjeta y `summary`.** No se usa `summary` entero porque empieza con el
  nombre del canal, que ya está junto al logo. Se usan
  `contractTypeLabel · provider.label`, también del backend, y `summary` como
  respaldo.
- **Unidad.** `digital-contract` tiene `supportsListingStatusOverride`. El modal
  dice «Los huéspedes de esta unidad no firmarán contrato.». Al cambiar el
  estado de un contrato **no se manda `parameters`**, porque `null` borraría el
  ruteo propio de la unidad. El panel marca «Contrato propio de la unidad».
- **✅ Implementado el 2026-10-23** (ver la sección del contrato 2026-10-20). Lo
  que sigue queda como historia: **el front rechazaba una configuración que el
  backend ya acepta.** Con `per_source` y un único texto
  general (`reservationSourceId: null`):
  - cada canal sale «Incompleto»;
  - `findLockstepGaps` exige un texto por canal y bloquea el guardado;
  - al guardar, `planDocumentSync` convierte el texto general en el de un canal.

  Falta decidir cómo lo elige el PM (p. ej. «mismo texto para todos» / «uno
  por canal»).
- **✅ Implementado el 2026-10-23** (ver la sección del contrato 2026-10-20).
  Historia: **`errors.confirmUnitOverrides`** no tenía referencias en `src`. Hoy el PM ve el mensaje del 422, pero no puede confirmar y seguir.
  Además, el guardado sincroniza documentos con varias peticiones antes de
  `configure`. Si una pide confirmación después de que otra ya corrió, queda un
  estado parcial: `handleSave` lo reconcilia releyendo el servidor, pero no lo
  revierte. Requiere `20261020_frontend-texto-contrato-por-unidad.md`. No
  inventar el payload. Desplegar sin esto solo es seguro mientras ninguna
  unidad tenga texto propio en producción.

Confirmar con token de PM:
- `curl -s "$API/properties/{uuid}/automations?includeProvider=true" "${H[@]}" | jq '.data[] | select(.contractRouting) | {by: (.parameters.by_source|type), cr: .contractRouting}'`
  debe dar `"object"` y los canales con nombre.
- `curl -s "$API/reservation-sources" "${H[@]}" | jq '[.data[] | {id, slug}]'`

### ⚠️ Texto del contrato por unidad y confirmación `confirmUnitOverrides` — contrato 2026-10-20 (backend implementado y probado según los planes `20261020_texto-contrato-por-unidad.md` y `20261020_aviso-reemplazo-textos-unidad.md`; front implementado 2026-10-23; NO verificado por curl ni en staging)

**Texto por unidad.** Una unidad puede tener su propio texto de contrato (tipo
92), que reemplaza al de la propiedad **solo en esa unidad**.
- **Solo aplica con su override de contrato ACTIVO** (`statusRecordId: 6`). Sin
  override, o con el contrato apagado, no aplica.
- **Sigue el modo de los TEXTOS de la propiedad.** Si la propiedad tiene texto
  general, la unidad reemplaza ese (sin canal). Si tiene textos por canal, la
  unidad reemplaza el de cada canal que elija, y el resto lo hereda.
- **Firma para todos los canales** exige el texto general.

**API.**
- **Crear:** `POST /properties/{p}/documents` con `listingUuid` (+
  `reservationSourceId` solo en modo por canal). `PATCH` ignora `listingUuid`.
- **Leer:**
  - Todos los `GET` traen `listingUuid` (`null` = de la propiedad).
  - `GET /properties/{p}/documents` **sin filtro devuelve solo los de la
    propiedad**.
  - Para los de una unidad: `?listingUuid[eq]={uuid}`.
- **Editar, borrar, restaurar:** igual que los de la propiedad.

**422 al crear** (mensajes para el PM, mostrarlos tal cual):
- `listingUuid`: la unidad no es de la propiedad, el documento no es tipo 92, o
  la propiedad no tiene texto todavía.
- `reservationSourceId`:
  - el canal no sigue el modo de la propiedad;
  - la unidad ya tiene texto para ese canal (o el general);
  - hay un texto viejo del otro modo (`listing_has_stale_text`).

**`contractRouting` del override** (`GET /listings/{uuid}/automation-overrides`):
- `channels[].document.uuid` es el texto que la unidad **realmente firma**.
- `replacedTexts: [{uuid, channel:{id,slug,name}}]` son los textos propios que
  ya no aplican porque la propiedad cambió de modo. Se conservan, y vuelven a
  aplicar si la propiedad vuelve al modo anterior.
- `replacedTextsLabel` es el aviso redactado, con quién y cuándo.
- `needsAttention` también es `true` con `replacedTexts`.
- Con el contrato apagado: `replacedTexts: []` y `replacedTextsLabel: null`.

**Portal:** `documents[]` y `contract/preview` ya devuelven el texto de la
unidad. El front no cambia: firma con `contract/preview` → `agreement.uuid`
(`ContractScreen`, `resolveContractDocument`).

**`confirmUnitOverrides`.** Solo para textos tipo 92 **de la propiedad**, y solo
si hay unidades afectadas. Una unidad está afectada si su texto propio deja de
aplicar, o si su firma propia queda sin texto en algún canal. Cuando eso pasa,
el backend **no aplica el cambio** y responde 422:
- `errors.confirmUnitOverrides`: la primera frase es la introducción; después,
  una por unidad y por efecto.
- `meta.affectedUnits[]`: `{listingUuid, listingName, replacedTexts,
  channelsLeftWithoutText}`. «Todos los canales» llega como
  `{id: null, slug: "all"}`.

Lo disparan:
- `PATCH`: convertir el texto general en uno de canal, o al revés; desactivar el
  último texto por canal.
- `POST`: el primer texto por canal cuando una unidad tiene texto general.
- `DELETE`: el último texto por canal.
- `restore`: restaurar un texto del otro modo.

Para continuar se reenvía **la misma petición**: con
`"confirmUnitOverrides": true` en el body (POST, PATCH, restore) o con
`?confirmUnitOverrides=1` en la URL (DELETE). Cancelar no deja nada que
deshacer: el backend no guardó. Según el backend, hoy ninguna propiedad de
producción tiene textos de unidad ni firmas propias.

**Cómo quedó en el front (2026-10-23):**
- **Errores de la API.** `ApiError.meta` y `toApiErrorResponse` conservan `meta`.
- **Lector del 422.** `lib/unit-overrides-confirmation.ts`:
  `readUnitOverridesConfirmation` reconoce el 422 por la clave
  `errors.confirmUnitOverrides` y lee `meta.affectedUnits` como `unknown`.
  `withUnitOverridesConfirmation` reenvía LA MISMA petición confirmada.
- **Servicio de documentos.** `propertyDocumentService.create`, `update` y
  `restore` llevan `confirmUnitOverrides` en el body; `remove` lo lleva como
  `?confirmUnitOverrides=1`. `list` acepta `listingUuid` (`listingUuid[eq]`).
- **Guardado de Documentos** (`ContractRoutingSection`):
  - Cada escritura de texto pasa por la confirmación y abre
    `UnitOverridesConfirmDialog`. La confirmación vale **por petición**: si
    otra del mismo guardado la vuelve a pedir, se vuelve a preguntar, porque
    puede afectar a otras unidades. Si ya hubo escrituras, el diálogo avisa
    que cancelar no las deshace.
  - Si el PM cancela antes de escribir nada, no se guarda nada y se conserva
    lo que estaba editando.
  - Si cancela después de alguna escritura, se relee el servidor y se le dice
    que los pasos anteriores quedaron guardados.
  - Al hidratar se filtran los textos de unidad (`isPropertyLevelDocument`).
- **✅ Texto general con firma por canal** (cierra el pendiente del
  2026-10-19 §2.4 bis):
  - `ContractTextMode` (`shared` / `per_channel`) en `contract-routing-sync`,
    con `detectTextMode`, `textKeyFor` y `requiredTextKeys`. `planDocumentSync`,
    `findLockstepGaps` e `isSaveConfirmed` lo reciben.
  - En «por canal», el PM elige entre «Mismo texto para todos los canales» y
    «Un texto por canal».
  - Pasar a firma por canal conserva el texto general (ya no lo convierte), así
    que no reemplaza los textos de las unidades sin necesidad.
- **Textos por unidad.** `UnitContractTexts` va en el modal del override de
  contrato, con el modal más ancho:
  - Las filas salen de `planUnitTexts` (`lib/unit-contract-texts.ts`):
    - con texto general en la propiedad, una sola fila;
    - con textos por canal, la unión de los canales con texto en la propiedad,
      los ya personalizados y los que la firma efectiva necesita con contrato
      de alquiler.
  - Cada fila guarda por su cuenta. Sin override, **se crea activo y sin
    parámetros antes del texto**, tanto al CREAR como al EDITAR. «Volver a
    heredar» borra el override pero conserva los textos; editar uno de esos sin
    reactivar el override diría «guardado» sin que se aplique (auditoría
    2026-10-23).
  - Los `replacedTexts` se muestran con `replacedTextsLabel` y un botón para
    borrarlos. Mientras existan, crear textos nuevos queda deshabilitado.
  - En una unidad sin guardar (borrador), o con el override inactivo, se
    explica por qué no se puede personalizar.
  - El panel de overrides marca «Textos propios sin aplicar · revisar».
  - `onOverrideChanged` (modal → `ListingOverridesPanel` / `PropertiesUnits`)
    mantiene el override al día sin cerrar el modal.
- **Ajustes de la auditoría del 2026-10-23:**
  - Crear la fila estructural de Contrato cuenta como escritura (`writesApplied`).
    Si el PM cancela una confirmación después, la pantalla reconcilia y avisa;
    antes decía «no se guardó nada» con la fila ya creada.
  - En `UnitContractTexts`, si la relectura falla después de escribir, la
    pantalla lo dice («El cambio se guardó, pero no pudimos actualizar esta
    vista») y ofrece «Volver a cargar». Antes solo quedaba en consola.
  - Cada fila dice qué texto **firma** la unidad (`describeRowSigning`, en
    `lib/unit-contract-texts.ts`):
    - Con `contractRouting`, `channels[].document` es la ÚNICA fuente.
      `document: null` (solo garantía, `missing_document`) nunca se rellena con
      un texto deducido.
    - Un canal fuera de la firma, un uuid que no se pudo cargar o canales con
      textos distintos se dicen como tales.
    - Solo un backend sin `contractRouting` deduce, y entonces dice «Usa…», no
      «Firma…».
    - Se muestran los `summary` y los `statusLabel` que no están `ready`.
  - «Ver texto» abre `DocumentPreviewModal` con `allowRealReservation={false}`.
    La lista de «Reserva real» es de toda la propiedad, o de todas si no
    coincide ninguna, y una reserva de otra unidad da 403.
  - Una escritura distingue tres resultados y se relee solo si algo pudo
    cambiar:
    - **Terminó:** se guardó.
    - **4xx:** no se aplicó, pero pudo quedar creado el override del paso
      anterior.
    - **Red o 5xx:** no se sabe si se aplicó.

    Si la relectura falla, el aviso dice cuál de los tres casos fue.
  - La relectura que no trae un override que debe existir cuenta como
    incompleta.

**Contexto del análisis previo a implementar (2026-10-23):**
- `ApiError` **descarta `meta`**. El constructor solo copia
  message/errors/errorType/failedFields/code. Hay que agregarlo.
- Detectar la confirmación por la **clave** `errors.confirmUnitOverrides`, nunca
  por el texto.
- El único que escribe textos tipo 92 de la propiedad es
  `ContractRoutingSection` (`PropertiesDocuments` los excluye). Su guardado son
  varias peticiones (updates → creates → deletes → `configure`), así que la
  confirmación puede llegar a mitad del plan.
- Nuestro `planDocumentSync` **convierte** el texto general en el de un canal al
  pasar a firma por canal. Eso es justo lo que reemplaza los textos generales de
  las unidades, y antes ya era innecesario (contrato 2026-10-19 §2.4 bis). Con
  textos de unidad, esa conversión forzada dispara una confirmación que el PM no
  necesita.
- Defensa: filtrar `listingUuid != null` al hidratar `ContractRoutingSection`.
  Si un día el GET sin filtro trajera textos de unidad, `planDocumentSync` los
  convertiría o borraría.

**Preguntas abiertas al backend:**
1. ¿Un mismo guardado puede pedir confirmación dos veces? Por ejemplo, convertir
   un texto y después borrar el último texto por canal. ¿Confirmar una vez
   cubre el resto?
2. ¿Crear un texto de unidad sin override activo da 201 aunque no aplique? El
   front crearía antes el override activo.
3. En modo por canal, ¿qué canales puede personalizar la unidad? ¿Solo los que
   tienen texto en la propiedad, o también los de su firma propia?
4. `listing_has_stale_text`, ¿viaja en `code` o solo es el texto del mensaje?
5. Al borrar el override («Volver a heredar»), los textos de la unidad quedan
   guardados sin aplicar. ¿El front debe ofrecer borrarlos?

### ⚠️ Reintento del contrato TuFirma, proveedor del slot y «formulario enviado» — contrato 2026-10-15 (backend en `main`, merge `9bff3f1`; front SIN implementar; NO verificado por curl)

*(Doc «Plan Frontend: reintento del contrato TuFirma…», plan backend
`20261015_contrato-tufirma-reintento-bloqueado.md`. Sin endpoints nuevos.)*
Caso real: reserva 106, contrato TuFirma falló al crearse (503) y nunca se pudo
reintentar — con TuFirma el check-in del principal solo se completa al firmar.

- `GET /reservations/{r}/automation-status`, fila de firma: `providerSlug` =
  proveedor que FIRMA la reserva según `by_source` (antes el del slot);
  `redispatchRequiresCheckin` admite **`"main_guest_submitted"`** (TuFirma);
  `canRedispatch: true` en cuanto el principal ENVIÓ el formulario aunque
  `mainGuestCheckinCompleted` siga en `false`. Botones SOLO por
  `canDispatch`/`canRedispatch`; nunca recalcular el gate.
- `POST …/automation-records/{id}/redispatch` y `…/property-automations/{a}/dispatch`:
  mismo request/response (202; 422 `automation.requires_checkin_completed`
  igual para `main_guest` y `main_guest_submitted`).
- `PATCH …/configure` y el PATCH genérico: si `by_source` manda TODOS los
  canales al MISMO proveedor, el backend iguala `providerId` a ese proveedor;
  un `providerId` distinto se IGNORA (200 + log). Ruteo mixto: no cambia.
  ⇒ cambiar el proveedor solo por `by_source`; leer `providerId`,
  `providerSlug` y `provider` de la respuesta. Cambiar de proveedor revoca y
  reemite el `token`.
- Tras el deploy, `automations:sync-signature-provider` cambia `providerId`
  de slots existentes (p. ej. la automation 168: 1005 → 1002). Identificar el
  slot por **`automationType === "digital_signature"`** o
  `provider.parameters.signature`; nunca por slug, id ni `executionOrder`.
- `GET /reservations/{r}/guests` → `reservationSpecificData.formSubmittedAt`
  (ISO UTC con microsegundos; solo desde el deploy). Es estado del sistema, no
  respuesta del formulario. `GET /reservations/{r}` →
  `extra.digitalContract.requestedAt` (solo lectura; NUNCA reenviar
  `extra.digitalContract` en un PUT — el backend no la protege).
- `automation-records`: hasta 6 intentos fallidos por contrato (min 0, 1, 2,
  10, 20, 30), mismo `triggeredBy`.
- Orden de deploy: código → `db:seed --class=ProviderSeeder` (TuFirma pasa a
  `main_guest_submitted`) → `automations:sync-signature-provider`. Reservas con
  formulario enviado ANTES del deploy no tienen `formSubmittedAt` y siguen con
  `canRedispatch: false` (la 106 la recupera soporte).
- Estado del front al recibirlo (2026-10-19): el panel solo muestra botones
  manuales para `MANUALLY_DISPATCHABLE_SLUGS` (TRA, SIRE, PDF) — sin agregar
  `tufirma`, el reintento no aparece. `ContractRoutingSection` envía siempre
  `providerId` de `hitguest_signature` en `configure` (se ignoraría con un solo
  proveedor). El PUT de la reserva arma `extra` campo a campo: no reenvía
  `digitalContract`. `reservationSpecificData` no se pinta de forma genérica.

### ⚠️ Contratos de TuFirma sin firma: `contractSignature`, reenvío, `statusReason`, `providerName`, `signatureInstructions` — nota 2026-12-20 (plan backend `20261220_contratos-tufirma-sin-firma-seguimiento`; front 2026-12-22, commit `a830cf3`; NO verificado por curl)

Textos listos y traducidos; `code` solo para lógica.

**1. `GET /reservations/{uuid}` (y el listado) → `data.contractSignature`**
(null sin contrato): `provider` (`tufirma`|`hitguest`), `status`
(`pending`|`completed`|`rejected`|`cancelled`), `statusMessage`,
`requestedAt`/`signedAt`/`cancelledAt`, `remindersSent` (máx. 3),
`lastReminderAt`/`nextReminderAt` (null si no queda ninguno), `pmNotifiedAt`,
`signerEmail`, `canResend`, `resendBlockedMessage`.

**2. `POST /reservations/{uuid}/contract/resend`** `{ email? }`:
- sin email o el mismo: recordatorio; correo distinto: cancela en TuFirma y
  manda uno nuevo (gratis; el perfil del huésped NO cambia);
- `cancelled` de una reserva reactivada: contrato nuevo, gratis;
- `rejected`: contrato nuevo. **Tras un rechazo del huésped SE COBRA**; tras
  una falla es gratis. `statusMessage` lo dice.
- 200 `{message, contractSignature}`. 422 `{message, code, contractSignature}`:
  `CONTRACT_NOT_PENDING`, `RESERVATION_NOT_LIVE`, `CONTRACT_REMIND_COOLDOWN`
  (< 5 min), `CONTRACT_NO_SIGNER_EMAIL`, `CONTRACT_RESEND_FAILED`
  (reintentable), `CONTRACT_INSUFFICIENT_BALANCE`. Email mal escrito →
  `errors.email`; alojamiento inactivo → el 422 de siempre.

**3. `data.statusReason`** `{code, message}` | null (p. ej.
`signature_pending`). Cambio de comportamiento: si lo único pendiente es la
firma, la reserva ya no se abandona a los 3 días de la llegada; espera hasta
la salida.

**4. Historial de uso:** cada registro trae `providerName` (con quién se
cobró). Si el huésped rechaza, se devuelve el cobro y `displayMessage` dice
«Se devolvió el cobro: …» en un registro que NO falló. ⚠️ Abierto, sin
verificar: el registro sigue `completed` + cobrado, así que el tablero de
consumo podría contarlo como cobrado. Facturación no se tocó.

**5. Portal:** `GET /checkin/{uuid}` → `contract.signatureInstructions`
(correo enmascarado, sin link de firma) mientras TuFirma espera. Al completar
con TuFirma (`pending_signature`), el mismo texto llega en `message` y en
`signatureInstructions`.

**Cómo quedó en el front (2026-12-22):**
- `reservations/lib/contract-signature.ts`: `readContractSignature` y
  `readStatusReason` (camelCase/snake_case; `provider`/`status` desconocido →
  `null`; `canResend` solo con `=== true`). Mapeados en
  `reservationsService.getById`. `resendContract(uuid, email?)` con
  `{unwrapData:false}`.
- `ContractSignatureCard` (barra lateral de `OperationsPanel`, antes de
  `CheckinLinkDeliveryCard`): estado, `statusMessage`, fechas, recordatorios,
  aviso al dueño; «Reenviar contrato» con `canResend`; si no, botón
  deshabilitado + `resendBlockedMessage`. Diálogo con `signerEmail`
  precargado; con `rejected` muestra `statusMessage` como aviso antes de
  enviar. En el 200 pinta el `contractSignature` devuelto y relee la reserva.
- ⚠️ `ApiError` NO conserva el cuerpo crudo, así que el `contractSignature`
  de un 422 se pierde: el front relee la reserva (`onStale`) en vez de usarlo.
  `CONTRACT_NO_SIGNER_EMAIL` → error en el campo; `errors.email` → campo; otro
  422 → aviso danger.
- `statusReason.message` → `Note` bajo la fila de estado del panel.
- Historial: `providerName` en la línea de origen («… · TuFirma»);
  `displayMessage` también en registros no fallidos.
- Portal: `readSignatureInstructions` en `SuccessScreen` (las dos ramas de
  espera) y en el toast de respaldo de `ContractScreen`; texto fijo si no llega.
- Verificado: pruebas y navegador con backend SIMULADO. El reenvío real NO se
  ejecutó (puede cobrar).

### Quién firma

✅ **Una sola fuente de verdad: `parameters.by_source[canal].provider_slug`**,
en la automatización cuyo provider tiene `parameters.signature`. Es lo que
valida `providerSupportsContractType()` y lo que el portal del huésped consume
como `contract.signingProvider`.

El `provider_id` de esa fila **no decide nada**. Nunca poner un selector de
proveedor en la tarjeta de automatización: escribiría otro campo, no cambiaría
quién firma, y al no conocer el `contract_type` ofrecería la firma nativa para
una garantía — que el backend rechaza con 422 (`hitguest_signature` solo puede
firmar `agreement_only`).

❌ «La firma digital no se puede desactivar (422)» — el backend confirmó que esa
regla **ya no aplica**. El contrato es opt-in.

⚠️ Identificar la fila de firma por `provider.parameters.signature`, **jamás** por
`executionOrder === 3`.

### ⚠️ `by_source` con un id que el catálogo no reconoce → fila visible pero ineditable

> **Actualizado 2026-10-23:** ya no es «ineditable». Documentos avisa que la
> clave se quita al guardar y el guardado la elimina (contrato 2026-10-19:
> `configure` reemplaza `by_source` completo). Si el backend la marca, el
> aviso usa el `statusLabel` de `unknown_channel`.

Caso real (2026-09-03): una automatización de Contrato llegó con
`parameters.by_source["1"]` (garantía y alquiler · TuFirma). ✅ **Verificado por
curl el 2026-09-03**: `GET /reservation-sources` NO contiene el id 1. Catálogo
completo observado: Directo=21 **(order 1)**, Airbnb=22, Booking.com=23,
Vrbo=24, Despegar=25, Expedia=26, Desconocido=107, KunasPMS=135, Calry=845,
Agoda=846, Google Calendar=847, Google Ads=848, Hostelworld=849, HotelBeds=850,
Trip.com=851, TripAdvisor=852. (El front excluye del picker 845 y 107; ⚠️ 135
KunasPMS y 847 Google Calendar también parecen integraciones técnicas más que
canales de contrato — decisión de producto pendiente.)

⚠️ Hipótesis con sustento pero sin confirmar: **"Canal 1" sería Directo guardado
por su `order` (1) en vez de su `id` (21)** — algún escritor confundió los dos
campos. Confirmable solo por backend (quién escribió esa fila).

Consecuencia en el front:

- La **tarjeta** de Automatizaciones muestra el routing crudo con fallback
  «Canal 1» (decisión deliberada: nunca ocultar una fila que el backend tiene).
- La pestaña **Documentos** hidrata filtrando por `allowedSourceIds`
  (`routingForMode`), así que esa clave **no aparece y no se puede editar**
  desde la UI. Las dos pantallas son coherentes con sus reglas, pero juntas
  producen «lo veo y no puedo tocarlo».

Editar SÍ tiene endpoint: `PATCH /property-automations/{uuid}/configure` con el
`parameters` completo — es el que usa la propia pantalla al guardar
(`ContractRoutingSection`, secuencia documents→configure). Guardar una config
válida debería pisar la clave huérfana… **si** configure con `parameters`
presente hace replace del objeto y no merge profundo. ⚠️ No verificado — es la
misma familia de dudas que el merge/replace con `parameters` OMITIDO (abierto
desde 2026-08-21). **El token de esa cuenta no está disponible**, así que la
verificación quedó instrumentada en el propio front (2026-09-03): la pestaña
Documentos recalcula el aviso de canal huérfano desde los `parameters` que
DEVUELVE `configure()` (y desde la relectura tras un fallo). El próximo guardado
real responde solo: **aviso desaparece = replace · aviso reaparece = merge** —
en ese caso el copy ya le dice al PM que la config sigue en el servidor.

Pendiente con backend: ¿qué es el id 1 en su catálogo, y quién escribió ese
routing? Ninguna versión de esta pantalla pudo — el picker solo ofrece ids del
catálogo.

### ⚠️ Firma nativa HIT con garantía — nota backend 2026-12-23 (backend aún no habilitado; front 2026-12-24, commit `71011cc`; NO verificado por curl)

Plan backend: `20261223_firma-nativa-con-garantia.md`.

- La opción sigue deshabilitada en producción: hasta que el frontend confirme
  los dos puntos críticos, `/providers` solo publica `agreement_only` para
  `hitguest_signature`.
- Los tipos soportados se leen exclusivamente de
  `provider.parameters.signature.contract_types`: `agreement_only`,
  `agreement_and_guarantee` y `guarantee_only`. El frontend no mantiene una
  lista paralela.
- `GET /checkin/{uuid}/contract/preview` puede devolver:
  - contrato: `agreement.rendered` y `agreement.uuid`;
  - garantía: `guarantee.rendered`;
  - solo garantía: `agreement: null` y `guarantee.rendered`.
  Con firma nativa, todos los textos aplicables deben mostrarse antes de
  capturar una única firma.
- `POST /checkin/{uuid}/main/sign` siempre lleva `guestUuid` y
  `signatureImage`. `documentUuid = agreement.uuid` es obligatorio cuando hay
  contrato y **se omite** en `guarantee_only`.
- El orden no cambia: firma → tarjeta
  (`main/guarantee/setup-intent`) → `main/complete`.
- Si el contrato cambia después de firmar, `main/complete` devuelve 422 y el
  huésped debe volver a la firma con un preview nuevo. ⚠️ Pendiente del backend:
  `code` estable de ese error y estado que devuelve después el portal; el front
  no debe decidir por el texto localizado.
- Un sobre de TuFirma pendiente conserva la autoridad: el portal mantiene
  `contract.signingProvider: "tufirma"`; no se debe mostrar el lienzo nativo.
  ⚠️ Pendiente confirmar `contract.status` y `preview.providerSlug` exactos en
  esa transición.
- Panel PM:
  - un proveedor de firma puede traer `signatureRecommendations`, mapa por tipo
    con texto ya localizado; clave ausente, `{}` o `[]` significan que no hay
    recomendación;
  - cada elemento de `contractRouting.channels[]` puede traer
    `recommendation: string | null`;
  - ambos textos se muestran tal cual, sin bloquear.
- `contractInfo.signedContractUrl` no cambia. Las descargas históricas imprimen
  únicamente lo firmado, aunque luego cambie la configuración.

**Cómo quedó en el front (2026-12-24, commit `71011cc`):**
- Portal (`ContractScreen.tsx`):
  - el texto firmable es contrato (`agreement.uuid`) **o** garantía; con firma
    nativa se despliegan todos los documentos antes del lienzo, una sola firma;
  - `POST /main/sign` = `{guestUuid, signatureImage}` + `documentUuid` solo si
    hay contrato (`SignMainGuestPayload.documentUuid?`);
  - quién firma: `contractInfo.signingProvider` si es externo (TuFirma
    pendiente conserva la autoridad, sin lienzo), si no `preview.providerSlug`;
  - la casilla de aceptación nombra lo que se firma (contrato, garantía o
    ambos).
- `readContractPreview` (`checkin-service.ts`) normaliza el preview en el
  límite de red: `agreement` necesita `uuid` no vacío y `rendered` texto;
  `guarantee` necesita `rendered` texto; si no, `null`.
- Panel: `Provider.signatureRecommendations` (`sanitizeProvider`, solo objeto
  plano, tipos conocidos con texto) y `channels[].recommendation`
  (`contract-routing.ts`) se muestran con `Note` en Documentos
  (`SourceRoutingRow`) y en la tarjeta (`AutomationCard`). Se quitó
  `isNativeSignatureAllowed` y la pista fija «solo TuFirma».
- Pruebas: `ContractScreen.test.tsx`, `contract-preview.test.ts`,
  `SourceRoutingRow.test.tsx`, `sanitize-provider.test.ts`,
  `contract-routing.test.ts`, `AutomationCard.test.tsx`. Chrome (1366 y
  390 px) con la API simulada: portal y panel.
- ⚠️ Antes de pedirle al backend que habilite la opción: confirmar que
  `71011cc` está desplegado. Siguen abiertos el `code` de «contrato cambió» y
  el `contract.status` / `preview.providerSlug` de la transición TuFirma.

### Firma nativa — request/response de `/main/sign` (primera firma real: 2026-08-14)

✅ *Verificado en código + PDF real generado en producción (reserva
`01a0020e-…`, firmada 21:09:32Z, PDF 21:34:08 — 25 min después).*

- **Request**: `POST /checkin/{uuid}/main/sign` con
  `{guestUuid, documentUuid, signatureImage}` + `X-Checkin-Verification-Token`.
  Nada más está documentado en el payload — el front no manda metadata del
  dispositivo.
- **Response**: `{message, attempt, signedAt}`. El front no consume ningún
  campo (correcto: no hay nada accionable; éxito = 2xx).
- **NO es idempotente**: re-llamar pisa la firma y suma un intento al historial.
  Por eso la firma vive FUERA de cualquier loop de reintento (guard
  `signatureSaved` en `ContractScreen`) y el reingreso se detecta con
  `hasNativeSignature`/`status: "signed"` antes de volver a mostrar el canvas.
- **El PDF tarda**: `status: "signed"` es inmediato; `signedContractUrl` llegó
  25 minutos después (lo genera la automatización de firma al correr). La
  descarga se habilita SOLO por `signedContractUrl` — ese gating ya está en
  producción.
- ⚠️ **Hallazgo para backend**: la constancia legal registra
  `User Agent del dispositivo: node`. El front llama a `guest.hit.tools`
  directo desde el navegador (sin proxy — verificado: `postWithAppToken` usa
  `fetch` client-side contra `API_URL_GUEST`), así que `/main/sign` llevó el UA
  real del iPhone. `node` es el UA default del fetch de Node.js ⇒ la evidencia
  se capturó en el salto interno que genera el PDF, no en la firma del huésped.
  Para valor probatorio (Ley 527) el UA/IP deben ser los del dispositivo al
  firmar; revisar también si la IP registrada es la del huésped.
  ❌ **Corregido 2026-10-08:** lo de «sin proxy» es FALSO hoy. `API_BASE` en el
  navegador es `/api/guest` (`src/lib/config.ts`): TODO el tráfico del portal y
  del dashboard pasa por `src/app/api/guest/[...path]/route.ts` en Vercel, que
  es quien pone el app token. El UA `node` y la IP de Vercel que ve el backend
  son de ese proxy, no del salto que genera el PDF. Ver §3, «Tope de 4 MB».

---

## 2a-bis. ⚠️ Alojamientos y propiedades inactivos — contrato 2026-10-27 (backend `20261027_listing-inactivo-operaciones.md`, implementado y probado; front PARCIAL; NO verificado por curl)

**✅ Respuestas del backend 2026-10-28** (plan `20261028_respuestas-frontend-estado-proveedores-garantia.md`; copia completa en `.claude/plans/20261027_frontend-reservas-listing-inactivo.md` §7; NO verificado por curl):
- **Clave estable del estado de reserva:** `statusReservation.slug` viene en la reserva, y el catálogo `GET /catalogs?catalogCategoryName[eq]=status_reservation&status[eq]=ACT` lo trae en cada fila. Valores: `confirmed`, `in_progress`, `closed`, `cancelled`, `abandoned`, `incomplete`, `deleted`, `unknown`. Se usa el slug en vez de los ids: los de abandonada e incompleta (859/860) cambian por ambiente.
- **`statusReservationId[in]`:** ids separados por coma (`27,28,860`). Los valores inválidos se ignoran; una lista vacía no filtra nada. La forma de arreglo `[in][]=` no está soportada. Se combina con `listingUuid[eq]`, `propertyUuid[eq]` y los demás filtros.
- **`listing.inactiveReason`:** viene en todas las respuestas de reservas y vale `null`, `"LISTING_INACTIVE"` o `"PROPERTY_INACTIVE"`. «Reenviar link» se habilita con `inactiveReason === null` y el slug en `confirmed` o `in_progress`. Un `listing: null` significa alojamiento eliminado.
- **`provider.name`:** didit → «Advanced Verification», textract → «Essential Verification», HitGuest Signature sin cambio. Son nombres en INGLÉS para todos los idiomas. ✅ **Decidido por Ricardo (2026-10-30):** el panel usa ÚNICAMENTE `provider.name` del backend, sin traducir ni respaldarse en etiquetas propias («así no le metemos lógica de negocio al front»). `automationDisplay` sin `name` muestra «Proveedor configurado». Se compara por slug, nunca por nombre.
- **Monto de la garantía:**
  - Una sola fuente: el documento global, con el idioma de la propiedad (`communications_locale`) y respaldo en inglés. El anexo, `guaranteeAmount` y el tope del cobro leen el MISMO monto.
  - `guaranteeAmount` llega siempre como número en texto sin separador de miles; el formato lo pone el front. `currency` es siempre `"USD"`.
  - El monto no se congela por reserva. El SetupIntent no retiene nada.


- **Un solo lector del 422:** `readInactiveResourceError` (`src/lib/inactive-resource.ts`) decide por `code`. Sirve para el `ApiError` del panel y para el error del portal. `inactiveResourceAction` arma el enlace «Gestionar propiedad / alojamiento»: nunca activa desde el error.
- **Reglas por operación:** `reservationOperability` (`reservations/lib/reservation-availability.ts`). Crear exige todo activo. Editar sin mover se permite. Mover exige el destino activo. No se modelan restaurar ni reactivar: el panel no tiene esas acciones.
- **Panel:**
  - `ReservationDialog` (crear y mover) y «Reenviar link» (`OperationsPanel`) muestran el `message` del backend con el enlace «Gestionar…».
  - `PropertiesUnits`: bajo una propiedad inactiva no se puede ACTIVAR una unidad (switch bloqueado, la unidad nueva nace inactiva). Desactivar sí. El 422 se muestra tal cual.
  - `PropertiesList` relee los alojamientos al cambiar el estado de una propiedad, porque el backend también los cambia.
- **Portal:**
  - `PortalStatus` es un solo tipo, con `listing_inactive` y `abandoned`, y tiene contenido propio en `PortalStatusScreen`.
  - Los 422 de las acciones se manejan en UN punto: `buildHttpError` llama a `signalIfListingInactive`, y `ListingInactiveBoundary` (en el layout del portal) reemplaza la pantalla en curso. Cubre las ~35 pantallas con `catch` y el callback de Didit.
  - `DiditCallbackClient`: si el portal responde con `portalStatus`, navega a la ruta base, que lo pinta (antes terminaba en «sin contexto»).
- **Aviso:** `DeactivationConfirmDialog` usa el texto exacto (es), 7 viñetas para el alojamiento y 9 para la propiedad.
- **Pendiente:**
  - ✅ (2026-10-30) Todo lo de abajo está implementado.

**Implementado 2026-10-30 con las respuestas del 2026-10-28:**
- **Estado de reserva:** `mapReservationStatus` usa primero `statusReservation.slug`. Los ids 859/860 salieron del mapa fijo; sin slug queda el respaldo por nombre.
- **Conteo:**
  - `catalogService.getReservationStatusIdsBySlug()` lanza si falla, nunca devuelve «0».
  - `reservationsService.countAffectedReservations({listingUuid|propertyUuid})` pide confirmadas, en curso e incompletas con `[in]` por comas y `per_page=1`, y lee `meta.total`.
  - `DeactivationConfirmDialog` lo pide al abrirse con su `uuid` y lo destaca. Si el conteo falla, lo dice y no bloquea la desactivación.
- **Link de check-in:** `readListingInactiveReason` lee `listing.inactiveReason` (`listing: null` = eliminado). `checkinLinkBlockedReason` deshabilita «Enviar/Copiar link» en `OperationsPanel`, con la razón al lado.
- **Monto de la garantía:** `formatMoneyText` (`lib/money.ts`) formatea `guaranteeAmount` en `GuaranteeCardForm`. Fuera de la forma «1000» / «1000.50» se muestra tal cual.
- **Despacho por huésped (§2.4–2.5):**
  - Tipos `AutomationGuestStatus` e `isPerGuest`; `readAutomationGuests` lee `guests[]` con los permisos en `false` si faltan. `automationService.dispatch` acepta `guestUuid`.
  - En `useAutomationStatus`, las claves son `automationActionKey(automatización, huésped)`: «en curso» y enfriamiento POR huésped. El sondeo cuenta a los huéspedes en `pending`. Los 422 de inactivo en dispatch, redispatch y resend-pdf se muestran como error con el mensaje del backend.
  - En `AutomationStatusItem`, una subfila por huésped con estado, check-in, error y su acción (`canDispatch` / `canRedispatch`). `skipped` se muestra como «No aplica». Arriba solo queda «Despachar pendientes», sin `guestUuid`.
  - El despacho por huésped (§2.4–2.5), que va en un commit aparte.

**Regla.** Un alojamiento NO es operable si su propiedad está inactiva
(`statusRecord.id` ≠ 6) o eliminada → `PROPERTY_INACTIVE`, que tiene
precedencia. Si no, cuando el alojamiento mismo está inactivo o eliminado →
`LISTING_INACTIVE`.

**Estado (§2.7).**
- 6 = activo, 7 = inactivo (catálogo de categoría 3, solo esos dos valores).
- **Siempre** llega anidado como `statusRecord: {id, name}`, nunca plano. Se
  compara por `id` (el `name` llega traducido). Lo lee `readRecordStatus`.
- Las listas NO ocultan inactivos; para filtrar se usa `?statusRecordId[eq]=6`
  (sin el operador, el filtro se ignora).
- En los PUT, `statusRecordId` va como número.

**422 de reservas (§2.1).** Responden 422 con `code: "LISTING_INACTIVE" |
"PROPERTY_INACTIVE"`, el mensaje traducido según `X-Locale` y el error en el
campo `errors.listingId`:
- crear;
- mover (solo si el alojamiento CAMBIA y el destino está inactivo);
- reactivar (solo si el estado PASA a confirmada);
- restaurar (`POST /reservations/{uuid}/restore`);
- reenviar el link (`send-checkin-link`).

Se decide por `code`, nunca por el texto. Editar o cancelar una reserva que ya
está en un inactivo sigue funcionando: el GET→PUT con el mismo alojamiento y
estado no cuenta como mover ni reactivar.

**Alojamientos bajo una propiedad inactiva (§2.2).** 422 `PROPERTY_INACTIVE`
al activar (`errors.statusRecordId`), al moverlo activo a esa propiedad
(`errors.propertyId`), al crearlo activo y al restaurarlo. Crearlo o moverlo
INACTIVO sí se permite.

**Portal (§2.3).**
- **Entrada** (`GET /checkin/...`): HTTP 200 con `{portalStatus:
  "listing_inactive", message}`, sin `reservation`. Funciona como `cancelled`,
  `deleted` y `abandoned`, que tienen prioridad. Un check-in ya completo o una
  reserva post-estancia muestran el portal normal.
- **Acciones** (identify, OTP, Didit, form, firma, garantía, completes, docs de
  secundarios, `saveGuest`): 422 `{code, message}` ANTES de validar el payload.
  Hay que mostrar la misma pantalla.
- **Siguen funcionando** porque son de lectura: el resultado de verificación,
  el contrato firmado y su vista previa, el estado de la garantía, y el render
  y PDF de documentos.
- ✅ **Front:** `classifyPortalPayload` ya acepta cualquier `portalStatus` y
  `PortalStatusScreen` degrada a un genérico con el `message` del backend. Falta
  el contenido propio y mapear el 422 de las acciones a esa pantalla.

**Despacho (§2.4).**
- `dispatch`, `redispatch` y `resend-pdf` con el alojamiento o la propiedad
  inactivos responden 422 con el mismo envelope (antes 202 sin efecto). Con el
  alojamiento ELIMINADO sigue `listing_unavailable`.
- **Por huésped** (disparos `on_guest_checkin_completed` y
  `on_physical_checkout`, p. ej. SIRE):
  - `POST /reservations/{r}/property-automations/{uuid}/dispatch` sin body crea
    un job por cada huésped elegible sin ejecución; con
    `{"guestUuid"}`, solo para ese huésped.
  - El 202 trae `{message, dispatchedGuests: [uuid…]}`.
  - Errores: 404 si el huésped no es de la reserva; 422 si no queda ninguno
    pendiente, si ya tiene una ejecución exitosa o en curso, si falló (hay que
    reintentar), si no aplica o no completó, o si se manda `guestUuid` a una
    automatización de nivel reserva.
- `redispatch`: se puede reintentar el último registro fallido de CADA huésped.
  El enfriamiento de 5 minutos cuenta por huésped.

**`automation-status` (§2.5).** Cada ítem trae además:
- `isPerGuest`;
- `guests[]`: `{guestUuid, name, isMainGuest, checkinCompleted, status
  (not_started|pending|completed|failed|skipped), usageRecordId, lastError,
  lastRunAt, canDispatch, canRedispatch}`.

En una automatización por huésped, el `canDispatch` de arriba significa «hay
algún huésped elegible sin ejecución». Para reintentar se usa el
`usageRecordId` del huésped.

**Contar reservas afectadas (§2.6).** Es `meta.total` de:
- `GET /reservations?listingUuid[eq]={uuid}&statusReservationId[in]=…`
- `GET /reservations?propertyUuid[eq]={uuid}&statusReservationId[in]=…` (nuevo)

Cuentan las reservas confirmadas, en curso e incompletas. ⚠️ Los ids de
incompleta y abandonada **cambian por ambiente**: salen del catálogo
`status_reservation` (§ catálogo de estados). Falta confirmar el formato exacto
de `[in]` (¿valores separados por coma?).

**Respuestas a nuestras preguntas (§4).**
- **Jobs en cola:** no se borran, pero cada uno relee el estado al correr y
  termina sin hacer nada ni cobrar. Si se reactiva antes de que corra uno
  diferido, ese job corre.
- **Al reactivar:** nada se re-ejecuta solo. El PM reenvía los links. Las
  automatizaciones por hora o por salida se retoman en las corridas nocturnas
  si siguen en su ventana; las de check-in completado se despachan a mano.
- **Qué reservas cuentan:** solo confirmadas, en curso e incompletas.
- **Importadas:** se importan siempre (Calry, KunasPMS, iCal), pero no se operan
  ni reciben link.
- **Desactivar la propiedad** apaga sus alojamientos activos. Al reactivarla o
  restaurarla vuelven ESOS mismos. Las desactivadas antes de este despliegue no
  lo recuerdan: al reactivarlas se activan todos sus alojamientos.
- **Barrido:** las reservas en curso se congelan. A los 30 días de la salida
  pasan a abandonada o incompleta, nunca a cerrada.

**Texto exacto del aviso al desactivar (§3).**
- **es** — ya en `DeactivationConfirmDialog`. El panel hoy solo está en
  español (`AVAILABLE_LANGUAGES = ["es"]`).
- **en / pt** — guardados en el plan del backend para cuando el panel se
  traduzca.
- **Alojamiento:** 7 viñetas: qué se detiene; el portal y los links; no se
  pueden crear, mover, reactivar ni restaurar reservas; lo importado se
  registra pero no se opera; lo ejecutado no se revierte; la pausa de 30 días;
  al reactivar hay que reenviar los links.
- **Propiedad:** lo mismo, más dos líneas: se apagan sus alojamientos activos y
  vuelven esos mismos al reactivar; mientras esté inactiva no se pueden
  activar, crear activos, mover ni restaurar alojamientos en ella.

## 2b. Documentos de identidad en el detalle de reserva (panel del PM)

✅ **Verificado por curl el 2026-08-18** contra `GET /reservations/{uuid}/guests`
con token de PM.

Cada elemento de `data[]` trae la clave **`identityDocument`** (presente en 6/6
huéspedes revisados):

```json
"identityDocument": {
  "images": { "front": "https://…/reservations/{r}/identity-documents/{guestUuid}/front", "back": null },
  "source": "reservation|guest|mixed|none",
  "method": "didit|textract-ocr|otp|null",
  "capturedBy": "didit|textract-ocr|null",
  "capturedAt": "2026-07-02 14:31:08",
  "inheritedFromAnotherReservation": true
}
```

❌ **`reservationSpecificData.documentImages` NO existe en la respuesta real.**
Ese objeto trae solo `contactChallenge` y `nativeSignature`. Era la única clave
que el frontend leía, así que un huésped con documento aparecía como
«Documentos aún no disponibles», **en silencio**. Es el bug que motivó todo esto.

⚠️ **Contradicción entre documentos del backend, resuelta por observación**: el
tracker del 2026-08-12 (línea 978) llama a esas URLs «URLs firmadas», lo que
sugeriría que un `<img src>` directo funciona. El documento del 08-17 dice que
exigen Bearer y que la URL firmada «hoy no existe». **Gana el 08-17**:

```bash
curl -s -o /dev/null -w "%{http_code}\n" "$URL_DEL_DOCUMENTO"                    # → 401
curl -s -o /dev/null -w "%{http_code} %{content_type}\n" "$URL" "${H[@]}"        # → 200 image/jpeg
```

Comportamientos verificados:

- Sin token → **401**. Con Bearer → **200 image/jpeg** (~293 KB, 1620×1140).
- `back` cuando `images.back` es `null` → **404**. `side` inválido → **404**.
- CORS permite `authorization` desde otro origen
  (`access-control-allow-origin: *`), así que el fetch autenticado funciona en
  navegador sin pasar por el BFF.
- La ruta alternativa `GET /guests/{guestUuid}/identity-documents/{side}` (la que
  aparece en `guestProfile.extra.documentImages`) también responde 200.

**Tres reglas del contrato que rompen la UI si se asumen mal:**

1. **`inheritedFromAnotherReservation` es TRI-estado.** `null` ≠ `false`:
   significa que el backend no puede determinar de qué estancia salió la foto.
   Leerlo con `!!valor` afirma «es de esta reserva» sin base.
2. **`method` ≠ `capturedBy`.** `method` es cómo superó identidad *en esta
   reserva*; `capturedBy` es qué flujo tomó *la foto que se ve*. En el huésped
   recurrente llegan `otp` + `didit` — observado en producción.
3. **`capturedAt` viene como `"Y-m-d H:i:s"` SIN zona horaria.**
   `new Date("2026-08-14 12:00:00")` se interpreta como hora local, así que
   mostrarlo con hora da un valor desplazado y con pinta de correcto. Se muestra
   **solo la fecha**.

Combinaciones reales observadas (las cuatro deben renderizar): `otp|didit|
inherited:true|solo frente` · `didit|didit|inherited:true|frente+reverso` ·
`null|null|inherited:null|frente+reverso` · `didit|source:none|inherited:true|
SIN imágenes` (verificado por Didit, pero el proveedor conserva la evidencia).

Dónde vive en el código: `features/reservations/lib/identity-document.ts` (una
sola lectura del contrato; estaba duplicada y por eso ninguna de las dos copias
se actualizó) y `components/identity-document-meta.ts` (copy y tonos).

## 2c. Garantía con tarjeta (Stripe SetupIntent)

Solo aplica cuando `contract/preview.guarantee !== null`. La tarjeta se tokeniza,
**nunca se cobra acá**; el backend no ve datos de tarjeta.

### `POST /checkin/{reservationUuid}/main/guarantee/setup-intent`

Body `{guestUuid}` + header `X-Checkin-Verification-Token`.

⚠️ *Shape documentado en el tracker del backend del 2026-08-12 (grupo 4,
`CheckinController.php:504-548`) — **no reverificado por curl**:*

```json
{ "clientSecret": "…", "publishableKey": "…",
  "guaranteeAmount": "…|null", "currency": "USD",
  "message": "Guarantee card setup started." }
```

✅ **Verificado parcialmente en producción el 2026-08-19** (portal real,
`…t-frontend.vercel.app`): un 200 de este endpoint **sí trajo `guaranteeAmount`
y `currency`** — el portal renderizó «hasta USD 200», texto que solo se pinta con
ambos campos truthy. **El `message` se traduce por `X-Locale`**: con `es` llega
`"Se inició el registro de la tarjeta de garantía."`, no el inglés del tracker.

⚠️ **ABIERTO — `publishableKey` no está verificado.** El mismo 200 que trajo
`guaranteeAmount` y `currency` terminó en fallo del frontend al montar Stripe.
Ver la trampa de abajo. **Que el backend loguee `status: 200` NO prueba que el
payload esté completo**: el log de producción registra solo `{status, message}`,
no el body.

Validación, en orden (tracker): reserva existe · es el huésped principal · tiene
verificación de identidad válida · contrato resuelto · ese contrato requiere
garantía (si no, 422 `errors.checkin.guarantee_not_required`). Un fallo de la API
de Stripe da **500 genérico**.

⚠️ **No es idempotente**: cada llamada crea una fila de método de pago `pending`;
solo la más reciente cuenta. No reintentar en bucle.

### `GET /checkin/{reservationUuid}/main/guarantee/status?guest_uuid={uuid}`

```json
{ "guarantee": { "status": "not_started|pending|active|failed|detached",
                 "cardBrand": "…|null", "cardLast4": "…|null",
                 "failureReason": "…|null" } }
```

Solo `active` desbloquea `/main/complete` cuando el contrato exige garantía
(si no: 422 `"A guarantee card must be registered before completing check-in."`).
Falta `guest_uuid` → 422. `guest_uuid` va en **snake_case en la query**, mientras
los bodies POST van en camelCase.

### ⚠️ Trampa: un 200 con `publishableKey` ausente se ve igual que un fallo de red

`loadStripe(key)` con `key` que **no sea string** rechaza la promesa
(`@stripe/stripe-js@9` → `dist/index.js:166`,
*"Expected publishable key to be of type string"*), y con `""` lanza el
`IntegrationError` de Stripe.js. En ambos casos el error cae en el `catch`
genérico de `GuaranteeCardForm.mountCardForm`, que lo muestra como **«No pudimos
preparar el formulario de tarjeta. Intenta de nuevo.»** — el mismo texto que usa
la rama del contenedor no montado.

**Consecuencia**: con el backend respondiendo 200, el huésped queda trabado en
«Preparando formulario…» y nadie puede distinguir por pantalla si faltó
`publishableKey`, si falló el montaje del contenedor o si reventó
`elements.create()`. Distinguir exige la consola del navegador.

**No confundir con** `loadStripe` resolviendo `null` (Stripe.js bloqueado por
adblock/CSP): ese caso **sí** tiene su propio texto («No pudimos cargar el
formulario de pago seguro…»), así que su presencia lo descarta.

✅ **Mitigado en el frontend el 2026-08-19.** `readUsableSetupIntent()`
(`features/checkin/components/guarantee-setup-meta.ts`) valida `clientSecret` y
`publishableKey` en runtime **antes** de llamar a `loadStripe`, y cada causa de
fallo tiene ahora su propio mensaje y una referencia corta (`SETUP-PAYLOAD`,
`SETUP-KEY`, `SETUP-BLOCKED`, `SETUP-DOM`, `SETUP-ELEMENTS`, `SETUP-HTTP`) que el
huésped puede leer por WhatsApp. **Esto no arregla la causa raíz**: si el 200
llega incompleto, el huésped sigue sin poder registrar la tarjeta — solo deja de
ser un fallo mudo e inatribuible.

⚠️ El tipo `GuaranteeSetupIntent` sigue declarando `publishableKey: string` (no
nullable) **a propósito**: describe lo que el contrato promete. No se cambió a
nullable porque eso sería inventar el contrato en la dirección contraria, y el
punto está abierto con backend. Cuando respondan: si puede faltar, el tipo pasa a
nullable; si garantizan que siempre viene, la validación runtime queda como
detector de violaciones de contrato. Precedente de por qué importa:
`guaranteeAmount` tuvo que redeclararse `string | number | null` cuando se vio lo
que realmente llegaba.

## 2d-bis. De dónde sale el monto de la garantía (el "USD 200")

⚠️ *Auditado en código el 2026-09-03 (pedido de producto: que el monto sea el
capturado en el contrato de garantía, no 200).*

- El portal del huésped pinta `{currency} {amount}` con el **`guaranteeAmount`
  del setup-intent** (`GuaranteeCardForm.tsx:162,475`) — el "USD 200" NO está en
  el front; llega del backend (y puede llegar como string `"200"`).
- Por diseño (plan de contratos por canal, 2026-08): el texto del
  anexo de garantía es un **system document global** (`GET
  /system-documents/slug/damage_consumption_guarantee`) cuyos shortcodes
  (`guarantee_amount`, `guarantee_mechanism`, `guarantee_release_hours`,
  `damage_catalog_url`) viven en su `extra` y son `null` hasta que **HitGuest
  staff** los configure con una herramienta interna que este repo no construye.
  El PM solo PREVISUALIZA (GuaranteePreview, read-only).
  ✅ **2026-10-29 (Ricardo, verificado en Network):** esos valores YA están
  configurados en la DB y llegan por idioma en `extra.es` / `extra.en` (p. ej.
  `guarantee_mechanism: "Tarjeta en Garantía"`, `guarantee_amount: "1000"`,
  `guarantee_release_hours: "48"`, `damage_catalog_url`). Se guardan sin unidades:
  la plantilla ya agrega «USD» y «h». HitGuest los reemplaza al generar el PDF.
  El panel resuelve **solo esas cuatro** (`resolveGuaranteePreview`, en
  `system-document-service.ts`): mismo idioma que el texto, valores escapados y
  URL solo http(s). Las variables de cada reserva (`{{guest_first_name}}`…)
  quedan tal cual y no avisan.

  ❌ El aviso viejo («variables sin configurar… aparecerán igual en el PDF
  firmado») era falso: detectaba cualquier `{{…}}` del texto crudo y el backend
  sí las resuelve en el PDF. Ahora solo se avisa si falta una de las cuatro
  («No pudimos cargar toda la configuración de garantía para esta
  previsualización»).

  ⚠️ Abierto: el `guarantee_amount` del anexo es TEXTO del PDF. Lo que se retiene
  sale de `guaranteeAmount` del setup-intent (§2d-bis). Falta que el backend
  confirme que los dos usan la misma fuente; el front no lo asume.
- `SourceRouting` = `{contract_type, provider_slug}` — **no existe ningún campo
  de monto capturable por el PM** en el front ni en el contrato conocido.

⇒ Hacer capturable el monto es un CAMBIO de contrato y de producto (¿por canal
en `by_source`? ¿por propiedad? ¿global?), no un fix de front. No inventar la
clave: el precedente de `extra.currency` y `internal_name` demuestra que este
backend descarta claves no contratadas con 200.

## 2e. El gate del `verificationToken` — tres causas bajo un mismo 401

✅ **Contrato** (tracker de check-in, líneas 715-726). `GET /form/{guestUuid}`
—y también `/main/sign`, `/main/guarantee/setup-intent`, `/main/complete` y
`/secondary/{guest}/complete`— responde **401** en tres condiciones distintas:

| Condición | Mensaje |
|---|---|
| Falta verificar el OTP | `"You must verify the code we sent to your email before continuing."` |
| **Falta el header** `X-Checkin-Verification-Token` | **el mismo literal que el anterior** |
| Token inválido o vencido | `"Your verification session has expired. Please verify the code again."` |

⚠️ El gate aplica **solo** a quien pasó por `contact_challenge`. Quien se
verificó con Didit o con la IA propia nunca lo activa.

**Nunca deducir la causa del `message`** — dos de las tres comparten literal, y
el texto de este backend ya cambió antes. El frontend la deduce de lo que sí
sabe: qué credencial tenía guardada al llamar (`getVerificationTokenState`).
`absent` = nunca verificó · `expired` = venció · `valid` = **el backend rechazó
un token que el cliente daba por bueno**, que no es un vencimiento y no se
arregla repitiendo el OTP.

✅ `POST /contact-challenges/{id}/verify` devuelve
`{ expiresAt: "ISO8601Z", verificationToken: "…" }`. **`expiresAt` viene con `Z`**
(a diferencia de `capturedAt` en §2b, que llega sin zona) — `Date.parse` lo lee
bien.

### ⚠️ Deltas del backend 2026-08-24 (contrato recibido 2026-08-26, no reverificado por curl)

1. **`/verify` es idempotente**: reenviar el código CORRECTO sobre un challenge
   ya verificado devuelve **200 con un `verificationToken` NUEVO** (antes 410)
   mientras la ventana de sesión siga viva; el token anterior sigue válido hasta
   caducar. `/resend` sobre un challenge verified también pasa de 410 a 200.
   Elimina el callejón sin salida del bucle del 19-08.
2. **Los dos 401 del gate traen `code`**: `CONTACT_CHALLENGE_REQUIRED` (nunca
   verificó o no llegó el header → a la pantalla OTP) y
   `CONTACT_CHALLENGE_TOKEN_INVALID` (token rechazado → reintentar verify con el
   mismo código; si falla, código nuevo). **Decidir por `code`, no por
   `message`** — esto reemplaza (con fallback) la deducción local por
   `getVerificationTokenState` que impuso la regla §2e original.
3. **`/identify` trae `verification.alreadyVerified`**: `true` = está RETOMANDO
   un challenge ya resuelto con sesión viva — mismo `challengeId`, **sin correo
   nuevo**, `expiresIn` calculado sobre la ventana de sesión (el código en sí ya
   venció pero reingresa). Copy: «reingresa el código que te enviamos», nunca
   «te enviamos un código nuevo». Reingresar el código emite token fresco.
4. **TTL deslizante del `verificationToken`**: cada request que pasa el gate
   renueva la expiración a 60 min desde ese momento. El `expiresAt` del verify
   es el MÍNIMO garantizado, no el definitivo. ⇒ un vencimiento local fijo
   (guardado al verificar) se vuelve pesimista: expulsar al huésped por ese
   reloj local es un falso positivo creciente cuanto más trabajó. Las
   respuestas de los endpoints gateados NO traen el nuevo `expiresAt` — el
   cliente que quiera espejarlo debe extender su copia local con la MISMA
   duración observada al guardar, no con 60 min quemados.
5. `contact_challenge_pending` / `currentStep: "contact_challenge"` en
   `/verify/result` y el portal — ya manejado en `verification-result.ts:59`.
6. Divergencia deliberada nuestra que se mantiene: el doc recomienda
   `sessionStorage`, pero el token vive en `localStorage` por el bug real del
   salto de navegador in-app (regla 4 de §2e). El backend no depende de dónde
   lo guarde el cliente.

### 🔴 Bug del 2026-08-19: un token ausente producía un bucle infinito

Si esa respuesta llega **sin** `verificationToken`,
`JSON.stringify({token: undefined, …})` **omite la clave**. El lector caía
entonces al camino "token legacy" y devolvía **el JSON entero como si fuera el
token**; ese texto viajaba en el header, el backend lo rechazaba con 401, el
huésped volvía al OTP y se guardaba la misma basura otra vez. Y como quedaba sin
`expiresAt`, se consideraba vigente **para siempre**. Síntoma: «Preparando
formulario…» + «Tu sesión de verificación expiró», sin avanzar nunca.

Reglas que quedaron implementadas en `lib/verification-token.ts`:

1. **Un token que no sea string no vacío NO se guarda** — se borra el anterior y
   se grita por consola. El tipo promete `string`, así que hay que validarlo en
   runtime (mismo criterio que `publishableKey` en §2c).
2. **Solo un valor que NO empieza por `{` puede ser un token legacy.** Un objeto
   JSON sin `token` string, o un JSON roto, es basura: se descarta y se limpia.
3. **Un guardado corrupto se reporta `absent`, nunca `valid`** — si no, los
   chequeos previos dan vía libre a una llamada condenada al 401.
4. **Vive en `localStorage`, no en `sessionStorage`** (corregido el mismo día):
   todo el estado que el token acompaña —sesión de identify, borrador del
   formulario, OCR, pendiente de Didit— ya vive en `localStorage`. Con dos vidas
   distintas, una pestaña descartada por iOS o el salto del navegador in-app a
   Safari conservaba el flujo pero perdía la credencial → 401 → OTP otra vez. La
   lectura migra el token del sitio viejo (se mueve, no se copia) y `clear`
   borra los dos. La caducidad real la sigue poniendo `expiresAt` (60 min del
   servidor).

### ✅ RESUELTO 2026-09-15: `/automation-status` reportaba `completed` en la fila de identidad con la verificación RECHAZADA

**Cerrado por el contrato 2026-09-15 (§2c-bis, punto c):** todo desenlace que no
verificó al huésped cierra ahora la fila en `{status: "failed", lastError:
"identity_not_verified", canRedispatch: false}`. La hipótesis era correcta:
`completed` significaba «el registro se cerró». Reservas cerradas ANTES del
deploy conservan su `completed` histórico (no es bug del front). La fila sigue
siendo POR AUTOMATIZACIÓN (último registro de cualquier huésped) — los botones
por huésped se deciden con el bloque `verification` del panel, no con esta fila.
Lo de abajo se conserva como historia del diagnóstico:

Caso real (reserva 3195533, Ricardo): la tarjeta «Verificación de Identidad
(Principal)» mostró **Completado** con la verificación rechazada y el check-in
sin completar. El front es un ESPEJO demostrable: `normalizeStatusItem` hace
`status: raw.status ?? "not_started"` (passthrough) y `getStatusMeta` solo
indexa `STATUS_META[item.status]` — el `completed` viene en el JSON de
`/automation-status`. Hipótesis (mismo patrón «completed ≠ aprobado» del
portal): el registro refleja que el JOB corrió bien (lanzó la sesión/procesó el
webhook), no el RESULTADO de la identidad. Preguntado a backend qué escribe la
fila de identidad tras un rechazo del proveedor. **No cruzar en el front el
estado del huésped para "corregir" la tarjeta** — sería la máquina de estados
paralela que este contrato prohíbe; la fuente por-huésped correcta ya se
muestra en «Documentos de huéspedes» (misma pantalla).

## 2c-bis. Override del PM sobre la verificación (contrato 2026-09-08, revisado 2026-09-15, shapes confirmados 2026-09-16)

✅ **Backend confirmó por escrito los tres puntos el 2026-09-16** (respuesta a
las preguntas de forma del front), y son los que el frontend ya implementó en
`1e6fbfc`:
1. El bloque `verification` por huésped **se agrega** a
   `GET /reservations/{uuid}/guests`, con **el mismo shape exacto del portal
   (las 10 claves)**. ⇒ la ficha del PM deja de depender del endpoint del
   huésped. *(Implementado: `getGuests` es panel-first.)*
2. Al revocar, **`identityWaiver` vuelve a `null`**: presencia del bloque =
   exoneración vigente, **sin ramas por `status`**. `revokedAt` **sale del
   contrato** — nunca se podía llenar porque la consulta filtra por activo.
   *(Implementado: `IdentityWaiver` no lo declara.)*
3. La fila de identidad en `completed` **se arregla**: todo cierre de Didit que
   no verificó (`fail`, `expired`, mismatch de documento, `in_review`,
   `abandoned`) pasa a `status: "failed"` con **`lastError` _o_
   `responsePayload.error` = `identity_not_verified`** (las dos formas).
   *(Implementado: la síntesis genérica de `normalizeStatusItem` ya cubre las
   dos; fijado por `automation-identity-status.test.ts`.)*

⚠️ **Dos avisos del backend que cambian cómo se lee esa fila:**
- **La fila de automatización es POR AUTOMATIZACIÓN, no por huésped**: muestra
  el último registro de *cualquiera* de los huéspedes de la reserva. Para
  decidir qué botón mostrar se usa el bloque `verification` **del huésped**,
  nunca esa fila. *(Así está: `resolveGuestVerificationActions` recibe
  `guest.verificationSignals`.)*
- **Las reservas cerradas ANTES del deploy conservan su `completed`
  histórico.** No es un bug del front ni afecta al QA: el bloque `verification`
  se calcula en vivo y dice la verdad también ahí.

⚠️ *Del documento de backend (commits e20ba92 + 583a965); no reverificado por curl.
Revisión 2026-09-15 (incorpora las 3 observaciones del front): (a) §4.3 el
endpoint del panel `GET /reservations/{uuid}/guests` trae ahora un bloque
`verification` POR HUÉSPED con el MISMO shape exacto del portal (status,
currentStep, isStale, canRetry, attemptsRemaining, failureReason…), calculado
por el mismo código — la ficha del PM se pinta desde ahí y DEJA de consultar el
portal; (b) §4.2 `identityWaiver.revokedAt` **eliminado y nunca pudo tener
valor** (la consulta solo devuelve exoneraciones activas; al revocar el bloque
vuelve a `null` — presencia = vigente, sin ramas por status); (c) §4.5 la fila
de identidad de `/automation-status` deja de cerrar en `completed` cuando la
verificación NO aprobó: ahora `{status: "failed", lastError:
"identity_not_verified", canRedispatch: false}` — cierra el ABIERTO 2026-09-08
de §2e (reserva 3195533); reservas cerradas antes del deploy conservan su
`completed` histórico. Requiere en el servidor: `php artisan migrate` +
`db:seed --class=RolePermissionSeeder`.*

**Tres endpoints** (token del PM):
- `POST /reservations/{r}/guests/{g}/verification/reset` — sin cuerpo. 200 →
  `{retiredAttempts, attemptsRemaining: 3}`. Lo ven PM y staff. 422 si el
  huésped ya completó.
- `POST .../verification/waiver` — `{reason}` OBLIGATORIO (10–1000 chars, no
  solo espacios). 201 con `waiver{uuid,status,reason,grantedAt}`. **Solo el
  DUEÑO de la cuenta** (403 para el resto). 422 codes: `guest_already_completed`,
  `waiver_guest_already_verified`, `waiver_already_active`,
  `guest_not_in_reservation` (404).
- `DELETE .../verification/waiver` — `{reason}` opcional. 403 no-dueño, 404 sin
  waiver activo, 422 si ya completó (**ocultar la acción, no solo manejar el
  422**: revocar tras completar reescribiría TRA/SIRE y contratos firmados).

**No hay endpoint "¿soy el dueño?"**: usar `user.isAccountOwner` del GET /user
(ya está en el auth-store del front).

**Portal — `status: "waived"` nuevo** (los 3 endpoints de verification): llega
con `currentStep: "form"`, `canRetry: false`, `attemptsRemaining: 0`. Decisión
de producto: **al huésped no se le dice NADA** — avanza como uno verificado, sin
cartel (fijado por test del backend que el `reason` nunca viaja al portal).
`waived` gana a `rejected`; si se revoca, vuelve a `rejected`. ⚠️ QA 3: en
ningún lugar la UI puede decir "verificado" para un exonerado — ni el portal ni
el panel (el backend nunca lo dirá).

**Panel — `identityWaiver` SIEMPRE presente** en ReservationGuestResource
(`GET /reservations/{uuid}/guests`), `null` sin exoneración:
`{uuid, status, reason, grantedAt, grantedBy}` (❌ `revokedAt` anunciado en la
v1 del doc: eliminado 2026-09-15, nunca pudo tener valor). **`reason` llega
`null` para quien no es el dueño** — staff ve QUE hay exoneración, no el texto.
Es el caso normal, no un error. El `reason` tampoco aparece nunca en el bloque
`verification` (test del backend lo fija).

**Panel — `identityDocument.imageFailures`** `{front, back}`: distingue
"documento sin reverso" (`images.back: null` + `imageFailures.back: null`) de
"reverso PERDIDO" (`imageFailures.back: {flow, reason, at}`) → aviso de
expediente incompleto, que hoy era un hueco silencioso.

**Árbol de acciones por huésped**: isCompleted → nada · waiver activo → chip
"Verificación exonerada" + grantedBy/At + reason (solo dueño) + Revocar (solo
dueño) · pending+isStale → Reiniciar (webhook perdido) · rejected+canRetry:false
→ Reiniciar + Exonerar (dueño) — EL caso que justifica todo · rejected+canRetry
→ Reiniciar opcional. La exoneración vive EN LA RESERVA, no en el huésped: no
cachear por guestUuid. El exonerado sigue obligado a formulario, contrato,
garantía y OTP. Al exonerar el backend manda correo al dueño (no lo dispara el
front). pt sin traducciones de interfaz (en/es; correos sí tienen pt).

## 2c-ter. ⚠️ Subida de documentos por el PM para un huésped exonerado — contrato 2026-10-15 (backend en `main`; front SIN implementar; NO verificado por curl)

*(Doc «Frontend — Subida de documentos por el PM para un huésped exonerado»,
plan `20261015_subida-documentos-huesped-exonerado.md`. Aditivo, sin migración.)*

- `POST /reservations/{r}/guests/{g}/verification/waiver/documents`,
  `multipart/form-data`: `front_image` (obligatoria) y `back_image` (la exige
  el tipo de documento: cédula sí, pasaporte no; el panel no lo sabe de
  antemano → 422 en `errors.backImage`). jpg/jpeg/png, máx 10 MB c/u.
  SÍNCRONO y lento (IA de recorte y orientación): estado «procesando» y sin
  doble envío.
- 200 `{message, processing: {front: {outcome: "cropped"|"original", rotation:
  0|90|180|270}, back: …|null}, guest: <fila de GET /reservations/{r}/guests>}`
  → reemplazar la fila del huésped sin recargar. `original` sigue siendo válido.
- Errores: 403 (no puede editar la reserva) · 404 (huésped ya no está) · 422
  `errors.frontImage|backImage` · 422 `{message}` sin exoneración activa
  (refrescar) · 422 `{success:false, errorType}` con `DOCUMENT_NOT_DETECTED`
  (+`failedFields: ["front"|"back"]`), `DUPLICATE_DOCUMENT`,
  `SERVICE_UNAVAILABLE` (las fotos anteriores siguen intactas). Mensajes
  traducidos.
- Botón: solo con `identityWaiver` no nulo, antes y después de `isCompleted`;
  `property_manager` y `property_staff`, no `read_only`; NO requiere ser dueño.
  Volver a subir REEMPLAZA; no hay borrar.
- `identityDocument.method` += **`pm-upload`** («Subido por el PM — sin
  verificar», nunca verificado) y clave nueva `identityDocument.uploadedBy`
  (nombre o `null`, siempre presente). `images.front/back` como siempre: no
  armar rutas a mano.
- `DELETE …/verification/waiver` ahora BORRA las fotos subidas por el PM: el
  diálogo de revocar debe avisarlo.
- El PDF de reporte ya enviado no se regenera solo: sugerir `POST
  …/property-automations/{a}/resend-pdf` (429 de 5 min; solo reserva completa).
- Una imagen con las dos caras se queda con UNA (el recorte); sin PDF.
- Portal: sin cambio de contrato, pero `DOCUMENT_NOT_DETECTED` en captura ahora
  SÍ se dispara (antes la IA aceptaba cualquier foto). El front ya lo maneja
  (`lib/document-capture.ts`, `VerifyScreen`); probarlo en real.
- ⚠️ Choque con el proxy: el contrato permite 10 MB por foto, pero el proxy
  `/api/guest` corta en 4 MB por PETICIÓN (§3). Reusar `prepareImageForUpload`
  + `exceedsProxyLimit` de `src/lib/image-upload.ts`, como §17 y la galería.
- ⚠️ El rol por usuario (`read_only`) no llega en la sesión: el front no puede
  ocultar el botón por rol con certeza; el 403 decide y se muestra su mensaje.

**Cómo quedó en el front (2026-10-20, tras auditoría):**
`reservationsService.uploadWaivedGuestDocuments` (`fetch` + `FormData`, sin
`Content-Type` propio, token + `localeHeaders`, 401 → `handleSessionExpired`;
recomprime con `prepareImageForUpload` y corta con `exceedsProxyLimit` — límite
oficial de Vercel 4,5 MB por petición, el repo usa 4 MB). La fila `guest` se
normaliza con `mapPanelGuest` y la tarjeta la REEMPLAZA (`replaceGuest`).
`lib/waiver-document-upload.ts`: `canUploadWaivedDocuments` (solo
`identityWaiver`) y `describeWaiverUploadError` (por estado, `errorType` y
claves de `errors` en camel/snake; 422 con solo `message` y 404 → refrescar).
`WaivedDocumentUploadDialog` aislado (frente obligatorio, reverso opcional,
vista previa, «Procesando…», sin doble envío, aviso del PDF).
`identityDocument.method` += `pm-upload` y `uploadedBy`; `describePmUpload` →
«Fotos del documento subidas por X el F · sin verificar». La pastilla sigue
«Verificación exonerada». Revocar avisa que se borran las fotos.

## 2c-quater. Motivos de rechazo para el PM y evidencia retenida — contrato 2026-11-26 (backend rama `fix/rechazos-textract-evidencia`, plan `20261126_rechazos-textract-evidencia-y-motivos.md`; ✅ DESPLEGADO en `guest.hit.tools`, comprobado 2026-11-30; front IMPLEMENTADO 2026-11-30 sin commit, plan `.claude/plans/20261130_rechazos-verificacion-evidencia.md`)

**Cómo quedó en el front:** lectura en `lib/verification-attempts.ts`
(`latestRejection` en `mapPanelGuest`; `getVerificationAttempts` con
`apiClient` `unwrapData: false`); `LatestRejectionCard` en la fila del huésped,
`VerificationAttemptDetail` (cuerpo de cualquier intento) y
`VerificationAttemptsSheet` (historial al abrir, plegable, pie solo con `meta`);
`AuthenticatedImage` `requireApiOrigin` + abort + idioma + `message` del 4xx;
portal: `failureMessages` en `verification-result.ts` gana sobre
`FAILURE_COPY`. ⚠️ Desde `localhost` NINGUNA foto protegida carga (documento
ni evidencia): el CORS del backend solo permite `https://app.hitguest.com`
(comprobado 2026-11-30). No es del front; verificar fotos en el dominio
desplegado.

**Portal (sin cambio de forma):** `verification.failureMessages[].message` y el
`message` del 422 del OCR son más precisos (`CRITICAL_FIELD_ERROR` nombra los
campos, `DOCUMENT_NUMBER_UNREADABLE` la etiqueta impresa,
`DOCUMENT_NUMBER_MISMATCH` repite el número REGISTRADO, nunca el leído). Los
códigos no cambian. `DUPLICATE_DOCUMENT` por número llega desde la primera
subida. Nada de lo del PM llega al portal.
⚠️ Trampa del front: el 422 de la subida ya muestra `e.message`, pero el camino
del reconciliador (`verification-result.ts` → `describeVerificationFailure`)
usa SOLO el copy local por `failureReason` y no lee `failureMessages`.

**Panel del PM:**
- `GET /reservations/{r}/guests` → cada huésped trae `latestRejection` (✅ la
  clave viene en todos; `null` salvo `currentStep: "rejected"` con intento de
  esta reserva). Misma forma que un elemento de la lista de intentos.
- `GET /reservations/{r}/guests/{g}/verification/attempts` (✅ 200, existe):
  `data[]` del más nuevo al más viejo + `meta {attemptsUsed, attemptsRemaining,
  maxAttempts, retentionDays}`. ⚠️ `apiClient` DESENVUELVE `data` y pierde
  `meta`. 404 con `message` si el huésped no es de la reserva.
- Intento: `id, createdAt, provider` (nombre visible, p. ej. «Advanced
  Verification»), `method` (`session`|`document_upload`), `sessionType`,
  `status`, `outcome` (`passed|in_progress|rejected|reset`), `countsAsAttempt`,
  `errorType`, `failureReason`, `guestMessages[{code,message}]` (lo que vio el
  huésped), `explanations[{code, meaning, action}]` (para el PM, ya traducido por
  `X-Locale`; lista porque Didit da varios), `detail`, `evidence`.
- `detail`: OCR propio = `{documentType, strategy, failedFields, numberLabel,
  numberSource, layoutCorrected, faceSimilarity, faceThreshold, duplicateOf
  (image|number), documentNumber {read, registered} | null}`; Didit = solo
  `{codes}` (✅ observado).
- `evidence {status: retained|unavailable|purged|none, retainedUntil, purgedAt,
  images {front, back, selfie}}` (URL absoluta o `null`). 30 días. ✅ Didit
  llega `none`.
- `GET …/attempts/{id}/evidence/{front|back|selfie}`: blob con el Bearer del
  PM (como `identity-documents`), `Cache-Control: private, no-store`,
  `reservation.view`. 404 con `message`: intento ajeno, purgada
  (`errors.verification_evidence.purged`) o lado no guardado (`…not_found`).

**Observado 2026-11-30 (cuenta de prueba, 40 reservas):** un solo rechazo, de
Didit (`in_review`, `document_not_approved`, `evidence: none`, `detail.codes`).
Su lista trae 2 intentos (`rejected` el nuevo, `passed` el viejo) con
`attemptsUsed: 1`. ⚠️ SIN PROBAR: ningún rechazo de Textract, así que el
endpoint de fotos sigue sin verificarse en vivo.

**Respuestas de backend (2026-11-30):**
- **Rostro:** escala 0–100 (Rekognition, 2 decimales, p. ej. `42.37`).
  `faceThreshold` hoy es siempre `60`. `FACE_MISMATCH` trae los dos (sin
  coincidencia, `faceSimilarity: 0`); `NO_FACE_DETECTED` los trae en `null`;
  cualquier otro rechazo o Didit, `null`.
- **URLs de evidencia:** absolutas, armadas con el host y el esquema con que
  se llamó a la API (prod `https://guest.hit.tools/...`). Se usan tal cual,
  sin fijar dominio. No son públicas ni firmadas (`auth:sanctum` +
  `reservation.view`): Bearer del PM y blob. ✅ Nuestro proxy
  `api/guest/[...path]` NO reenvía `Host` ni `X-Forwarded-*`, así que
  backend ve su propio host y las URLs salen con el origen de
  `CONFIG.API_URL_GUEST`. ⚠️ Si alguien agrega esos encabezados al proxy, las
  URLs saldrían con el dominio del front y se romperían.
- **Lista de intentos:** sin paginación. Tope técnico: los 50 intentos más
  recientes del huésped EN TODAS sus reservas, filtrados después por esta.
- **Número del documento:** backend NO exige solo dígitos (texto de hasta 30
  caracteres; compara quitando lo que no sea letra o dígito). El front NO
  juzga `read`: decide por `errorType`.
  - `DOCUMENT_NUMBER_UNREADABLE` = HIT no encontró un número (error de lectura
    de HIT, no del huésped); `read` trae el texto leído.
  - `DOCUMENT_NUMBER_MISMATCH` = se leyó un número y no coincide.
  - ❌ El JSON de ejemplo del documento (§3.2) muestra «CÉDULA DE CIUDADANÍA»
    como `MISMATCH`: era el comportamiento viejo. Hoy llega como `UNREADABLE`.
- **Pasaporte tras 2 rechazos por calidad:** se cuenta por `failureReason ===
  "document_image_quality"` (agrupa `LOW_QUALITY_IMAGE`,
  `CRITICAL_FIELD_ERROR`, `DOCUMENT_NUMBER_UNREADABLE` y los motivos de calidad
  de Didit; `document_glare` queda fuera), solo `cc`/`ti`. El portal NO puede
  contarlo exacto (solo ve el último motivo): backend lo está resolviendo de su
  lado. No implementar en el front hasta que llegue.

### Agregado 2026-11-29: `qualityRejections` y la sugerencia del pasaporte (front IMPLEMENTADO 2026-12-02, sin commit)

- ✅ `verification.qualityRejections` YA llega en producción: comprobado el
  2026-12-02 en `GET /reservations/{r}/guests` (todos los huéspedes traen la
  clave, entero). Cuenta los intentos gastados rechazados por
  `failureReason === 'document_image_quality'`; vuelve a 0 con el reinicio del PM.
  En el 422 de la subida OCR y en el bloque del portal: según la nota, sin curl
  propio (hace falta un huésped real rechazado).
- ✅ `GET /catalogs/identification-types?country=CO` trae `slug`: 3 `cc`,
  4 `ce`, 40 `passport`, 844 `rc`, 41 `pe`, 42 `pt`, 843 `ti`. Antes
  `getIdentificationTypesV2` lo descartaba; ahora lo mapea (minúsculas, `null`
  si no vino). Nunca decidir el tipo por el nombre.
- Regla (`shouldSuggestPassport` en `verification-failure-meta.ts`): `cc`/`ti`
  + `qualityRejections >= 2` + reintento → «Si tienes pasaporte, úsalo…» con el
  mismo enlace a `/identify` de `UNSUPPORTED_DOCUMENT_LAYOUT` (dentro del aviso
  de la captura en `VerifyScreen`). Solo el flujo OCR (`document_upload`): la
  cifra se lee del 422 (`readUploadVerification`); en Didit el huésped elige el
  documento en el widget — pendiente de que backend diga si aplica allí.
- Trampa: con OCR la pantalla completa de rechazo solo aparece SIN reintento, y
  `applyOutcome` (sondeo) es exclusivo de Didit: la sugerencia allí no se ve nunca.
- `failureReason` `document_expired` (vencido del OCR, antes
  `document_not_approved`) ya tiene texto en `FAILURE_COPY`; antes caía al genérico.

### ✅ Contrato 2026-12-07 (en producción 13:18 UTC): el registro de identidad nace con el resultado (front IMPLEMENTADO 2026-12-08, sin commit)

*(Plan backend `20261202_registro-identidad-nace-con-el-resultado.md`.)* Sin
cambios de endpoint ni de campos. Para los dos proveedores, la fila de
identidad en `automation-status`:
- sin resultado → `not_started`, sin registro;
- rechazo del proveedor → `failed`, `lastError: identity_not_verified`, no
  cobrable, costo 0;
- aprobado → `completed`, se cobra una vez.

**Nunca queda en `pending`.** Hay un solo registro por huésped y reserva: un
segundo rechazo lo actualiza y una aprobación posterior lo vuelve `completed`.
No dejan registro una sesión de Didit vencida o abandonada, una caída de AWS ni
una foto borrosa rechazada antes del OCR. El estado vivo sigue en el bloque del
huésped (`verification`, `latestRejection`, `/verification/attempts`).
`billable = 1` significa «se cobraría si se completa», no «se cobró».

- ✅ Verificado (solo lectura): el registro 107 de 01a22806 quedó `failed` con
  `lastError: "abandoned_timeout"` (texto en `automation-status`;
  `{message}` y `responsePayload.error` en `automation-records`), cerrado por
  `usage-records:cleanup-stale-pending` (48 h).
- **Front:** `abandoned_timeout` → pastilla «Sin completar» en tono `idle`, y el
  texto «El huésped no completó la verificación.». Aplica a la tarjeta
  (`getStatusMeta`), al historial (`recordStatusMeta`/`recordDetail`) y al
  semáforo de Operaciones (`automation-cells`, celda `idle`). El backend pide
  no mostrarlo como fallo.
- **Front:** `chargeLabel` del historial: `failed` → «Sin cargo»; `pending` →
  «Se cobra si se completa · X»; solo `completed` → «Facturable · X». Es el
  mismo criterio que `consumption-service`.
- Registros anteriores al cambio: el 127 (01a24dd1, prueba del 6-dic) sigue en
  `pending` hasta la limpieza nocturna; debería cerrarse en `abandoned_timeout`.

### ✅ Respuesta del backend 2026-12-08 tras la prueba de punta a punta (reserva de prueba 01a24dd1, «la 336»)

- **Incidente:** del 3 al 7 de diciembre (13:06 UTC) ningún link por correo
  salía: en el deploy del 2-dic faltó un archivo y la cola fallaba. En las
  reservas con email eso también frenaba el envío por OTA. Los envíos de esos
  días no se reenvían.
- **Dónde queda el rastro de un correo:** NO en `automation-records` (eso es
  solo para OTA y WhatsApp). Queda en `extra`: `checkinLinkSentAt` /
  `checkinLinkSentTo` al encolar y, después, `mailDeliveryStatus` (+
  `mailDeliveryStatusAt`) cuando confirma Mailgun. `checkinLinkSentTo` del PUT
  y el 200 del reenvío significan «encolado», no «entregado».
- ✅ Verificado el 2026-12-07 (15:50–15:52 COT): reenvío manual + PUT →
  `checkinLinkSentAt` y luego `mailDeliveryStatus: "delivered"`. El PUT con el
  mismo email en mayúsculas no envía nada (los dos campos en `null`), y el
  backend guarda el email en minúsculas.
- ⚠️ `mailDeliveryStatus` no se limpia al encolar un envío nuevo: se vio
  `mailDeliveryStatusAt` (15:51) ANTERIOR al último `checkinLinkSentAt` (15:52).
  Ese «delivered» era del envío anterior. Comparar las dos fechas antes de
  afirmar que el último envío se entregó.
- **Foto borrosa:** dejar `ocr_rejected` / `currentStep: rejected` con
  `canRetry: true` es lo esperado. El panel tiene `latestRejection.countsAsAttempt:
  false` y `errorType: "DOCUMENT_IMAGE_BLURRY"` para mostrar algo más suave
  que «Verificación con incidencia» (propuesta del backend: «Foto borrosa,
  puede reintentar»). **Front IMPLEMENTADO 2026-12-08 (sin commit), verificado
  con un rechazo real:** `isBlurryRetry` (en `lib/verification-attempts.ts`)
  exige las dos señales (un `countsAsAttempt` nulo no cuenta). La pastilla dice
  «Foto borrosa · puede reintentar» en tono `info`, solo en `ocr_rejected`/
  `rejected` y con `currentStep: "rejected"` (falla cerrada). La tarjeta pasa a
  `info` con «Foto borrosa · no contó como intento». El diálogo de exoneración
  no cambia: solo se ofrece con `canRetry: false`, que no se da en este caso.
- **Registro de Textract en `pending`** (id 127, 0,25 USD): solo se cobra si el
  huésped aprueba. La corrección (no crear el registro antes de la subida) sale
  en el próximo deploy. El precio real de Textract es 0,25 USD por registro.

### ⚠️ Contrato 2026-12-01: foto borrosa rechazada antes del OCR (`DOCUMENT_IMAGE_BLURRY`) (front IMPLEMENTADO 2026-12-07, sin commit; NO verificado contra el backend)

*(Plan backend `20261201_foto-borrosa-antes-del-ocr.md`.)* La subida de
documentos responde 422 `errorType: "DOCUMENT_IMAGE_BLURRY"` con `failedFields:
[{field: "front_image" | "back_image", reason: "BLURRY"}]`. El `message` ya
viene traducido y dice qué foto repetir. **No gasta intento**:
`attemptsRemaining` no baja y `qualityRejections` no sube (no dispara la
sugerencia del pasaporte). Tras dos rechazos seguidos el backend lee la tercera
igual, y esa sí cuenta. El reverso del pasaporte nunca se revisa. El backend
mide la foto reducida a 400 px; nuestra compresión a 1800 px está por encima
del mínimo de 800.

- ❌ Antes del front, el `errorType` desconocido caía en «all»: conservaba la
  foto borrosa y la reenviaba. A la tercera, el huésped perdía el intento que
  el backend le quería cuidar.
- Front: `DOC_ERROR_UI.DOCUMENT_IMAGE_BLURRY` con alcance `sides` (quita SOLO la
  cara señalada; conserva la otra y la selfie). `readFailedSides` acepta
  `front_image`/`back_image` además de `front`/`back`. Sin `failedFields`
  reconocibles, se quitan las dos. El recuadro de la cara a repetir dice «Esta
  foto salió borrosa. Tómala de nuevo.».
- «Reabrir la cámara» no se puede sin un toque del huésped (el navegador lo
  exige): se deja el recuadro listo y marcado. La vista previa
  (`ui/photo-preview.tsx`) tiene «Tomar otra», que sí abre la cámara con el
  toque.
- Panel del PM: `countsAsAttempt: false` ya se muestra («No contó como
  intento.»). No hay nada que cambiar.

### ⚠️ Contrato 2026-12-03: `PUT /reservations/{uuid}` dice si salió el link al email nuevo (front IMPLEMENTADO 2026-12-07, sin commit; NO verificado por curl)

*(Plan backend `20261203_put-reserva-devuelve-envio-link.md`, sin migraciones.)*
La respuesta trae `checkinLinkSentTo` y `checkinLinkSkipReason` **al lado de
`data`**, siempre presentes (aunque en `null`). Por eso
`reservationsService.update` pide `unwrapData: false`: el desenvolvido por
omisión los descartaba. Devuelve `{reservation, checkinLink}`.

- `checkinLinkSentTo` = el link quedó en cola, solo por correo y sin costo.
  Los dos en `null` = el PUT no tocó el link (no cambió el email, no venía o
  se borró): no se dice nada.
- Motivos: `CHECKIN_NOT_ALLOWED`, `CHECKIN_COMPLETED`, `STAY_ENDED`,
  `PROPERTY_INACTIVE`, `LISTING_INACTIVE`, `LINK_DELIVERY_NOT_CONFIGURED`,
  `SCHEDULED`. Los textos están en `lib/save-checkin-link.ts`. Un motivo
  desconocido cae al genérico, nunca al código crudo. `SCHEDULED` no trae los
  días: no se inventa el número.
- ❌ No usar `data.extra.checkinLinkSentTo` para este aviso: lo escribe el
  envío en segundo plano y en la respuesta del PUT puede ser la dirección
  anterior.
- En pantalla (`ReservationDialog`): «sent» o `SCHEDULED` = aviso de éxito con
  la línea; un motivo de «no se envió» = advertencia de 8 s (la reserva sí se
  guardó). El texto del interruptor en edición decía «Guardar cambios no
  vuelve a enviar el link», que ya es falso: ahora explica que al agregar o
  corregir el email se envía por correo.

### Observado 2026-12-02: identidad de Textract en `pending` = esperando al huésped (front ajustado; backend PREGUNTADO)

✅ Leído en vivo (reserva 01a22806, solo GET): `automation-status` devuelve la
identidad `textract` en `pending` desde el 29 nov 10:58 (registro 107,
`billable: true`, sin `lastError`), un minuto después del link (10:57). Mientras
tanto `GET /guests` dice `verification.status: "not_started"`, `startedAt: null`,
y la reserva está «Abandonada». El backend crea el registro cuando el huésped
llega al paso de verificación, antes de subir nada. Textract es síncrono (el 200
ya es la aprobación), así que ese `pending` solo puede ser «esperando al huésped».

Front (`useAutomationStatus` / `AutomationStatusList`): «Actualizando…» ya no lo
enciende el sondeo de fondo, solo «Refrescar», y el sondeo se espacia si nada
cambia: 10 → 20 → 40 → 60 s (`nextPollDelay`), con un error también. Cualquier
acción del PM vuelve a 10 s. Verificado en navegador contra esa reserva: consultas
a los 2, 12, 33 y 73 s. Antes un panel abierto consultaba cada 10 s durante días,
y varias pestañas llegaban al 429.

❌ No se deduce «esperando al huésped» cruzando `/guests` en el front: sería una
máquina de estados paralela. Pedido al backend: no crear el registro (ni marcarlo
cobrable) hasta la subida, o darle un estado propio, y cerrarlo al expirar o al
abandonarse la reserva.

## 2d. Verificado ≠ check-in completado (columna CHECK-IN de la lista)

✅ **Son dos ejes distintos del contrato, y confundirlos ya costó un bug**
(2026-08-19: un huésped recién verificado por OTP se mostraba «0 de 1
verificado»).

| Dato | Dónde vive | Qué mide |
|---|---|---|
| `progress.completed` | portal `GET /checkin/{uuid}` | huéspedes con `isCompleted` — **check-in terminado** |
| `registeredGuests[].verification` | portal, objeto aparte por huésped | **identidad superada** |
| `completedGuests` (o `progress.completed`) | `GET /reservations` | completados — ⚠️ ninguna de las claves candidatas está confirmada contra un payload real |

El tracker del backend lo advierte textual: *«es esperable ver `isCompleted:true`
junto a `verification.status` distinto de `completed`»*.

**Por qué el OTP no completa el check-in**: verificar el código solo entrega el
`verificationToken`; después siguen el formulario y `/main/complete`. Un huésped
verificado con `completed: 0` es un estado **normal**, no un error.

⚠️ **`GET /reservations` NO expone un conteo de verificados.**
`/automation-status` tampoco: trae el `status` de las 2 filas de identidad y los
flags `reservationCheckinCompleted` / `mainGuestCheckinCompleted`, pero nada por
huésped. **El portal es la única fuente**, y es público con el app token — por eso
`getGuestVerificationCount()` lo consulta por reserva en la lista.

**Reglas que se derivan** (implementadas en `automation-cell-meta.ts` y
`reservations-service.ts`):

1. **El sustantivo tiene que decir de qué eje habla**: «X de Y completados» o
   «X de Y verificados», nunca uno con el número del otro.
2. **`null` ≠ `0`**: un conteo no reportado devuelve `null`/`undefined` y la
   celda cae a su etiqueta binaria en vez de afirmar que no ha llegado nadie.
3. **El denominador de verificación son los REGISTRADOS, no `totalGuests`** (que
   es el cupo): «1 de 1 verificado» con 1 registrado de 3 permitidos es la
   verdad; «1 de 3» insinuaría que faltan dos que ni se registraron. *(Vigente
   solo donde se muestre verificación — hoy el detalle de la reserva.)*
4. **Un check-in forzado (`status_reservation_id = 30`) NO cuenta como
   verificado.** El backend fuerza `isCompleted: true` sin tocar `verification`,
   así que el `status` explícito manda sobre el flag. Solo cuando el backend no
   manda un status reconocible, el completado alcanza para darlo por verificado.

**Decisión de producto (Didier, 2026-08-21): la columna CHECK-IN de la lista
habla SOLO de check-ins completos.** La variante del 2026-08-19 que mostraba
«N de M verificados» mientras nadie completaba se retiró: la columna se llama
CHECK-IN y el tablero de operaciones cuenta check-ins terminados, así que un
huésped verificado sin completar cuenta como cero («0 de 1 completado»). Con
eso se eliminó también `getGuestVerificationCount()` y la consulta al portal
por cada fila de la lista — el conteo de completados ya viene en
`GET /reservations`. Los dos ejes del contrato SIGUEN siendo distintos (todo lo
de arriba vale); lo que cambió es qué eje muestra la lista. La verificación por
huésped se consulta en el detalle de la reserva (§2b).

## 2g. Edición de reservas del PM — contrato reescrito por backend el 2026-08-24

*(del handoff del 2026-08-24, suite backend 1519/0; ⚠️ no reverificado por curl)*

`GET|PUT|PATCH /reservations/{uuid}`, `GET|POST /reservations`:

1. **Origen a nivel reserva (🆕, responde nuestro pedido del 2026-08-19):**
   `isImported: bool` (la creó una integración), `importSource: "calry"|"kunas_pms"|null`,
   `syncedAt: ISO|null`. Los dos primeros son retroactivos; **`syncedAt` es
   forward-only**: `null` = «no sabemos», NUNCA pintarlo como «sin sincronizar»
   si `isImported` es true. `source` sigue siendo el canal comercial, no el
   origen técnico.
2. **PUT no rechaza reservas sincronizadas** (confirmado: nada mira el origen).
   El 422 fantasma de `externalId` contra una cancelada gemela quedó corregido
   en backend. `externalId`: si se manda debe traer valor — **omitirlo está
   bien** (clave para editar sin regenerar códigos).
3. **Round-trip GET→PUT ya es fiel**: el request acepta las formas anidadas
   (`statusReservation:{id}`, `listing:{uuid}`, `mainGuest:{uuid}`,
   `source:{id}`) además de las planas; la plana GANA si van las dos.
   `mainGuest: null` reenviado NO borra el huésped; `guestUuid: null` explícito
   SÍ. `extra` se mergea, y cinco claves se descartan si se mandan
   (`calryRecord`, `kunasPmsRecord`, `syncedAt`, `manualEdits`,
   `overwrittenEdits` — propiedad del backend).
4. **Qué pisa el PMS**: solo el webhook `reservation.updated`, y solo 6 campos
   (`arrivalDate`, `departureDate`, `totalGuests`, `totalPrice`, `currency`, y
   `source` si el payload trae canal). `emailGuest`/`mainGuest`/status/
   `externalId`/`listing` y el resto de `extra` NUNCA. Los imports por polling
   no pisan nada y no hay cron. Decisión de producto: el PMS gana, no se
   bloquea la edición — pero queda rastro: `extra.manualEdits`
   ({campoCamel: ISO}) y `extra.overwrittenEdits[]`
   ({field SNAKE_CASE, previous/incoming strings para mostrar,
   manuallyEditedAt, overwrittenAt, source}; máx 20; solo conflictos reales).
   ⚠️ Colateral: si el PMS BAJA `totalGuests`, la reserva puede pasar a
   completada de golpe y disparar automatizaciones facturables.
5. **Errores del PUT**: 422 camelCase con envelope estándar; **hay DOS shapes
   de 404** (el de binding trae clave `error` extra; una reserva CANCELADA
   devuelve ese 404, no un 200 con `deletedAt`); 403 nuevo al mover la reserva
   a un listing de otro cliente; 422 nuevo en `arrivalDate`/`departureDate` si
   una sola fecha queda incoherente contra el valor GUARDADO; 422 nuevo en
   `listingId` al mover a un listing sin automatizaciones de identidad activas
   (main y secondary). Mensajes localizados (en/es; pt cae a fallback) — se
   muestran tal cual.
6. `totalPrice` llega como **string** (`"1250.00"`); `deletedAt` no aparece en
   una reserva viva (es `when`, no null); `mainGuest` presente pero `null` sin
   huésped; `restore` omite los contadores.

**✅ Corregido e implementado en frontend el 2026-08-27** (pendiente de
deploy): el diálogo de edición ya NO regenera `externalId` ni fuerza
`statusReservationId: 27` (ambos se mandan solo al crear); los 422 de campo se
anclan al control real del formulario con el mensaje del backend tal cual
(`lib/reservation-edit-errors.ts`); el origen se lee con
`lib/reservation-origin.ts` (tri-estado `originKnown` — «creada manualmente»
solo con `false` explícito; `syncedAt` null simplemente no se muestra) y se
pinta en el detalle («Importada desde Calry · última sincronización») + aviso
ámbar no bloqueante al editar una importada; `extra.overwrittenEdits` se lee
tolerante por fila (campo desconocido muestra su clave, fila malformada se
descarta sin tirar la lista) y el detalle muestra «El PMS revirtió N cambios».
La lista conserva `origin` en el tipo aunque aún no lo pinte.

## 2h. `GET /reservations` → 202 `reservations_not_ready` (sincronizando)

✅ Observado en producción (2026-10-08 y de nuevo 2026-11-18): mientras corre una
sincronización, CUALQUIER página de `GET /reservations?page=N` puede responder
**202** con cuerpo `{ message }`. No es una lista vacía ni un error.

Cómo lo trata el front (`reservations-service.ts`, `lib/not-ready-retry.ts`,
`lib/load-policy.ts`):
- Una página en 202 lanza `ReservationsNotReadyError(body, page)` y cancela las
  demás: **nunca se entrega una lista parcial**. El `page` va en el error y en
  su `message` («reservations_not_ready (page 3)»): ya no hace falta ir a
  Network para saber qué página fue.
- El reintento repite **la lista completa** (las reservas se mueven entre
  páginas mientras sincroniza), 3 veces cada 2,5 s (`NOT_READY_RETRIES`,
  `NOT_READY_RETRY_MS`), tanto en Operaciones (`useCachedLoad`, modo `retry`)
  como en el Tablero (`loadWhileNotReady`). **Los reintentos automáticos de los
  dos usan `reservationsCache.load()`**, que comparte una petición en curso del
  otro consumidor en vez de cancelarla; `refresh()` queda solo para acciones y
  eventos que invalidan de verdad (`reservationCreated`, el botón de refrescar).
  Con Tablero y Operaciones montados, un 202 produce exactamente dos
  peticiones y ninguna cancelada (prueba en `useBillingData.test.tsx`). La
  espera se corta en el acto al desmontar, pulsar «Reintentar» o empezar otra
  carga.
- Un 202 **no pasa por `console.error`** en ninguna capa: un solo
  `console.info` por intento con página y número de intento. Agotados los
  reintentos queda «sincronizando» con el reintento manual; con datos
  anteriores, se conservan y se avisa.

## 2e-bis. Reserva manual: el link de check-in NO sale solo — lo pide el front

⚠️ *`API_DOCUMENTATION.md` («Envío automático: al importar una reserva de
la propiedad»); no reverificado por curl. Reporte de Ricardo 2026-10-08: «este
link le debió llegar al correo del guest».*

- **Según la documentación** (⚠️ no verificado contra producción), el backend
  envía el link por sí solo **solo al importar** (PMS, iCal), y `POST
  /reservations` no tiene flag de envío. Es una HIPÓTESIS documental hasta que
  pase la prueba de doble envío de abajo. El repo lo documentaba desde mayo («`sendLinkNow` existe en UI
  pero no se envía») y el diálogo igual anunciaba «Se enviará el link».
- **Implementado 2026-10-08 — ⚠️ PENDIENTE de prueba integrada:** con la
  casilla marcada, el front llama `POST /reservations/{uuid}/send-checkin-link`
  (§3.6 del contrato WhatsApp, sin body: el backend usa el correo del huésped y
  enruta por los canales configurados) con el uuid de la respuesta del POST.
  ⚠️ Trampa que ya costó una versión rota: `apiClient` DESENVUELVE `data`, así
  que el `{data: {reservation: {uuid}}}` documentado llega al código como
  `{reservation: {uuid}}` — probar siempre contra la forma que entrega el
  cliente, no contra el JSON crudo. Si el envío falla, la reserva queda creada y
  el aviso dice POR QUÉ no salió (mensaje del backend) en vez de prometer nada.
- ⚠️ **Antes de desplegar: descartar el doble envío.** Que el doc solo hable de
  envío automático «al importar» no demuestra que `POST /reservations` no
  dispare otro proceso, y un segundo WhatsApp es un segundo cobro. Prueba con
  token de PM: crear una manual con la casilla APAGADA, esperar 2 min y leer
  `GET /reservations/{uuid}` → `extra.checkinLinkSentAt` debe seguir `null` y
  `GET /reservations/{uuid}/automation-records` sin registro del link; luego
  crear una con la casilla ENCENDIDA → exactamente UN registro del link.
- La ficha de la reserva se relee tras un reenvío exitoso: antes seguía
  diciendo «Todavía no se ha enviado» (lo que se reportó como «caché del front»).
- ⚠️ Pendiente: confirmar por curl que el 201 trae `data.reservation.uuid`; si
  no lo trae, el aviso manda a reenviar desde la ficha (no inventa nada).

## 2f. Integración Airbnb iCal (contrato del 2026-09-04, backend implementado)

⚠️ *Del documento de backend; no reverificado por curl. Lo esencial:*

- **Conectar**: `POST /integrations` de siempre con el provider "Airbnb iCal"
  (resolver su id por `GET /providers` — NUNCA hardcodear; el doc usa 5320 como
  ejemplo). `parameters: {}` obligatorio aunque vacío. `statusProviderId: 10`
  = interruptor maestro que silencia todos los feeds sin borrar config.
- **Feeds**: CRUD en `/ical/feeds` (+ `POST {uuid}/sync` → **202** encolado, y
  `GET {uuid}/message-template`). Shape: `{uuid, listingUuid, sourcePmsId:100,
  icalUrl, statusRecordId (6/7), lastSyncedAt, lastSyncError}`. El POST registra
  el `externalListingId` como identificador externo del listing y dispara sync
  inmediato. PATCH solo acepta `icalUrl`/`statusRecordId` (el resto inmutable a
  propósito). DELETE = soft, NO borra reservas importadas. 422s: icalUrl
  (https / host / duplicado), externalListingId (no coincide con la URL — la
  defensa contra importar reservas ajenas), o message solo (integración no
  conectada). `lastSyncError` distingue "sin reservas" de "feed roto".
- **Plantilla de mensaje**: `message` va en el communications_locale de la
  property (NO sigue X-Locale — lo lee el huésped); `instructions` sí siguen
  X-Locale. No armar la URL del check-in en el front. `[código de confirmación]`
  se reemplaza con el menú Shortcodes de Airbnb. ❌ «programar ≥1h después de
  reservar» era una recomendación del doc que el front convirtió en aviso
  prohibitivo; **corregido 2026-09-22**: «inmediatamente después» funciona,
  porque el link no depende del sync y el portal responde `pending_sync` +
  Reintentar mientras tanto. ⚠️ El front YA NO pinta `instructions` del backend
  (decía «Menú > Mensajes > Mensajes programados», ruta que no existe en el
  Airbnb actual): los pasos son copy propio en `AirbnbIcalPanel.tsx`
  (Mensajes → engranaje → Administra tus respuestas rápidas → Crear → Hora
  personalizada · Reservación confirmada). Pedido a backend: corregir o retirar
  `instructions`.
- **Portal**: `portalStatus: "pending_sync"` (HTTP 200) en la ruta externa
  cuando la reserva aún no sincronizó — se resuelve solo en <30 min, merece
  botón Reintentar. La ruta externa ahora tiene rate limit 60/min → manejar 429.
- **`requiresGuestCountDeclaration: true`** en `reservation` del portal: el
  identify del huésped PRINCIPAL debe incluir `totalGuests` (mismo request, no
  hay endpoint aparte a propósito). Errores en `errors.totalGuests` (faltante /
  min:1 / "hasta :max"). De un solo uso: tras declarar pasa a false. Reservas de
  Calry/Kunas/manuales nunca traen el flag.
- **`checkinLinkWhatsappTo` vs `…SentTo` (2026-09-30)**: el doc escribe
  `checkinLinkWhatsappTo` pero el de email es `checkinLinkSentTo`; sin curl, el
  lector acepta las dos formas (y snake_case). Confirmar cuál llega.
- **Aviso de edición (2026-09-30, pedido de Ricardo 09-26)**: una reserva iCal
  NO es de PMS. El aviso ámbar del diálogo de edición se decide por
  `importSource` (`describeImportedReservationNotice`): en `ical` dice que solo
  las fechas vienen del calendario y que huéspedes, valor y moneda se registran
  en HIT; en Calry/Kunas conserva el aviso de los 6 campos del webhook (§2g.4).
- **Reserva importada**: `importSource: "ical"` (tercer valor), `emailGuest:
  null` es lo normal, `totalGuests: 0` = sin declarar, `extra.
  capacityDeclarationRequired` (informativo) y `extra.priceUnconfirmed`
  (accionable: TRA no corre — registro failed con `responsePayload.error:
  "price_unconfirmed"`, misma forma que insufficient_balance). Se limpia SOLO
  enviando `totalPrice` por PUT (incluso `0` explícito vale); mandarla en
  `extra` se descarta. El PM corrige capacidad con el PUT de siempre.

## 3. Portal de check-in

Rutas públicas (protegidas solo por lo impredecible del UUID), autenticadas con
el **app token**. Trampas que ya costaron bugs:

- **`portalStatus` llega con HTTP 200.** Una reserva cancelada o eliminada
  responde `200 {"portalStatus":"cancelled"}` **sin** `reservation`,
  `progress` ni `registeredGuests`. Decidir por el status HTTP rompe la pantalla.
- **`forceCompleted`**: con `status_reservation_id === 30` el backend pisa
  `isCompleted: true` en todos los huéspedes sin tocar `verification`. Los dos
  campos pueden contradecirse legítimamente.
- **`/identify` devuelve cuatro formas de `verification`**, no dos:
  `session`, `document_upload`, `contact_challenge` y `verified_ok`.
- **`isMainGuest` puede volver `false`** aunque se haya pedido `true`, en
  silencio, si ya existe un titular. Usar siempre el valor de la RESPUESTA.
- **El proveedor de verificación se configura por `guest_type`.** No existe la
  regla «principal = Didit, secundario = Textract»; cualquier combinación es
  posible.
- **`/main/complete` tiene dos formas de éxito**: con proveedor asíncrono
  responde `{status: "pending_signature"}` y el titular queda INCOMPLETO hasta
  el webhook; con síncrono responde sin campo `status`.
- **`uploadSecondaryDocuments` usa otro shape de error**
  (`{success, errorType, message, failedFields}`), distinto al `{message}` del
  resto del portal.
- **La descarga del contrato se habilita SOLO por `signedContractUrl`.**
  `status: "signed"` se pone antes de que el PDF exista.
- **`/verify/result` es la ÚNICA fuente de `verificationUrl`.** El portal no lo
  expone. Sin esa llamada no hay forma de lanzar la sesión KYC — no quitarla del
  ciclo de sondeo. El backend lo diseñó explícitamente para polling continuo (no
  tiene gate de `checkinAllowed`).

Toda la máquina de estados de `verification` se resuelve con
`lib/verification-result.ts` (`normalizeVerificationResult`). **Es el único
criterio válido de "verificado"** — hubo cuatro criterios distintos conviviendo y
provocaba esperas de 3 minutos sobre huéspedes ya completos.

### ✅ Todo lo que sale del navegador pasa por el proxy `/api/guest` — y Vercel lo corta en 4 MB

✅ **Medido contra producción el 2026-10-08** (`app.hitguest.com`), reporte de
Ricardo: la subida de documentos (§17) fallaba con «Error en la solicitud» y el
backend **no registraba ninguna llamada**.

```bash
# cuerpo multipart de N MB contra el proxy (sin token: el proxy pone el app token)
curl -s -o /dev/null -w "%{http_code}\n" -X POST \
  "https://app.hitguest.com/api/guest/checkin/<r>/secondary/<g>/documents" \
  -F "front_image=@probe.bin;type=image/jpeg;filename=front.jpg"
# 0,2 · 1 · 2 · 3 · 3,5 · 4,0 MB → 422 del backend (llegó)
# 4,3 · 4,6 · 6 MB            → 413 {"error":{"code":"413","message":"Request Entity Too Large"}}
```

- El 413 lo emite el **borde de Vercel** antes de ejecutar la función: ni el
  proxy ni el backend lo ven, y su cuerpo trae el mensaje en `error.message`,
  no en `message` — por eso `buildHttpError` caía al genérico.
- La documentación de Vercel dice 4,5 MB; el tope efectivo es **4 MB** por
  petición (`PROXY_REQUEST_BODY_LIMIT_BYTES`, `src/lib/image-upload.ts`).
- Aplica a TODA subida del navegador: §17 (tres fotos), las fotos en base64 que
  el formulario del huésped mete en el JSON de `/complete` (base64 pesa 33 %
  más), la galería de propiedades (`POST /properties/{uuid}/images`, hasta 10
  archivos en UNA petición) y el logo (ya limitado a 2 MB).
- **Cómo quedó en el front (2026-10-08):** `prepareImageForUpload` recomprime
  en el navegador (JPEG, lado mayor 1800 px, objetivo ≤ 1 MB; orientación EXIF
  la aplica el propio navegador al decodificar) y, si no puede, manda el
  original; el total se compara contra el tope ANTES de enviar; un 413 muestra
  «Las fotos pesan demasiado…» y conserva las fotos; la galería se recomprime
  (2000 px) y se envía en lotes que quepan. El límite de 10 MB por foto que
  tenía `VerifyScreen` era ficción: nunca pasaba de 4 MB en total.
- ⚠️ Sin verificar: que Textract/Rekognition acepten igual una foto de 1800 px
  (debería: AnalyzeID trabaja bien desde ~1000 px). Si sube el rechazo por
  `LOW_QUALITY_IMAGE` tras el deploy, subir `UPLOAD_IMAGE_MAX_DIMENSION`.
- **Nota de backend 2026-12-01 (C6/P0-1, «fotos que nunca llegan»):** pedía
  justo lo de arriba (ya estaba desde f0129dd). Su dato «el backend nunca
  recibió más de 4,00 MB» coincide con nuestro tope, así que no prueba un 413.
  El paso 1 (logs de Vercel del 29 nov) no se puede hacer: los logs duran
  aproximadamente 1 h y `app.hitguest.com` sigue en quantixdsoftware. Lo que
  se cerró en el front (2026-12-02):
  - el tope baja a **3,5 MB** (`PROXY_REQUEST_BODY_LIMIT_LABEL` en los
    mensajes);
  - `createImageBitmap(file, {imageOrientation: "from-image"})` como segundo
    intento si `<img>` no decodifica;
  - si aun así no se reducen, el aviso «pesan demasiado» queda en pantalla
    (antes era solo un toast);
  - la subida va por `XMLHttpRequest`: se corta si el envío no avanza en 30 s
    (`UPLOAD_STALL_TIMEOUT_MS`; el backend no recibió nada, así que reintentar
    es seguro). Una vez enviadas las fotos, la espera de la respuesta tiene un
    tope de 330 s (`UPLOAD_RESPONSE_TIMEOUT_MS`), mayor que los 300 s por
    defecto de la función de Vercel: Vercel corta primero con un 504.
    ❌ Un reloj total de 120 s (primera versión) se descartó en la revisión:
    cortaba a las redes lentas y dejaba reintentar con un OCR todavía en
    curso (doble cobro). Medido en Chrome: «enviado» para el navegador es
    «entregado a la red» (el avance saltó de 48 KB a 900 KB), por eso hace
    falta el tope de la respuesta;
  - un corte de red, el tiempo vencido o un 5xx **sin JSON** (502/504 de
    Vercel) pasan a `UPLOAD_NETWORK_ERROR` / `UPLOAD_TIMEOUT` con un mensaje
    en español, y se pueden reintentar con las mismas fotos. Antes llegaba
    «Load failed» en inglés o «Error en la solicitud».

  Un 5xx del backend trae JSON y conserva su `errorType`; el 413 sigue en su
  propia rama. ❌ Se descarta subir directo al backend sin pasar por el proxy:
  el proxy pone `APP_API_TOKEN`, que no puede llegar al navegador.

### `documents[]` del portal = documentos de la PROPIEDAD, no de la reserva (2026-10-14)

⚠️ Reporte con captura: la pantalla de éxito mostraba cuatro «Contrato»
iguales. `GET /checkin/{uuid}` lista los documentos ACTIVOS de la propiedad
(`Agreement | Rules | Instructions | Privacy Policy`); con un contrato por
canal hay varios `Agreement`. El de la reserva lo elige
`ContractSignatureResolver` y es el único que acepta `/main/sign` (referencia
§13: «`document_uuid` coincide EXACTO con el que el resolver eligió»). Se lee
de `contract/preview` → `agreement.uuid` (§5) o de `contract.documentUuid` si
el portal lo trae. **Front (2026-10-14, corregido tras auditoría):**
`selectReservationDocuments` distingue TRES resultados que no se colapsan:
`selected` (solo ese `Agreement`), `none` (sin contrato digital o
`guarantee_only` con `agreement: null` → ningún `Agreement`) y `unknown`
(`contract/preview` falla, p. ej. 422 «Check-in is not available» en una
reserva cerrada → ningún `Agreement`: mostrarlos fue el bug). Con
`signedContractUrl` no se lista la copia sin firma (la firmada va aparte) ni
se consulta el preview. Contrato = `type: "Agreement"` o `isContract: true`.
Los documentos de otro tipo se muestran siempre; se filtra antes del `render`.

### ✅ `portalStatus: "abandoned"` existe (curl 2026-10-14)

`GET /checkin/01a117e4-…` de una reserva en estado 859 (Abandonada) responde
`200 {portalStatus: "abandoned", message}`. Ningún documento lo lista (solo
`cancelled`, `deleted`, `pending_sync`). El front no se rompe:
`PortalStatusScreen` degrada a «Reserva no disponible» con el `message` del
backend. ⚠️ Preguntar por `incomplete` (860) y si hay más.

### Payload del portal observado en reserva completada (✅ 2026-08-21)

`GET /checkin/01a015e0-…` (reserva MANUAL-QK3ZSY, completada el día anterior):

- Claves raíz: `contract, documents, progress, registeredGuests, reservation`.
- `reservation` = `{arrivalDate, checkinAllowed, departureDate,
  totalGuestsAllowed, uuid}` — **NO trae `reference`**.
- `documents[]` = `{uuid, type: "Contrato", name: null}` — `name` puede ser
  null; el código que muestre documentos no puede asumirlo string.
- `contract.signedContractUrl` es una **ruta relativa**
  (`/api/v1/checkin/{uuid}/contract/signed`), no una URL absoluta de storage.
- El backend ve las llamadas del portal **desde la IP del serverless de Vercel**
  (proxy BFF del frontend): `cf-connecting-ip` AWS + `cf-ipcountry: US` en sus
  logs NO son el huésped (concuerda con el hallazgo del UA `node` en §2).

⚠️ **ABIERTO — portal durante la transacción de completar.** Incidente
2026-08-20 16:44:36Z: `/main/complete` respondió 200 y el huésped vio el error
boundary del segmento checkin en el mismo minuto (render de `/success` reventó).
Un día después el mismo portal renderiza perfecto. No está verificado qué
devuelve `GET /checkin/{uuid}` en los segundos en que la firma/complete y sus
automatizaciones síncronas todavía están escribiendo (¿payload parcial sin
`progress`/`registeredGuests`? ¿`signedAt`/`type` con shape transitorio?).
Pregunta concreta para backend; mientras tanto el frontend no puede asumir que
un 200 del portal trae siempre el shape completo.

**Mitigado en frontend (2026-08-21):** `lib/portal-payload.ts`
(`classifyPortalPayload` + `assertRenderablePortal`) valida en el borde de los
DOS servicios (`checkinService.getPortal` y `checkinServerService.getPortal*`)
el piso que revienta el render — `reservation.uuid` string, `progress` objeto,
`registeredGuests` array — y trata un 200 malformado como fallo de red (lanza),
reusando los catch/fallback que cada llamador ya tenía. `portalStatus` sigue
pasando intacto. Los crashes del segmento ahora dejan rastro: `error.tsx` emite
un beacon a `POST /api/client-error` (log server-side con ruta y user-agent) y
muestra el `digest` como referencia en pantalla.

### ⚠️ Importación de Kunas: tipo de propiedad y fotos — nota 2026-12-17 (front: sin cambios necesarios, revisado 2026-12-19; NO verificado por curl)

*(Plan backend `20261217_kunas-tipo-propiedad-y-fotos.md`. Responde por qué
toda importada era «Hotel» y por qué Casa Veranera Guatapé no tenía fotos.)*

- **Tipo de propiedad:** sale del tipo en Kunas (House → Casa, Hotel →
  Hotel). Si Kunas usa un tipo que HIT no tiene («Villa»), la respuesta trae
  `"propertyType": null`.
  - `PATCH` con `propertyTypeId: null` → 422. Sin tipo elegido, el campo se
    omite.
  - `POST /properties` sigue exigiendo el tipo.
  - El filtro `propertyTypeId[eq]` no encuentra una propiedad sin tipo.
- **Fotos del alojamiento:** `thumbnailUrl` (primera foto de su categoría) y
  la galería en `extra.picturesUrl`.
- **Fotos de la propiedad:** `extra.picturesUrl`. Si en Kunas no tiene fotos,
  recibe las de sus alojamientos, sin repetir.
- **URLs con doble barra** (`https://app.hotelsync.com//images/…`): se
  muestran y se reenvían tal cual.
- **Barrido nocturno (03:30):** corrige lo ya importado una sola vez.
  - «Hotel» por defecto pasa al tipo de Kunas o a sin tipo; nunca cambia uno
    que eligió el PM.
  - Solo llena fotos y miniaturas vacías.
  - Efecto: si el PM borra TODAS las fotos o la miniatura, vuelven la noche
    siguiente.

**Por qué el front no necesitó cambios (revisado 2026-12-19):**
- `lib/property-type.ts` (`readPropertyTypeId`) devuelve `null` sin
  completar un id fijo, porque antes un 102 = Hotel se colaba ahí.
- La tarjeta muestra «Sin tipo».
- El formulario carga 0, y zod exige elegirlo antes de guardar (aviso «Sin tipo
  no se puede guardar.», en `PropertyForm.shell.test.tsx`). Por eso un `PATCH`
  del formulario nunca envía `null`.
- El panel no filtra por tipo.
- `toListingPayload` reenvía `thumbnailUrl` y `extra.picturesUrl` del GET tal
  cual: el editor de alojamientos mezcla `raw.extra` sobre los valores por
  defecto, así que no pisa la galería con `[]`.
- `formDataToApiPayload` deja la portada como `picturesUrl[0]` y quita
  duplicados exactos, sin normalizar las URLs.
- Todas las fotos de propiedades se pintan con `<img>`, no con `next/image`,
  así que `app.hotelsync.com` no necesita entrar en `remotePatterns`.
- ⚠️ Decisión de producto abierta: el formulario OBLIGA a elegir el tipo para
  guardar cualquier cambio de la propiedad. El backend permitiría omitirlo.

### Contrato 2026-12-07: un alojamiento por habitación (KunasPMS) y códigos TTLock (front IMPLEMENTADO 2026-12-10, sin commit)

Plan backend `20261207_alojamiento-por-habitacion-kunaspms.md`, sin migraciones.
Sale en dos pasos: primero los campos y después la división de los alojamientos
(la categoría pasa a ser su primera habitación y conserva el nombre; las demás
nacen como «Suite Junior · 304» con la configuración copiada).

**Leído en vivo el 2026-12-10 (GET con sesión de PM, `guest.hit.tools`):**
- ✅ `unitListings` viene en las 15 reservas de la primera página, con 1
  elemento cada una. `extra.unitListingIds` y `extra.smartlockUnits` ya no
  vienen.
- ⚠️ Dos reservas con `listing: null` (alojamiento borrado) traen IGUAL 1
  elemento en `unitListings`, así que la nota no se cumple: «la principal es la
  misma de `listing`». El front no lo usa para nada que dependa de eso.
- ✅ `pmsCategory` viene en todos los alojamientos con la forma
  `{externalId: "<texto>", name}`. Ya trae valor en los 7 de Kunas, ANTES de la
  división, y su `name` es igual al del alojamiento.
- ❓ `accessCodes` sin comprobar en vivo: las dos reservas de la propiedad de
  prueba tienen el portal cerrado (`abandoned`/`cancelled`, que solo traen el
  estado) y no se abrió el portal de huéspedes reales.

**Cómo quedó en el front:**
- **Portal.** `lib/access-codes.ts` lee `accessCodes` en los dos servicios
  (navegador y SSR). ❌ Antes leía `smartlockCodes`, un nombre que el backend
  nunca mandó.
  - La vigencia se formatea como texto, sin `new Date()`: es la hora del
    alojamiento, sin zona.
  - La tarjeta `AccessCodes` ya no dice «Activo»: el código se ve desde que se
    completa el check-in, días antes de que abra.
- **Override de TTLock.** `lock_id` viaja como entero desde `withIntegerLockIds`,
  en el borde de `automationService` (configure, create, update y los dos del
  override).
  - El override rotula «Cerraduras adicionales de este alojamiento».
  - Un 422 en `parameters.locks.N.campo` se muestra bajo la lista como
    «Elemento N+1: …» (`listItemErrorMessage`).
- **Alojamiento.** «Cerradura de la habitación» va en la pestaña Operación.
  - Vaciar el id (texto vacío) envía `lockId: null` y `lockName: null`.
  - Si la clave no existe, o vino en `null` en el GET, no viaja nada: un
    guardado que no toca la cerradura no la menciona. En vivo, ningún
    alojamiento trae hoy la clave.
  - ⚠️ Sin verificar que el backend acepte `null`; si no lo acepta, responderá
    un 422 visible.
  - Un id de más de 15 dígitos no se convierte a número, porque `Number` lo
    redondearía a otro id.
  - El 422 de `extra.lockId`/`extra.lockName` se muestra bajo su campo.
  - La categoría se muestra como dato de solo lectura y la tabla agrupa por
    categoría al ordenar por Alojamiento. Bajo el nombre solo aparece si se
    llama distinto.
- **Reservas.** La lista muestra «(+N habitación/es)», el detalle tiene un
  renglón «Habitaciones» con todas y la búsqueda encuentra cualquiera de las
  habitaciones.
- No se usan (no hay pantalla que los muestre):
  - `extra.smartlockCodes` del panel y su `reason`
    (`lock_without_gateway`, `login_rejected`);
  - la reserva de Kunas sin habitación asignada (no se importa hasta que se
    asigna);
  - el cambio de habitación, que revoca y reemite los códigos sin cobro.

### ✅ Configuración: lo que devuelve la API (GET en vivo con sesión de PM, 2026-12-11)

Se leyó para alinear el prototipo de Configuración. Nada se escribió.

- **`GET /clients/{uuid}`** trae `uuid`, `personTypeId`, `name`, `lastname`,
  `identificationTypeId`, `identificationNumber`, `email`, `phone`, `address`,
  `addressDetail`, `city`, `state`, `countryId`, `statusRecordId` y
  `ownerUserUuid`.
  - Trae dos claves que ninguna pantalla usa: `checkinLinkSendHour` (`null`) y
    `checkinLinkSendHourEffective` (`9`). La segunda parece la hora
    predeterminada de envío del link de check-in.
  - ❓ Sin documentar. Falta confirmar si `PATCH /clients/{uuid}` acepta
    `checkinLinkSendHour`, en qué rango y en qué zona horaria.
  - `logoUrl` no viene cuando no hay logo. `GET /clients/{uuid}/logo` responde
    405: la ruta solo acepta subir y borrar.
- **Catálogos.**
  - `person_type`: 1 Persona, 2 Empresa.
  - `/catalogs/identification-types`, con los nombres tal cual: 3 Cédula
    Ciudadanía, 4 Cédula Extranjería, 40 Pasaporte, 844 Registro Civil de
    Nacimiento, 41 Permiso Especial de Permanencia, 42 Permiso por Protección
    Temporal, 843 Tarjeta de Identidad, 5 NIT.
- **`GET /users`** pagina en el servidor con `{data, links, meta}`, 15 por
  página.
  - Cada usuario trae `uuid`, `clientUuid`, `clientName`, `name`, `email`,
    `locale`, `isAccountOwner`, `canAccessSupportConsole`,
    `canManageSupportAgents`, `createdAt` y `updatedAt`. No trae el rol.
  - Con la sesión de agente HIT: `total` 24 usuarios de 12 cuentas distintas.
  - ⚠️ Errores del front: `UserManagement` solo lee la primera página (muestra
    15 de 24). Además, `canDelete` no compara `clientUuid`, así que ofrece
    «Eliminar» en miembros de OTRAS cuentas.
  - ❓ Sin verificar qué hace `DELETE /users/{uuid}` sobre un usuario de otra
    cuenta; no se probó porque es una escritura.
- **`GET /billing/balance`** devuelve `{balance, currency,
  trialCreditUnderReview}`. ❓ `trialCreditUnderReview` no tiene
  documentación ni uso en el front.
- **`GET /billing/packages`** devuelve `{packages: [{amount, label,
  description}], minimumCustom, currency}`.
  - Los paquetes son 10, 25, 50 y 100, con `minimumCustom` 10.
  - `label` llega como «$10» y `description` como «10 USD credits», en inglés.
    El front puede armar su propio texto a partir de `amount`.
- **`GET /kunas-pms/integration`** responde 404 cuando la cuenta no tiene la
  integración.
- **`GET /ical/feeds`** devuelve `data: []` cuando no hay calendarios.

### ⚠️ Contrato 2026-12-11: conectar KunasPMS ya no pide el token (front SIN implementar; NO verificado por curl)

Plan backend `20261211_token-kunas-en-variable-de-entorno.md`. El token de
Kunas es de HIT, igual para todos los clientes; el backend lo toma de su
configuración. El PM solo aporta su usuario y su contraseña de Kunas.

- **`POST /kunas-pms/connect`**: cuerpo `{email, password, name?}`. Si llega
  `token`, se ignora: no se usa para el login ni se guarda. Por eso el front
  puede salir cuando quiera, sin despliegue coordinado.
  - Respuestas: 202 si conecta, 401 con `errors.credentials` si Kunas rechaza
    el usuario o la contraseña.
  - Caso nuevo: **500** con `message: "provider not configured"` cuando falta
    la configuración del servidor. Es problema de HIT (soporte recibe una
    alerta), no del PM. ⚠️ Hoy `notifyError` muestra el `message` de un 500
    tal cual, así que el PM leería ese texto en inglés.
- **`parameters.token` deja de venir** en la respuesta de `connect`,
  `GET /kunas-pms/integration`, `PATCH /kunas-pms/configuration`,
  `GET /integrations` y `GET /integrations/{token}`. `parameters.email` y
  `parameters.password` siguen igual (solo para el dueño, §Q3 de arriba). El
  `token` de la RAÍZ (id de la integración en HIT, con el que se arma
  `/integrations/{token}`) sigue y no cambia.
- **`PATCH /integrations/{token}`** de Kunas: si se manda `parameters.token`,
  se descarta sin error.
- **`PATCH /kunas-pms/configuration`**: sigue recibiendo `email` y `password`.
  La nota no dice qué pasa con un `token` en ese cuerpo.
- **Qué toca en el front** (revisado el 2026-12-14, sin cambiar nada):
  - `KunasConnectForm.tsx`: el campo «Token KunasPMS» es obligatorio y bloquea
    «Conectar» si está vacío; se envía `token`.
  - `KunasCredentialsDialog.tsx`: un campo opcional «Token KunasPMS» y la
    descripción «…el email, la contraseña o el token…»; manda `token` a
    `/configuration` si se escribe.
  - `types/index.ts`: `KunasConnectPayload.token` (obligatorio),
    `KunasConfigurationPayload.token` e `IntegrationParameters.token`.
  - `lib/integration-errors.ts`: `IntegrationFieldErrors.token`.
  - Pruebas que mandan `token` en `connect`: `KunasStatusCard.test.tsx`
    (líneas 110, 121 y 141) e `integrations-service.test.ts:116`.
  - Ninguna pantalla muestra ni precarga `parameters.token`.
- **Importación después de conectar (front 2026-12-16).** El 202 de `connect`
  arranca la importación en segundo plano; el usuario observó que las
  propiedades tardan alrededor de un minuto. ⚠️ Ningún endpoint dice
  «importación terminada». `parameters.pmsProperties` se documenta como `[]`
  hasta que termina, pero NO está verificado en vivo, así que el front no lo
  usa como señal. Lo que hace el front (`features/integrations/lib/kunas-import.ts`):
  - antes de conectar cuenta las propiedades (línea base);
  - después cuenta cada 5 s lo que llega;
  - dice «Llegaron N» cuando el número no cambia en 30 s, y «Todavía no llegan»
    si a los 5 min no llegó ninguna.
  El estado vive en memoria, separado por cuenta. Si el backend agrega una
  señal de fin (un estado de la integración, o `pmsProperties` confirmado),
  reemplaza a la heurística de los 30 s.
  - Justo después de conectar, `GET /kunas-pms/integration` puede responder 404
    un rato. Una relectura que reciba ese 404 NO debe borrar la integración que
    devolvió `connect` (`refetchSilently` en `useKunasIntegration`).
- **Qué se rompe si se asume mal:** quitar el campo antes de que el backend
  despliegue haría fallar la conexión (hoy el token es obligatorio). La nota
  dice que el backend ya lo ignora, pero falta confirmarlo en producción.
  Confundir `parameters.token` con el `token` de la raíz rompería activar,
  pausar y desconectar (precedente: `PATCH /integrations/undefined → 404`).

---

## 4. Reglas que se derivan de todo lo anterior

1. **Resolver providers por slug, nunca por id.** Tres documentos del backend
   dieron tres juegos de ids distintos. Los ids hardcodeados solo como último
   recurso (`didit` 1000, `textract` 1004, `hitguest_signature` 1005 — esos tres
   sí verificados).
2. **Nunca identificar una automatización por `executionOrder`.**
3. **Comparar slugs siempre con `canonicalSlug()`.**
4. **Una lista vacía significa «no sabemos», no «no hay nada».** Si
   `/providers` viene vacío, no agregar ni ocultar nada.
5. **Nunca ocultar una fila que el backend sí creó**, aunque no haya definición
   de presentación para ella.
6. **Ante dos documentos del backend que se contradicen, decirlo y verificar.**
   No elegir el que convenga.

---

## 5. Abierto — no inventar una respuesta

- **⚠️ Límite por minuto del backend (anotado 2026-11-12).** ✅ Verificado sin
  sesión: `POST /auth/login` y `GET /checkin/countries` responden con
  `x-ratelimit-limit: 300` / `x-ratelimit-remaining` (throttle de Laravel por
  minuto). Las rutas del PM (`/reservations`, `/billing/*`, `/providers`) no
  muestran la cabecera en el 401 sin sesión, así que su límite exacto queda
  SIN confirmar (hipótesis: el mismo 300/min por cuenta). Lo que sí se midió en
  el front: cada entrada al Tablero costaba UNA consulta por reserva
  (`/reservations/{uuid}/automation-records`) y cada entrada a Operaciones 20
  de semáforo (`/automation-status`); ir y volver entre pantallas con una
  cuenta grande pasaba el límite y TODO (saldo, lista, consumo) respondía 429.
  Corregido en front: ventana de frescura de 2 min por reserva (Tablero y
  Operaciones), lista 1 min, y freno compartido al primer 429
  (`src/lib/rate-limit.ts`: las que esperan turno no salen; se lee
  `Retry-After` si viene). Pendiente con backend: el endpoint agregado
  `/billing/consumption` (abajo) sigue siendo la solución de fondo, y
  confirmar el límite real de las rutas del PM (`curl` con token:
  `curl -s -D - -o /dev/null "$API/reservations" "${H[@]}" | grep -i ratelimit`).

- **✅ CONFIRMADO 2026-12-11 (GET en vivo con sesión de PM): el historial de
  Facturación pierde los movimientos.** `GET /billing/transactions?page=1`
  responde el paginado clásico `{data: [...], links, meta}` (`per_page` 20).
  La cuenta de prueba tiene 1 movimiento: «Crédito de bienvenida», `type:
  "credit"`, `source: "trial"`, `status: "completed"`, del 2026-09-02. La
  pantalla, en cambio, dice «Aún no hay transacciones», que es exactamente el
  error descrito abajo.
  - Las claves vienen en camelCase: `uuid`, `type`, `amount`, `balanceAfter`,
    `description`, `source`, `paymentGateway`, `status` y `createdAt`
    (ISO con zona horaria).
  - ⚠️ `amount` y `balanceAfter` llegan como TEXTO con cuatro decimales
    (`"10.0000"`).
  - Pendiente: arreglar el servicio en el front; no hace falta nada del backend.

- **Forma de `GET /billing/transactions` (anotado 2026-11-12, la hipótesis que se confirmó arriba).**
  `apiClient.request()` devuelve `body.data` cuando el cuerpo tiene la clave
  `data` (`src/lib/api-client.ts`, «Support both { data: T }…»). Después,
  `billingService.getTransactions()` vuelve a leer `res.data` y `res.meta`. Si el
  backend responde el paginado clásico de Laravel `{data: [...], meta, links}`,
  el servicio recibe el ARRAY, `res.data` es `undefined` y el historial muestra
  «Aún no hay transacciones» aunque haya movimientos. Solo funciona si viene
  doble envuelto (`{data: {data: [...], meta}}`). Además el tipo asume claves
  camelCase (`balanceAfter`, `createdAt`) que el servicio no mapea. Confirmar
  con el token del PM (compartir solo el JSON anonimizado):
  `curl -s "$API/billing/transactions?page=1" "${H[@]}" | jq '{keys: keys, meta, first: .data[0]}'`
  Si es `{data, meta}`, la salida es la misma de `listProviders()`: `fetch`
  crudo para conservar `meta`, documentado en el JSDoc.

- **Con qué endpoint se crea una fila cuando el PM activa una que no existe.**
  Hoy: 403 en `POST /property-automations`, 405 en
  `POST /properties/{uuid}/automations`. Sin esto, las automatizaciones se
  listan pero no se pueden activar. **Es el bloqueo principal.**
- ✅ *Respondido 2026-10-19 (§2, «Contratos por canal: claves reales…»):
  `configure` reemplaza cada clave de primer nivel que se envía y conserva el
  resto.* Lo de abajo queda como historia.
- **⚠️ `PATCH /property-automations/{uuid}/configure` con `parameters` OMITIDO:
  ¿merge o replace?** (preguntado a backend 2026-08-21, caso Insula). El toggle
  del frontend manda solo `{statusProviderId[, providerId]}` sin la clave
  `parameters`. Si el backend RESETEA `parameters` cuando la clave no viene,
  cada encendido/apagado de la tarjeta de Contrato borra el routing
  (`contract_mode`/`by_source`) — explicaría una fila ACTIVA y "SIN CONFIGURAR"
  a la vez. Si hace merge/ignora la clave ausente, el candidato cae. No asumir
  ninguna de las dos hasta la respuesta.
- **⚠️ Fila de Insula (caso 2026-08-21):** la tarjeta mostró "SIN CONFIGURAR"
  con Documentos aparentando configuración (Directo · alquiler · firma nativa).
  Falta ver `GET /properties/{uuid}/automations?includeProvider=true` de esa
  propiedad: si `parameters` está vacío, el routing nunca se persistió (o lo
  tiene otra fila); no se necesita endpoint nuevo para mostrarlo — todo lo que
  la tarjeta enumera sale de ese GET + `/reservation-sources` + `/providers`.
- `didit`/`textract` sin `applicable_countries` en la respuesta de la API.
- **Consumo de reservas eliminadas (pedido de producto 2026-09-03):** el
  cliente podrá eliminar reservas de Operaciones sin que su consumo desaparezca
  del Tablero de saldos. El tablero HOY se alimenta de `GET /reservations` +
  `GET /reservations/{uuid}/automation-records` por reserva, así que la
  eliminación la borra de la contabilidad visible. Falta saber: ¿`DELETE
  /reservations/{uuid}` es soft-delete recuperable por query (`withTrashed` o
  similar en el index)? ¿`automation-records` responde para una reserva
  eliminada (la CANCELADA da 404 en el show, §2g)? ¿O existe/puede existir un
  endpoint de consumo a nivel CUENTA que embeba el snapshot de la reserva
  (huésped, unidad, check-in)? Sin una de las tres, el pedido no es
  implementable solo desde el front.
- Si `POST /properties` va a respetar el array `automations` o dejar de pedirlo.
- **⚠️ `GET /reservations` ¿pagina? (auditoría externa 2026-10-08).** Este
  skill y el código afirmaban «devuelve la lista completa, sin paginación»
  (❌ nunca verificado por curl). En producción se observó UNA carga seguida de
  exactamente **15** consultas de automatización — el `per_page` por defecto
  de Laravel. Y el «aviso si viene paginado» del front era código muerto:
  `apiClient` desenvuelve `data` y descarta `meta`, así que jamás vio
  `meta.last_page` (el repo ya lo sabía: `listProviders` y
  `propertyDocumentService.list` leen `meta` con un `fetch` crudo por eso).
  **Corregido 2026-10-08**: `fetchAllReservationPages` sigue `?page=N` hasta
  `meta.last_page` con el token de sesión (si no pagina, una sola llamada);
  2026-11-05: la primera página en serie (dice cuántas hay) y las demás en
  paralelo de a `RESERVATION_PAGE_CONCURRENCY` (4), orden conservado, una
  página fallida = fallo de la lista;
  `source.name` y `emailGuest` se leen con tolerancia (el `name` puede ser
  `{en, es}` como el del estado); cada fila se mapea aislada y una mal formada
  se descarta con `console.error` en vez de tumbar el lote. Confirmar con
  token de PM: `curl -s "$API/reservations?page=1" "${H[@]}" | jq '{n: (.data|length), meta}'`.
- **⚠️ `GET /reservations` respondió 202 en producción (observado por auditoría
  externa el 2026-10-08, 07:30, dos segundos después de un 200 de la misma
  lista; cuerpo NO capturado).** Ningún contrato documenta un 202 en ese
  endpoint (solo en `POST /integrations` de Kunas = «sincronización iniciada en
  background» y en `POST /ical/feeds/{uuid}/sync`). Hipótesis: el backend
  devuelve 202 mientras corre una sincronización. Lo que SÍ es del front: el
  cliente aceptaba cualquier 2xx y `fetchList` convertía un cuerpo sin arreglo
  en `[]` — la tabla pasaba de «una reserva» a «No hay resultados» sin error.
  Corregido 2026-10-08: un 2xx cuyo cuerpo no trae el arreglo ya no es «cero
  reservas», es un fallo (la pantalla conserva lo que tenía); un 202 se trata
  como «todavía no» y se reintenta solo. **Pedir a backend el cuerpo exacto del
  202 y en qué condiciones lo emite** — la prueba del auditor (Preserve log en
  Network, guardar ambos cuerpos) es la correcta.

- **Reservas manuales «que no se muestran» (Ricardo, 2026-10-08).** DOS causas
  del lado del front, ambas corregidas: (a) el botón «Nueva Reserva» del
  encabezado del Tablero y el calendario NO escuchaban `reservationCreated`
  (solo la lista); (b) **el listado hacía `statusReservation.name.toLowerCase()`
  a secas** mientras el detalle ya usaba `mapReservationStatus` (id del catálogo
  primero; `name` como objeto `{en, es}` o JSON serializado). Con el `name` como
  objeto, UNA reserva lanzaba un TypeError dentro del `map`, `list()` rechazaba y
  `ReservationsList` conservaba la lista anterior solo con un `console.error`:
  exactamente «se crea pero no aparece». Ahora hay un único normalizador
  (auditoría externa 2026-10-08). Si después de recargar tampoco aparece, es
  `GET /reservations` (¿filtra por fecha o estado? ¿empezó a paginar?
  `warnIfPaginated` lo gritaría en consola).
  Confirmar con token de PM:
  `curl -s "$API/reservations" "${H[@]}" | jq '{total: (.data|length), meta, ultimas: [.data[-3:][] | {externalId, arrivalDate, statusReservationId: .statusReservation.id, createdAt}]}'`

- **Superusuario e ingreso a cuentas de clientes** — ❌ el modelo PEDIDO
  (`/admin/*`, `capabilities`, modo `read_only`/`full`, revocar con el token
  del actor) NO es el que construyó el backend. Reemplazado por el contrato de
  soporte de abajo (§5b). El pedido original queda en el historial de git
  (`BACKEND_NEEDS_IMPERSONATION.md`).

### Pedidos al backend sin respuesta (antes en `docs/BACKEND_NEEDS_*.md`)

Solo lo que sigue abierto; lo ya respondido está en su sección. Ninguno tiene
un curl que lo cierre: si aparece la respuesta, se registra acá y se borra la
línea.

- **SUPER_ADMIN ve todas las cuentas** (jul 2026). `GET /properties` como Root
  devolvía propiedades de todos los clientes: `withinScope()` le da alcance
  global. Producto decidió que en properties, listings y reservations cada rol
  ve solo lo suyo. El front ya manda solo el token de sesión.
  Regla de aislamiento confirmada por backend: uuid inexistente → 404, uuid de
  otra cuenta → 403 (nunca 401).
- **El rol no viaja en `UserResource`.** Por eso Usuarios no muestra el rol por
  fila (solo el badge de dueño, con `isAccountOwner`). Pedido: `roles: [...]`.
  Tampoco hay invitación por correo: `POST /users` crea con contraseña.
- **Crédito de bienvenida de USD 10.** El registro y la activación ya lo
  anuncian; acreditarlo es del backend (`GET /billing/balance` = `10.00` en una
  cuenta nueva). Si el monto cambia, hay que cambiar esos textos.
- **`after_automation` exige `predecessor_automation_id` entero, que no se
  expone** (la API trabaja con UUID). El front conserva cadenas existentes pero
  no deja crear una nueva. Pedido: aceptar `predecessor_automation_uuid`.
- **Filas de prueba sin señal estable** (`TuFirma Test`, `tufirmaZ`). No filtrar
  por nombre; pedido: `is_test`/`environment` o un estado propio.
- **Proveedor de identidad por unidad, preguntas que el contrato no contestó:**
  si la propiedad cambia de proveedor, ¿las unidades con override conservan el
  suyo? (propusimos que sí); una verificación empezada, ¿sigue con su proveedor
  si se cambia el override a mitad de camino? (propusimos que sí: se fija al
  crear la sesión).
- ✅ *Respondido por el backend el 2026-10-27/29: ver la sección «Alojamientos y
  propiedades inactivos — contrato 2026-10-27». Lo que sigue queda como historia
  del pedido. OJO: la razón llega en `code` (`LISTING_INACTIVE` /
  `PROPERTY_INACTIVE`), no en `meta.reason` como habíamos pedido.*
- **Reservas en propiedad o alojamiento INACTIVOS (pedido de Didier,
  2026-10-27; front implementado con textos provisionales).** El front ya
  bloquea crearlas en `ReservationDialog`: opciones deshabilitadas y marcadas,
  validación antes del POST, y un estado ilegible bloquea. También pide
  confirmar al desactivar (`DeactivationConfirmDialog`: `PropertyCard`,
  `PropertyForm`, `PropertiesUnits`). Estado = `status_record` **6 activo / 7
  inactivo**, leído solo con `readRecordStatus` (`properties/lib/record-status.ts`).
  Los 1/2 que circulaban salían de un catálogo inventado en `PropertyForm`, ya
  quitado. Pedido al backend:
  1. `POST /reservations` → 422 con propiedad o alojamiento inactivos, con
     `meta.reason: "listing_inactive" | "property_inactive"`. El front lo lee
     por esa clave (`inactiveRejection`), nunca por el texto.
  2. Al desactivar, ¿se cancelan los jobs ya en cola o solo no se programan
     nuevos?
  3. Al reactivar, ¿lo pendiente se reanuda, se pierde o necesita redispatch?
  4. ¿«Todas las reservas asociadas» incluye finalizadas y canceladas?
  5. ¿Aplica igual a reservas importadas por PMS o webhooks?
  6. ¿Desactivar la propiedad cambia el estado de sus listings, o solo los
     bloquea por jerarquía?
  7. ¿El portal de check-in y el envío del link siguen funcionando? El aviso
     dice «TODAS las automatizaciones».

  Editar una reserva existente sigue permitido: se conserva su alojamiento
  aunque esté inactivo, con aviso.
- **`guest_filter` de SIRE y sanitizar `provider.parameters`**: ver
  «Detalles por automation» y «El `provider` sideloaded trae credenciales».
- **200 incompleto del setup-intent de la garantía**: ver §2c.

## 5b. ⚠️ Acceso de soporte a cuentas de clientes («Entrar como») — contrato 2026-10-10

*(Doc de backend «Frontend — Acceso del equipo de soporte a cuentas de
clientes», rama `feat/acceso-soporte-cuentas`, plan
`20261010_acceso-soporte-cuentas-clientes.md`. Payloads capturados contra la
rama. **NO desplegado ni verificado por curl contra `guest.hit.tools`.**)*

**Quién ve qué** — dos booleanos nuevos en `UserResource` (`data.user` de
`POST /auth/verify-otp` y cualquier listado de usuarios):
`canAccessSupportConsole` (`support_agent` y `super_admin`) y
`canManageSupportAgents` (solo `super_admin`). Agente puro =
`canAccessSupportConsole && !canManageSupportAgents`: NO es PM, su usuario vive
en la cuenta interna de HIT (los listados normales le dan datos de esa cuenta y
las acciones 403) ⇒ su inicio es la consola y se le oculta el menú normal fuera
del modo soporte.

**Endpoints** (`/api/v1`, Bearer):

| Ruta | Token | Respuesta |
|---|---|---|
| `GET /support/clients?search=&page=` | agente | paginado de 15 (`data`, `links`, `meta`); fila `{uuid, name, email, identificationNumber, usersCount}`. `search` cubre nombre, apellido, email, identificación y nombre/email de sus usuarios |
| `GET /support/clients/{uuid}/users` | agente | `data[]` `{uuid, name, email, role, isAccountOwner, verified, canOpenSession}`, dueño primero, solo activos |
| `POST /support/sessions {userUuid, reason}` | agente | 201 `data {token, session, user}`; máx 10/min (429) |
| `GET /support/sessions/current` | soporte | `data` = forma de `session` |
| `POST /support/sessions/current/end` | soporte | 200 `{message}`. `POST /auth/logout` con el token de soporte equivale |
| `GET /support/agents?page=` | super_admin | paginado; `{uuid, name, email, createdAt, activeSession}` |
| `POST /support/agents {name, email}` | super_admin | 201; si el email ya está en la cuenta interna, solo asigna el rol |
| `DELETE /support/agents/{userUuid}` | super_admin | quita el rol y cierra su sesión abierta |

`session` = `{uuid, clientUuid, clientName, userUuid, userName, userEmail,
reason, status, idleTimeoutMinutes, startedAt, lastActivityAt, expiresAt,
endedAt, endReason}` (ISO 8601 con offset). `user` = UserResource del
objetivo (con los dos flags en `false`).

**Reglas que rompen cosas si se ignoran:**
- Permisos COMPLETOS del usuario objetivo: no hay modo solo lectura. Todo queda
  a nombre de ese usuario; el backend guarda aparte agente + cada request
  (no se muestra en el panel).
- Se cierra tras `idleTimeoutMinutes` (60) SIN actividad; cada request renueva.
  Sin tope total. No fijar 60 en el código.
- Token de soporte en **`sessionStorage`** (muere con la pestaña); el del
  agente NO se toca. Una sesión de soporte por agente: abrir otra cierra la
  anterior (esa pestaña empieza a recibir 401).
- 401 en modo soporte (cualquier endpoint): NO logout global; volver a la
  sesión del agente sin llamar a `end` y avisar «La sesión de soporte se
  cerró». Agente revocado con sesión abierta: 401 `SUPPORT_SESSION_ENDED`.
- Al recargar: `GET /support/sessions/current`; 200 reconstruye el banner, 401
  vuelve a la consola. `current`/`end` con token que no es de soporte: 404
  `SUPPORT_SESSION_NOT_FOUND` ⇒ salir del modo soporte localmente.
- Idioma: en modo soporte `POST /language` cambia la preferencia DEL CLIENTE.
  El front no llama a ese endpoint (✅ verificado en código 2026-10-14): manda
  `X-Locale` en cada request desde `useLanguageStore`.
- Errores al abrir: 422 `errors.reason` (motivo < 10) · 422 `errors.userUuid`
  (refrescar la lista) · 403 `SUPPORT_TARGET_NOT_ALLOWED` (mostrar `message`) ·
  403 genérico si no es agente · 429. Agentes: 422 `errors.name|email` (incluye
  «pertenece a una cuenta de cliente») · 422
  `SUPPORT_INTERNAL_CLIENT_NOT_CONFIGURED` (mostrar `message`: config del
  backend) · 404 `SUPPORT_AGENT_NOT_FOUND`.
- `canOpenSession: false` (email sin verificar o personal de HIT) ⇒ usuario
  deshabilitado con tooltip.

**Cómo quedó en el front (2026-10-14, revisado tras auditoría):**
`src/features/support/`. El agente puro (`useIsSupportAgentOnly`, única
fuente) no ve el panel normal: guard de rutas en el layout que lo devuelve a
`/dashboard/support` sin montar la página, y sin saldo, «Mi perfil» ni
«Usuarios» en el encabezado. `isPrincipal` (pestañas Usuarios, Integraciones y
Facturación) ya no vale `true` por defecto: sin la clave vieja sale de
`isAccountOwner`, la misma definición que usa `userService`. Esto cambia
también el login normal de un usuario secundario: deja de ver esas tres
pestañas (⚠️ no hay contrato de qué puede un no-dueño en ellas; un ausente ya
no se trata como dueño). Las listas paginadas de soporte mandan `X-Locale`
(`localeHeaders()` de `api-client`).

---

## Mantenimiento — obligatorio, no opcional

**Cada vez que se ajusta, se descubre o se verifica un contrato, endpoint o
payload del backend, se registra acá en el mismo momento.** No al final de la
tarea, no "cuando haya tiempo": en el momento. Este archivo es el que evita
volver a investigar lo mismo, y solo sirve si está al día.

### Cuándo registrar (cualquiera de estas dispara el registro)

- El backend manda un plan, un `.md`, un mensaje de chat o un artifact con
  endpoints, payloads o reglas.
- Se corre un `curl` contra la API y la respuesta aporta algo que no estaba acá
  — incluido confirmar lo que ya estaba (pasa de ⚠️ a ✅ con fecha).
- Un endpoint cambia de forma, de permisos o de códigos de error.
- Se descubre que algo documentado es falso.
- Se agrega, renombra o elimina un campo, un slug o un id de catálogo.

### Qué anotar en cada entrada

1. **Método y ruta exactos**, con los query params que importan.
2. **El payload real**, recortado a lo que se usa — nunca parafraseado.
3. **La marca**: ✅ verificado contra la API (con la fecha), ⚠️ solo documentado,
   ❌ documentado y demostrado falso.
4. **Cómo se comprobó**, si fue ✅: el `curl` o la llamada, para que otro lo
   repita sin rearmarlo.
5. **Qué se rompe si se asume mal.** Una regla sin consecuencia no se recuerda;
   la consecuencia es lo que hace que alguien la respete.

### Lo falso NO se borra

Cuando algo pasa a ❌, **se deja escrito con su corrección al lado**. Borrarlo
hace que el próximo lea el mismo documento del backend y llegue a la misma
conclusión equivocada. La sección de trampas confirmadas vale precisamente
porque conserva los errores, no porque los oculte.

### Dónde va cada cosa

| Qué | Dónde |
|---|---|
| El contrato en sí | **Este skill** |
| El hallazgo y su porqué | Memoria (`mem_save` + archivo en `memory/`) |
| Un pedido al backend | §5 de este skill (una línea con la evidencia); el texto para enviarlo va en el chat, no en un archivo del repo |
| Un patrón de código que se deriva | `hitguest-standards` |

### Verificar antes de citar

Antes de usar algo de acá como verdad, confirmar que el archivo o el campo que
cita sigue existiendo. Este skill puede quedar desactualizado exactamente igual
que la memoria — ya pasó con la afirmación de que el token de sesión no vivía en
`localStorage`, que era falsa. «El skill dice que X existe» no es lo mismo que
«X existe ahora».

Cada afirmación debe poder señalar una respuesta observada o un archivo real.
Una que no lo pueda hacer se marca ⚠️ o se borra — es exactamente igual de
peligrosa que inventar un endpoint (Regla 1 y Regla 7 de `hitguest-standards`).
