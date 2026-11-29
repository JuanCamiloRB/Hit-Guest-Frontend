# Motivos de rechazo para el PM, evidencia retenida y mensajes al huésped

Fecha: 2026-11-30 (v3: auditoría externa y respuestas de backend del mismo día integradas).
Contrato: documento de backend del 2026-11-26 (rama
`fix/rechazos-textract-evidencia`), registrado en el skill
`hitguest-api-contracts` §2c-quater. Estado: **implementado el 2026-11-30, sin
commit** (ver §8).

## 0. Qué se comprobó antes de planear

Contra `guest.hit.tools`, con la sesión del PM de la cuenta de prueba y solo
lecturas (2026-11-30):

| Punto | Resultado |
|---|---|
| `latestRejection` en `GET /reservations/{r}/guests` | ✅ La clave viene en todos los huéspedes; 1 con valor |
| `GET …/verification/attempts` | ✅ 200 con `data[]` y `meta {attemptsUsed, attemptsRemaining, maxAttempts, retentionDays}` |
| Rechazo de Didit | ✅ `detail: {codes}`, `evidence.status: "none"`, `explanations` con `meaning` y `action` |
| Rechazo de Textract (número leído, fotos) | ⚠️ No hay ninguno en los datos: sin probar |
| Endpoint de evidencia `…/evidence/{side}` | ⚠️ Sin probar |

## 1. Qué hay hoy en el front

- **Panel del PM** (`GuestDocumentsCard.tsx:45` → `GuestDocumentRow`):
  - El huésped rechazado se ve solo con la pastilla.
  - `verificationSignals.failureReason` se lee pero no se muestra.
- **`AuthenticatedImage`:**
  - Hace bien esto: pide la imagen como blob con el Bearer del PM,
    `no-store`, revoca el object URL y no cierra la sesión en un 401.
  - Tiene tres huecos:
    1. Si la URL es de otro origen, la **descarga igual, sin token**.
    2. No tiene `AbortController`, solo un flag `mounted`.
    3. No manda `localeHeaders()` y no lee el `message` de un 4xx.
- **Portal, subida (422):** `VerifyScreen.tsx:629` ya prioriza `e.message`.
  Los mensajes nuevos aparecen solos.
- **Portal, recarga o sondeo:** `verification-result.ts` solo conserva
  `failureReason`. `describeVerificationFailure` usa el copy local, y
  `failureMessages` no se lee en ningún lado. **El huésped pierde el mensaje
  preciso en este camino.**
- **Cliente HTTP:** `apiClient` (`api-client.ts:144`) desenvuelve `data` y
  descarta `meta`.
- **`Disclosure`:** cerrado, no monta su contenido (Radix Collapsible). Sirve
  para que una foto plegada no se descargue.
- **Fechas:** la tarjeta usa `formatVerifiedAt` (`es-CO`, zona del
  navegador). Las celdas de Operaciones usan `America/Bogota`. El módulo nuevo
  usa el formateador de la tarjeta y no introduce otra zona (ver §5).

## 2. Fases

### Fase 1 — Contrato y lectores puros

**`src/features/reservations/lib/verification-attempts.ts`** (nuevo, sin React).

Tipos:
- `VerificationAttempt`: `id`, `createdAt`, `provider`, `method`,
  `outcome`, `countsAsAttempt`, `errorType`, `failureReason`,
  `guestMessages`, `explanations`, `detail` y `evidence`.
- `detail` es una unión discriminada:
  - `{kind: "ocr", documentType, failedFields, numberLabel, faceSimilarity,
    faceThreshold, duplicateOf, documentNumber}`;
  - `{kind: "provider", codes}`;
  - `{kind: "none"}`.
- `evidence`: `{status, retainedUntil, purgedAt, images}`.

Reglas de lectura (skill `untrusted-network-data`):
- Se lee camelCase y también snake_case.
- `outcome` desconocido → `"unknown"`: neutro, nunca aprobado.
- `evidence.status` desconocido → `none`.
- Las fotos solo cuentan con `status === "retained"` y URL string.
- Una explicación se conserva si trae `meaning` **o** `action`; no se tira una
  acción útil.
- Sin `id` numérico → `null`, porque sin él no se puede pedir la evidencia.
- Los códigos (`code`, `failureReason`, `errorType`) nunca llegan a la UI del
  PM como texto.

`ReservationGuest.latestRejection` se lee en `mapPanelGuest` y en el camino
legacy (desde `panelRaw`, como `identityWaiver`).

**Número del documento: el front no juzga el texto leído** (respuesta de
backend 2026-11-30). Backend acepta cualquier texto de hasta 30 caracteres y
compara quitando lo que no sea letra o dígito. Lo que dice qué pasó es el
`errorType`:
- `DOCUMENT_NUMBER_UNREADABLE`: HIT no encontró un número. Es un error de
  lectura de HIT, no del huésped. `read` trae el texto que se leyó.
- `DOCUMENT_NUMBER_MISMATCH`: se leyó un número y no coincide con el
  registrado.

⚠️ El JSON de ejemplo del documento muestra «CÉDULA DE CIUDADANÍA» como
`MISMATCH`: era el comportamiento viejo. Hoy llega como `UNREADABLE`.

**Pruebas:**
- Textract completo;
- Didit;
- valores desconocidos;
- respuestas parciales;
- snake_case;
- explicación solo con `action`;
- `documentNumber: null`;
- `UNREADABLE` y `MISMATCH`;
- `faceSimilarity: 0` (dato real) y `null`.

### Fase 2 — Transporte

**`apiClient`:** opción `unwrapData: false`.
- Por omisión el comportamiento no cambia.
- Así no se duplica un `fetch` crudo, y se conservan el 401, los
  encabezados de idioma y el 429.

**`reservationsService.getVerificationAttempts(reservationUuid, guestUuid, signal)`:**
- Los dos UUID se codifican con `encodeURIComponent`.
- Devuelve `{attempts, meta}` ya leídos.
- El `signal` cancela la petición.

**Pruebas:**
- `data` + `meta`;
- el resto de llamadas sigue desenvolviendo igual;
- 401, 404 con `message`, 429 y abort.

### Fase 3 — Mensaje preciso para el huésped (se puede desplegar primero)

- `verification-result.ts` normaliza `failureMessages[].message`:
  - usa los no vacíos y sin duplicados;
  - funciona con la respuesta anidada y con la forma plana legacy.
- `VerifyScreen` los une como mensaje del fallo. Sin ellos,
  `describeVerificationFailure`.
- No cambia la lógica de `canRetry`, agotamiento ni intentos restantes.
- **Pruebas:**
  - con `failureMessages` gana el backend;
  - sin ellos, el copy local;
  - los duplicados y vacíos se filtran;
  - una mutación que ignore `failureMessages` hace fallar una prueba.

### Fase 4 — Último rechazo en la ficha del PM

Tres componentes con nombres que dicen lo que son:
- **`VerificationAttemptDetail`:** el cuerpo genérico de **cualquier** intento
  (sirve para aprobados, en curso y reiniciados).
- **`LatestRejectionCard`:** la presentación del último rechazo en la ficha.
  Usa `VerificationAttemptDetail`.
- **`VerificationAttemptsSheet`:** el historial (Fase 5).

`LatestRejectionCard` se monta en `GuestDocumentRow` solo si hay
`latestRejection`, entre los avisos y `GuestVerificationActions`. Muestra:

- **Encabezado:** «Último intento rechazado · {fecha con `formatVerifiedAt`} ·
  {provider}».
- **Intentos:** solo «N intentos restantes» si
  `verificationSignals.attemptsRemaining` existe. Si no existe, nada.
  - «Usados de máximo» **no** sale de acá: `latestRejection` no trae `meta`,
    y calcular el máximo con los restantes sería inventarlo.
- **Explicaciones:** «Qué significa» (`meaning`) y «Qué hacer» (`action`),
  con `DefinitionItem`. Con varias, una debajo de otra.
- **Número**, según el `errorType` (nunca por el texto de `read`):
  - `DOCUMENT_NUMBER_UNREADABLE` → «No encontramos un número en el
    documento · se leyó: {read}», con la nota «Error de lectura de HIT, no del
    huésped». La instrucción de contactar a soporte ya viene en `action`.
  - `DOCUMENT_NUMBER_MISMATCH` → «Leído: X · Registrado: Y».
- **Rostro:** solo si los dos valores son números → «Similitud {x} de {y}
  requerida».
  - Escala 0–100, en formato `es-CO` con hasta 2 decimales («42,37 de 60»).
  - `faceSimilarity: 0` es un dato real («sin coincidencia») y se muestra.
  - En `NO_FACE_DETECTED` los dos llegan `null` y no hay línea: lo explica
    `meaning`.
  - El 60 no se fija en el front; se muestra lo que llega.
- **Duplicado:** «El mismo documento ya está en otro huésped (por imagen / por
  número)».
- **Lo que vio el huésped** (`guestMessages`): en un `Disclosure` cerrado.
- **Evidencia,** según `evidence.status`:
  - `retained`: miniaturas, más «Fotos disponibles hasta {retainedUntil}».
  - `purged`: «Las fotos de este intento se eliminaron el {purgedAt}».
  - `unavailable`: «No se pudieron guardar las fotos de este intento».
  - `none`: nada.
- **Texto alternativo:** «Intento del {fecha} — Frente». Nunca el número del
  documento.
- **Sin texto propio por código de motivo:** el backend manda `meaning` y
  `action` traducidos.

Cambios en piezas que ya existen:
- **`DocumentPreview`:** suma `kind: "document" | "evidence"`. En evidencia,
  el título es el del intento y no se muestra el aviso de procedencia.
- **`AuthenticatedImage`:**
  - Modo `requireApiOrigin`: si la URL no es del origen de
    `CONFIG.API_URL_GUEST`, **no se descarga** y se muestra «No disponible».
    Se usa para toda la evidencia.
    - Backend confirmó que arma la URL con el host por el que se lo llamó.
    - Nuestro proxy (`api/guest/[...path]`) no reenvía `Host` ni
      `X-Forwarded-*`, así que ese host es el de la API.
    - Funciona en producción, staging y local sin fijar el dominio.
    - Una prueba del proxy fija que esos encabezados no se reenvíen: si
      alguien los agrega, las URLs saldrían con el dominio del front.
  - `AbortController`: el blob se cancela al desmontar.
  - `localeHeaders()` en el fetch.
  - En un 4xx, lee el `message` solo si la respuesta es JSON y del origen
    autorizado, y lo muestra.
  - Pruebas: otro origen no hace fetch; abort al desmontar; 404 con `message`.

### Fase 5 — Historial bajo demanda

- **Apertura:** «Ver intentos» abre un `Sheet` y pide la lista **al abrir**.
  La petición se cancela al cerrar o al cambiar de huésped.
- **Estados:**
  - `LoadingState` mientras carga;
  - error → `FeedbackBanner` con «Reintentar»;
  - 404 → el `message`;
  - vacío → `EmptyState`.
- **Intentos plegables:** cada intento va en un `Disclosure`. El más reciente
  arranca abierto y los demás cerrados. Las fotos se montan y se descargan
  **solo al expandir**, porque `Disclosure` no monta lo cerrado.
- **Cada intento:** fecha, proveedor y `StatusPill` por `outcome`:
  - `passed` → «Aprobado»;
  - `rejected` → «Rechazado»;
  - `in_progress` → «En curso»;
  - `reset` → «Reiniciado»;
  - `unknown` → «Sin estado».
  - Con `countsAsAttempt: false`, la nota «No contó como intento».
- **Pie:** sale **solo** de `meta`: «{attemptsUsed} de {maxAttempts}
  intentos usados · las fotos se guardan {retentionDays} días».
- **Botones:** uno explícito para actualizar el historial, y recarga tras
  reiniciar o exonerar con el Sheet abierto.
- **Pruebas:**
  - pide solo al abrir y cancela al cerrar;
  - estados;
  - solo el primero abierto;
  - las fotos de un intento cerrado no se piden;
  - el pie solo con `meta`.

### Fase 6 — Guía de captura y QA

- **Guía:** la de `DocumentUpload.tsx` pasa a la lista del documento:
  superficie plana y oscura, sin flash, documento completo y derecho, sin dedos
  encima.
- **Fuera hasta que backend lo resuelva de su lado:** la sugerencia del
  pasaporte.
  - La regla ya está: 2 rechazos con `failureReason ===
    "document_image_quality"`, solo `cc`/`ti`; `document_glare` no cuenta.
  - El portal solo ve el último motivo, así que no la puede contar exacta.
- **Privacidad:** ningún intento, número ni foto va a `localStorage`, cachés
  persistentes ni logs.

## 3. Archivos

| Archivo | Cambio |
|---|---|
| `features/reservations/lib/verification-attempts.ts` (+ test) | nuevo |
| `lib/api-client.ts` (+ test) | `unwrapData: false` |
| `features/reservations/services/reservations-service.ts` (+ test) | `latestRejection`; `getVerificationAttempts` |
| `features/reservations/components/VerificationAttemptDetail.tsx` (+ test) | nuevo |
| `features/reservations/components/LatestRejectionCard.tsx` (+ test) | nuevo |
| `features/reservations/components/VerificationAttemptsSheet.tsx` (+ test) | nuevo |
| `features/reservations/components/GuestDocumentsCard.tsx` | monta la tarjeta; `DocumentPreview.kind` |
| `features/reservations/components/AuthenticatedImage.tsx` (+ test) | `requireApiOrigin`, abort, idioma, `message` |
| `features/reservations/components/identity-document-meta.ts` | copy de evidencia |
| `features/checkin/lib/verification-result.ts` (+ test) | `failureMessages` |
| `features/checkin/components/VerifyScreen.tsx` (+ test) | usa `failureMessages` |
| `features/checkin/components/DocumentUpload.tsx` | guía de captura |
| skill `hitguest-api-contracts` §2c-quater | actualizar al probar Textract |

**Primitivas:** todo se arma con las que existen: `DefinitionItem`, `Disclosure`, `FeedbackBanner`, `Note`, `StatusPill`, `Sheet`, `EmptyState`, `LoadingState`, `Button`. `DocumentThumbnail` vive en `GuestDocumentsCard.tsx`; si el Sheet lo usa desde otro archivo, se sube a un componente propio de la feature.

## 4. Verificación

- **Gate:** `npm run verify`, `next build`, `git diff --check` y mutaciones en
  las tres reglas clave (fotos solo con `retained`, `failureMessages` gana,
  otro origen no descarga).
- **En vivo:**
  - Didit real ya existe en la cuenta de prueba.
  - Textract en una reserva desechable con la verificación «Esencial».
    ⚠️ Cada intento cuenta contra el tope y puede facturar; reiniciar al
    terminar.
- **Roles:** PM dueño y staff con `reservation.view`. ⚠️ Hace falta una
  cuenta de staff de prueba.
- **Tamaños y accesibilidad:** 375, 768, 1280 y 1920 px; teclado, foco y
  lector; consola sin errores.
- **Caché:** la pestaña Red con `no-store`, y que los object URL se revoquen
  al cerrar.

## 5. Preguntas abiertas

✅ Backend respondió las 5 preguntas el 2026-11-30 (detalle en el skill
`hitguest-api-contracts` §2c-quater):

| Pregunta | Respuesta |
|---|---|
| Rostro | 0–100, umbral 60 hoy |
| URLs de evidencia | host de la API, Bearer, sin firmar |
| Lista de intentos | sin paginar; tope de 50 entre todas las reservas del huésped |
| Número | el front no juzga el texto; manda `errorType` |
| Pasaporte | regla definida; el portal todavía no la puede contar |

Siguen abiertas para backend (ninguna bloquea):
- Un huésped con `passed` (viejo) y `rejected` (nuevo) tiene
  `attemptsUsed: 1`. ¿Un aprobado no cuenta, o el rechazo es de una segunda
  sesión?
- Con el tope de 50, un huésped con muchas reservas podría perder sus
  intentos viejos de esta. Es improbable; solo se anota.

Para producto:
- **Zona horaria de las fechas:** el panel tiene dos criterios (tarjeta =
  navegador; Operaciones = Bogotá). Este módulo sigue el de la tarjeta.
  ¿Unificamos?

## 6. Orden

1. Fase 3. Es chica y el huésped ve el mensaje nuevo en todos los caminos.
2. Fases 1 y 2.
3. Fase 4.
4. Fase 5.
5. Fase 6 y la prueba en vivo con Textract.

## 8. Cómo quedó (2026-11-30)

Diferencias con lo planeado:
- La vista ampliada de la evidencia vive dentro de `VerificationAttemptDetail`
  (su propio `Dialog`, también con `requireApiOrigin`). No hizo falta
  `DocumentPreview.kind`.
- `DocumentThumbnail` se sacó a su propio archivo y ahora tiene nombre
  accesible («Ampliar: …»).
- La fecha usa `formatDateTime` (`identity-document-meta.ts`), el mismo
  formateador que ya usaba la tarjeta.
- `Disclosure` tenía un defecto de tipos: el `title` HTML de Radix
  intersectado con el suyo solo aceptaba texto. Se corrigió en la primitiva.
- La guía de captura va en el aviso previo de `VerifyScreen`, que es donde se
  toman las fotos del OCR. `DocumentUpload` es el del formulario.

Verificación:
- `npm run verify` y `next build` en verde; `git diff --check` limpio.
- Mutaciones detectadas:
  - fotos sin `retained`, tanto en la lectura como en la UI;
  - miniatura sin `requireApiOrigin`;
  - todos los intentos abiertos;
  - intentos sin dato;
  - el portal ignorando `failureMessages`.
- Navegador (build de producción, rechazo real de Didit):
  - tarjeta a 1280 y 375 px sin desborde y sin códigos;
  - el historial se pide solo al abrir y arranca con el más reciente
    abierto;
  - pie «1 de 3 intentos usados · Las fotos se guardan 30 días».
- Pendiente:
  - Textract con evidencia (no hay ninguno en los datos);
  - fotos en el dominio desplegado (desde `localhost` el CORS del backend
    las bloquea);
  - cuenta de staff.
- Intermitente: en mi árbol, 2 de 8 corridas de la suite completa dieron
  errores no manejados.
  - Uno vino de `Header.test.tsx` (temporizador de foco de Radix con jsdom
    ya cerrado), un archivo no tocado.
  - El otro (6 errores) no se pudo capturar.
  - Sobre el commit anterior, 4 de 4 limpias. No está atribuido.

