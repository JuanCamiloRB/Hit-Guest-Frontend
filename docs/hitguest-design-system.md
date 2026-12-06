# Sistema visual de HitGuest

Este documento es el contrato visual del frontend. No es una colección de
recomendaciones: cualquier interfaz nueva debe construirse con los tokens y las
primitivas descritas aquí. Una pantalla puede componer estas piezas, pero no
crear una segunda versión local de ellas.

La fuente ejecutable de los tokens es `src/app/globals.css`. Si este documento y
el CSS difieren, primero se corrige la inconsistencia; no se agrega un estilo
local para resolverla.

## 1. Principios

1. **Marca e interacción son trabajos distintos.** Los colores oficiales de
   marca identifican a HitGuest; `primary` y `secondary` son sus versiones con
   contraste AA para botones, enlaces, foco y selección.
2. **El color tiene un significado.** Morado para interacción y selección;
   navy para jerarquía y datos; verde, ámbar, azul y rojo únicamente para
   estados semánticos.
3. **Una necesidad, una primitiva.** Botones, campos, avisos, estados, tarjetas,
   diálogos y tablas se consumen desde `src/components/ui`.
4. **La jerarquía nace de tipografía, espacio y contraste.** No se agregan
   gradientes, sombras intensas, líneas decorativas o colores por pantalla.
5. **Los estados son parte del componente.** Hover, focus, active, disabled,
   loading, error, vacío y actualización no se reconstruyen en cada vista.

## 2. Color

### Marca

| Token | Valor | Uso |
|---|---:|---|
| `brand-navy` | `#222755` | Logo, identidad y acentos institucionales |
| `brand-purple` | `#9D4CF2` | Logo, ilustración y acentos no textuales |
| `brand-blue` | `#5467FA` | Identidad secundaria |
| `brand-white` | `#F9FBFA` | Fondo oficial |

### Interacción

| Token | Uso |
|---|---|
| `primary` / `primary-hover` | Acción principal, enlaces, selección y foco |
| `secondary` / `secondary-hover` | Acción secundaria con relleno |
| `destructive` / `destructive-hover` | Relleno del botón destructivo. Mismo rojo que `danger` (un solo rojo en pantalla); el texto de error va siempre en `danger` |
| `accent` | Hover neutro de controles ghost, menús y opciones |

Nunca se usa `brand-purple` como relleno de un botón con texto: `primary` es la
variante que cumple contraste.

### Tinta, superficies y estado

- `ink`: títulos, nombres, importes y datos principales.
- `ink-2`: descripción y texto de apoyo.
- `ink-3`: metadatos y encabezados pequeños.
- `ink-4`: ausencia visual (`—`), nunca texto informativo.
- `rule`: divisores y bordes de superficie.
- `sunk`: pistas y superficies hundidas.
- `table-head` (lavanda `#ECEEFA`): el encabezado de toda tabla. `table-head-accent`
  (morado ~18 %, la columna de identidad de Alojamientos) y `table-head-soft`
  (morado ~10 %, su precio), con texto `primary-hover` (con `primary` el
  morado fuerte bajaría a 4.0:1). Opacos a propósito: la columna fija pasa por
  encima del resto al desplazar (2026-11-24).
- `timeline-bar` (lila `#E4D3F8`) y `timeline-bar-strong` (`#D3B8F3`): la barra
  de una estadía en el calendario de ocupación, con texto `ink`; `-strong` es su
  hover y las rayas de «En progreso». Más suave que `primary` sólido (2026-11-26):
  un morado más claro con texto blanco no llega a 4.5:1. No es `table-head-accent`
  porque ese es el lila del encabezado y la barra se perdería encima.
- `card` / `background`: superficies base.
- `success`, `warning`, `info`, `danger` y sus pares `*-sunk`: estados. No son
  colores decorativos ni series de gráficos.

**Un solo juego de tokens (DS-7a, 2026-11-12).** Los nombres heredados de
shadcn (`muted-foreground`, `foreground`, `muted`, `border`, `card-foreground`,
`popover-foreground`, `accent-foreground`) son alias de los HIT en
`globals.css` y no se escriben en el código: antes tenían otros valores y
dejaban dos grises (#71717a y `ink-3`) y dos rojos. En su lugar: `text-ink-3`,
`text-ink`, `bg-sunk`, `border-rule`, `text-danger`.

Los valores hexadecimales solo se declaran en `globals.css`. Las marcas de
terceros pueden conservar su color oficial únicamente dentro del componente
compartido que las representa (`ChannelLogo`).

## 3. Tipografía

- **Gabarito (`font-sans`)**: títulos `h1`–`h4`, cifras protagonistas y marca.
- **Poppins (`font-secondary`)**: cuerpo, controles, tablas y metadatos.
- Escala permitida (decisión A, 2026-11-11): utilidades Tailwind nombradas
  (`text-xs` 12 px, `text-sm` 14 px, `text-base` 16 px, `text-lg`, `text-xl`,
  `text-2xl`, `text-3xl`). No hay tamaños intermedios: lo que era 9–11 px es
  `text-xs` y lo que era 13 px es `text-sm`. No se agregan `text-[Npx]`.
- Pesos: `medium` para controles, `semibold` para énfasis y `bold` para títulos
  o cifras. Un párrafo completo no se presenta en bold. Sin `black`,
  `extrabold`, `light` ni `thin`.
- **Caso de oración en toda la interfaz** (decisión 2026-11-11): datos,
  estados, insignias, encabezados de tabla y botones. Las mayúsculas solo
  existen en la primitiva `Overline`, para rótulos de grupo de navegación de
  una o dos palabras («Sistema»). El tracking de la escala se permite para
  dígitos de un código; no el arbitrario.
- Cada pantalla tiene un solo `h1` (`PageHeader`); las secciones usan niveles
  consecutivos. Los títulos salen de `Heading`, con cinco tamaños: `page`
  (2xl, 3xl desde `sm`), `title` (xl), `section` (base), `subsection` (sm) y
  `group` (xs). Todos en Gabarito bold (DS-7b).

## 4. Espaciado, bordes y elevación

- Se usa la escala de espaciado de Tailwind; no se inventan valores arbitrarios
  para corregir una pantalla aislada.
Radios (cuatro, decisión 2026-11-11), y `xs` para microcontroles:

- `rounded-xs`: casillas y microcontroles de 16 px.
- `rounded-md`: controles (botones, campos, selectores).
- `rounded-lg`: avisos y piezas dentro de una tarjeta.
- `rounded-xl`: tarjetas, tablas, paneles y diálogos.
- `rounded-full`: avatar, indicador o pastilla; no contenedores generales.

Sin `rounded` suelto, `rounded-sm`, `rounded-2xl` ni `rounded-3xl`.
- `border-input`: campos editables, en el azul de marca (`brand-blue` #5467FA, 4.47:1 sobre card). El navy se descartó: a 1 px se leía gris. Su hover es `primary`; `input-hover` queda para el hover de tarjetas y opciones seleccionables.
- `border-rule`: divisores y superficies.
- `shadow-xs`: control elevado.
- `shadow-sm`: tarjeta estándar.
- `shadow-md`: un panel flotante propio (lista desplegable), nunca una tarjeta.
- Sombra alta (`lg`, `xl`, `2xl`): solo overlays de `components/ui`
  (`Dialog`, `AlertDialog`, `Sheet`, `Popover`).
- Medidas: la escala de espaciado (`w-45` = 180 px, `max-w-12` = 3 rem). Las
  medidas relativas a la pantalla (`max-h-[90vh]`, `w-[95vw]`, `%`) se permiten
  porque no tienen equivalente en la escala.
- Las tablas y secciones de datos no llevan sombras decorativas.
- **Opacidad (DS-7f):** solo `5`, `10`, `20`, `30`, `50`, `70` y `80` (y `0`/`100`
  en `opacity-`). 5–10 para tintes de selección (`bg-primary/5`), 20–30 para
  bordes de estado (`border-warning/30`), 50 para superficies hundidas y hover
  (`bg-sunk/50`), 70–80 para texto y vidrio sobre oscuro (`text-white/70`).

No se permiten `rounded-[…]`, `shadow-[…]`, gradientes ni transformaciones de
escala en hover.

## 5. Componentes autorizados

| Necesidad | Componente |
|---|---|
| Acción | `Button`, eligiendo la variante por intención: `default` (principal, una por vista), `secondary`, `outline`, `ghost`, `link`; `destructive`, `outline-destructive` y `ghost-destructive` para eliminar o desconectar; `outline-warning` para lo que pide atención sin destruir («Configurar (requerido)», exonerar); `accent` para lo destacado de HitGuest que además se pulsa (el saldo del header: `bg-primary/10`, borde `primary/30`, texto ink; con saldo bajo o agotado, `outline-warning`/`outline-destructive`); `outline-accent` para el paso siguiente de una secuencia junto a su par neutro («Siguiente» al lado de «Anterior» en el pie de las tablas: borde `primary`, texto `primary-hover` y halo `ring-primary/10` en reposo; el foco sigue siendo el contorno sólido); `link-inherit` para la acción dentro de un aviso; `inverse` sobre superficies oscuras; `overlay` sobre una foto; `field` para un disparador con forma de campo (fecha, mes) con `data-placeholder` sin valor. `outline`/`ghost` con `aria-pressed` son conmutadores. Tamaños: `sm` 32, `default` 40, `lg` 44 y `xl` 48 (solo portal del huésped); `icon-sm`/`icon`/`icon-lg`; `inline` toma el tamaño del texto. Un enlace con forma de botón es `Button asChild` sobre `Link`. Desde la pantalla, `className` solo lleva layout (ancho, márgenes, posición, alineación). |
| Enlace de dato | `TextLink`: un dato que navega (nombre del huésped, contacto, reserva), en tinta y morado al pasar. Una acción con forma de enlace es `Button variant="link" asChild` |
| Pulsable sin forma de botón | `UnstyledButton` (tarjetas seleccionables, filas, ítems de menú, encabezados que ordenan): `type="button"` y el foco del sistema; la forma, con tokens. Nunca con relleno sólido: eso es un `Button` |
| Campo | `Input`, `PasswordInput` (contraseña o secreto, con mostrar/ocultar accesible), `Textarea`, `Select`, `PhoneInputField`, `FileInput` (oculto; lo abre un Button o una zona de carga) |
| Buscador | `SearchField label size`: el `Input type="search"` con la lupa adentro, a la izquierda, en `primary`. Nombre por `label` (aria-label) o por un `Label htmlFor` de la pantalla con el mismo `id`; `size` `sm` 36 (barra densa de una tarjeta), `default` 40, `lg` 44 (junto a un `Button lg`); `className` solo layout del contenedor. Es el buscador de la app: había seis armados a mano con tres colores de lupa y tres alturas (2026-11-25). `design:check` (`handmade-search`) detecta la lupa de lucide (`Icon icon={Search}` o `<Search />`, también con alias) posicionada con `absolute`; NO detecta otras formas (una envoltura propia, un ícono por CSS), así que la revisión sigue siendo necesaria |
| Selector con buscador | `Combobox value onValueChange options`: reemplaza a `Select` cuando la lista es larga (países, monedas). Disparador con la apariencia de `SelectTrigger` (`id`, `aria-invalid` y `aria-describedby` van en él); abierto, buscador que filtra sin acentos ni mayúsculas y `listbox` con flechas, Enter y Escape; `loading` muestra `loadingText` y `aria-busy` y no abre, pero NO deshabilita: el disparador sigue enfocable para que el salto al primer campo inválido llegue aunque el catálogo esté en vuelo; `name` para formularios planos El disparador comparte `selectTriggerClasses` con `SelectTrigger` (una sola fuente de estados). |
| Entero con − y + | `NumberStepper value onValueChange min max step`: «Huéspedes», noches. Una caja con apariencia de campo, dos `Button ghost` con nombre (`decrementLabel`/`incrementLabel`) deshabilitados en los límites y un input numérico centrado que al salir se acota a [min, max] (vacío → min); `id`/`aria-invalid`/`aria-describedby` van en el input Es un `spinbutton` (valor y límites anunciados; ↑/↓ cambian de a `step`). |
| Monto con moneda | `MoneyField amount onAmountChange currency onCurrencyChange currencies`: «Precio total». Una caja con apariencia de campo: monto a la derecha con cifras tabulares (dígitos, puntos y comas tal como se escriben; el campo no decide cuál es decimal). El número lo lee `parseAmountText` (`lib/amount-text`), sin adivinar: «650.000» es 650000, «650,5» es 650,5, «650.0000» es inválido; con separadores, el formulario muestra «Se registra como …» (`formatMoney`). Nunca `Number(texto)`: «650.000» daba 650 y la moneda como `Select` sin borde propio con nombre `currencyLabel`; `loadingCurrencies` la deshabilita y muestra «…» |
| Campo de solo lectura | `ReadOnlyField label value hint locked`: un dato con forma de campo que no se edita (documento al retomar el check-in, correo de la cuenta). Caja `Surface tone="sunk"`, `role="textbox"` + `aria-readonly`, nombrado por su rótulo; «—» sin valor |
| Error y ayuda de campo | `FormMessage` con react-hook-form; sin él, `FieldError` (error; `compact` en filas densas) y `FieldHint` (la ayuda que pasa a error con `invalid`, mismo nodo y mismo `id`) |
| Catálogo que no cargó | `CatalogError what consequence retrying onRetry` (`components/shared/catalog-error.tsx`): bajo el campo que depende de un catálogo (tipo, estado, país, categoría), un `FieldError` con «No pudimos cargar {what}.», la consecuencia («Sin tipo no se puede guardar.») y «Reintentar» como `Button variant="link" size="inline"`; mientras reintenta dice «Reintentando…». Nunca un `console.error` mudo ni ids de respaldo inventados |
| Marca de obligatorio | `RequiredMark` (`components/shared/required-mark.tsx`): el asterisco `text-danger` dentro de la `Label`; la leyenda «* Campos obligatorios» va en el pie (`FormActionBar status` o `DialogFooter`) |
| Etiqueta de campo | `Label` asociada mediante `htmlFor`; `Label variant="plain"` cuando envuelve otra cosa (casilla + texto largo, zona de carga); texto auxiliar con `FormDescription` |
| Selección | `Checkbox`, `Radio` (nativo, grupo por `name`), `Switch`, `Tabs` (activa: card + texto `primary` + borde `primary/30`; `TabsList size="sm"` para muchas pestañas en poco ancho; desde la pantalla solo la grilla y el ancho) |
| Interruptor con texto | `SwitchField label description error variant tone size`: la fila «título + explicación + interruptor». El título es el nombre del control (`htmlFor`), la explicación y el error quedan en `aria-describedby` y con error es `aria-invalid`. `variant="boxed"` (fila propia en un diálogo) o `"plain"` (dentro de una fila que ya existe); `tone` tiñe la fila por su estado (`warning`, `danger`); `size="sm"` para la fila compacta de un encabezado. Un interruptor suelto en una fila con otro contenido lleva `aria-label` |
| Casilla con texto | `CheckboxField label action checked onCheckedChange disabled`: la fila de consentimiento («Acepto los Términos…»). `Label htmlFor` explícito (un Radix Checkbox es un botón: envolverlo en un `<label>` no lo activa de forma fiable) y la acción relacionada (el enlace a los términos) va FUERA de la etiqueta, para no anidar un enlace dentro de un control. Superficie `sunk` interactiva |
| Casilla en tarjeta | `CheckboxCard label description checked onCheckedChange disabled name value`: la casilla cuya tarjeta entera es la etiqueta (grilla de comodidades, canales, documentos a pedir). Marcada es `Surface tone="selected"` (borde `primary/30` + tinte `primary/5`), sin marcar la base con hover `interactive`; deshabilitada se hunde en `ink-3`. Misma regla que `CheckboxField`: `Label htmlFor` HERMANA del Radix Checkbox, nunca lo envuelve; el clic en cualquier punto de la tarjeta activa el control una sola vez, y el `click` que Radix despacha desde su `<input>` oculto dentro de un `<form>` se ignora (si no, el re-marcado no termina: React #185). `description` queda en `aria-describedby`, no en el nombre |
| Zona de carga | `UploadZone accept multiple status title hint uploadingLabel errorMessage onFiles onRejected onRetry disabled`: el hueco punteado (`Surface dashed`) que es un `UnstyledButton` real y, como hermano, el `FileInput` oculto que abre (`aria-controls`); nunca un input dentro del botón. Arrastrar encima lo tiñe de `primary`; soltar y elegir filtran igual por `accept` (`onFiles` lo aceptado, `onRejected` el resto) y el input se vacía para repetir el mismo archivo. `uploading` es indeterminado (`Spinner` + `uploadingLabel`, `aria-busy`, botón deshabilitado; nunca «N de M»); `error` muestra `FeedbackBanner danger compact` con «Reintentar» si hay `onRetry` (`type="button"`: dentro del formulario de propiedad, sin él reintentar ENVIABA la propiedad) |
| Foto elegida | `PhotoPreview file alt onReplace replaceLabel accept capture disabled`: la foto local que se acaba de tomar, grande (`object-contain` sobre `sunk`) para que se note si salió movida, con su nombre y «Tomar otra», un `Button outline` que abre su propio `FileInput` oculto (mismo `accept`/`capture`: el toque es el gesto que el navegador exige para abrir la cámara). La URL `blob:` se libera al cambiar o desmontar. Portal del huésped (frente, reverso, selfie) |
| Superficie | `SectionCard` (sección con título), `Card` (encabezado y cuerpo estándar) o `Surface` (la superficie sola; el interior lo arma la pantalla). `Surface as=` para la etiqueta semántica, `flat` sin sombra (cuadrículas densas, dentro de otra superficie), `floating` para un panel flotante propio (radio y sombra `md`, como `Select`). Variantes: `tone` (`inverse` sobre primary; `brand` la barra navy de la marca, `sidebar` como superficie con texto blanco: el periodo del calendario, con `Heading tone="inverse"`, `Button inverse` y la acción principal en `default`; `selected` borde de selección; `accent` lo destacado, el tinte de `Note accent` (`primary/5`, borde `primary/20`: la tarjeta del saldo del Tablero; adentro no va una selección `primary/5`, se perdería); `warning`/`danger` borde de estado; `sunk` hundida: un panel dentro de una tarjeta o una fila apagada), `interactive` (borde `input-hover` al pasar), `dashed` (hueco punteado), `flat`, `floating`. Desde la pantalla solo layout: relleno, overflow, grilla. El título de una tarjeta es `Heading` (`CardTitle` se retiró: era un div sin semántica). `CardHeader divided` separa el encabezado con el divisor del sistema (la franja `border-b bg-sunk/50` a mano se retiró) |
| Modal | `Dialog`, `AlertDialog` o `Sheet`. Al cerrar, el foco vuelve a quien abrió aunque no haya `Trigger` (`useRestoreFocusToOpener`, en `ui/dialog.tsx`: Radix solo lo hacía con `DialogTrigger`). Un formulario largo usa `DialogContent layout="panel"`: `DialogHeader divided` y `DialogFooter divided` quedan fijos y `DialogBody` es lo único con scroll, así la acción principal nunca queda bajo el scroll (precedente: `ReservationDialog`) |
| Estado corto | `StatusPill tone=…` (`success`, `warning`, `info`, `danger`, `idle`, `accent`, `none`): punto + palabra; un estado nunca va solo por color |
| Etiqueta corta (clasificación) | `Badge tone=…` (`neutral`, `accent`, `success`, `warning`, `danger`, `info`, `surface` sobre foto o mapa, `integration` la conexión con un PMS o canal (`secondary/10`, texto `secondary-hover`), `data` una cifra que importa como el precio (`primary/10`, borde `primary/30`, texto `primary-hover`; dentro de una fila de tabla se llena de `primary-hover` con texto blanco al pasar por la fila, sin hover propio fuera de ella)): clasifica, no es un estado (sin punto). Misma forma que StatusPill. `size="md"` (más aire, 28 px) dentro de una tabla cómoda |
| Pantalla | `Page` (contenedor: ancho máximo y espacio entre bloques; el relleno lo da `<main>`) y `PageHeader` (el único `h1`: `title`, `description`, `actions`, `eyebrow` con `PageBreadcrumb`, `titleAddon`) |
| Barra lateral del panel | `SidebarProvider` (estado contraída/ancha en `localStorage` y en la cookie `hitguest_sidebar`, que el layout lee para pintar desde el servidor; al montar, la cookie se alinea con lo guardado; trae su propio `TooltipProvider`; `collapsible={false}` para el menú móvil), `SidebarRoot` (`<aside>` `w-64`/`w-16`; la transición se activa dos cuadros después de montar, para que el ajuste inicial no se anime), `SidebarTrigger` (`PanelLeftClose`/`PanelLeftOpen`, `aria-expanded` + `aria-controls`), `SidebarItem href icon label active badge` (contraída: solo ícono, etiqueta `sr-only` + `Tooltip` a la derecha; el mismo árbol en los dos estados, así conmutar no recrea el enlace ni pierde su foco) y `SidebarGroupLabel` (`Overline`; contraída, solo la regla). Tokens `sidebar/*` (navy); el activo en `primary` |
| Ayuda flotante | `Tooltip` + `TooltipTrigger asChild` + `TooltipContent side` dentro de un `TooltipProvider` por layout: el nombre de un control que solo muestra un ícono. Refuerzo visual, nunca el único nombre accesible (`aria-label` o `sr-only` aparte). `bg-ink`, texto blanco `xs`, flecha |
| Detalle al pasar, enfocar o tocar | `Toggletip content side align` + `ToggletipTitle`, `ToggletipLine tone` (un estado, con su marca) o `ToggletipLine icon` (un dato, con el ícono de lo que es en ink-3), `ToggletipNote`: el detalle corto de un control que ya se entiende solo (la celda de estado de Operaciones). Sobre `Popover`, no `Tooltip`: abre al pasar el mouse (espera de 120 ms), al enfocar con teclado (no con el foco de un clic) y al tocar; un clic con el detalle abierto por hover lo fija; Escape y un clic fuera cierran. No mueve el foco y queda enlazado por `aria-describedby` mientras se ve. Uno abierto a la vez; se cierra al desplazar; un clic dentro no llega a la fila. Sin fijar, ni el panel ni el envoltorio de Radix capturan el puntero (regla en `globals.css`): bajar por una columna abre cada celda. Fondo `card` con borde `rule`, para que los tonos de estado conserven su contraste; cada línea lleva la marca de forma del tono |
| Barra fija al pie (portal) | `BottomBar`: la acción principal de cada paso del check-in, fija al pie, vidrio sobre el contenido y divisor del sistema; el contenido centrado a `max-w-lg`. `className` es el layout del contenido (`flex gap-3`). La pantalla reserva su `pb-24` |
| Barra de acciones de un formulario (panel) | `FormActionBar status`: las acciones («Cancelar», «Guardar») de un formulario largo del panel, pegajosa al pie de su contenedor (`sticky bottom-0 z-20`, ancho de la `Page`, no de la ventana) con la misma superficie de vidrio y divisor que `BottomBar` (`bottomBarSurface`, en `ui/bottom-bar.tsx`). `status` es el texto de apoyo a la izquierda («* Campos obligatorios», «Cambios sin guardar»); los `Button` van a la derecha. Es una región con nombre («Acciones del formulario»). El formulario reserva su `pb-24`. No es la `BottomBar` del portal |
| Título | `Heading level={1–4}`: el nivel es la jerarquía y `size` cómo se ve (`page`, `title`, `section`, `subsection`, `group`; por omisión según el nivel). `tone`: `ink`, `muted` (rótulo pequeño), `inverse` (superficie oscura). Desde la pantalla solo layout |
| Rótulo de grupo | `Overline` (único uso de mayúsculas) |
| Aviso | `FeedbackBanner tone=… mode=…`: `title`, `action`, `density="compact"` en tarjetas y filas, `icon` cuando el ícono tiene significado propio (cámara, reloj, correo), `layout="bar"` para una franja a todo el ancho (aviso de saldo, cabecera de un cajón). Una fila que solo se tiñe por su estado (`bg-danger-sunk/40`) no es un aviso |
| Plegable | `Disclosure title variant defaultOpen`: un bloque que se abre y cierra desde su título (botón real, `aria-expanded`). `row` para una lista de preguntas (la lista pone `divide-y divide-rule`), `inline` para un detalle secundario dentro de un aviso. Nunca `<details>` a mano |
| Nota | `Note tone density icon as`: la aclaración breve junto a un campo, un paso o una lista. `neutral` (hundida) o `accent` (tinte `primary/5` + borde `primary/20`: lo destacado, el siguiente paso); `compact` (xs) o `default` (sm); `icon` decorativo; `as="div"` para varios párrafos, `"ul"` para una lista. No anuncia nada: lo que cambia o pide atención es `FeedbackBanner`; la caja que agrupa contenido es `Surface tone="sunk"` |
| Carga | Una forma por espera: acción → `Button loading` (`loadingLabel` opcional; el indicador ocupa el lugar del ícono y el botón conserva color y foco, sin `disabled`); carga inicial → `LoadingState` (`rows`, `spinner` en bloque —`page` para la pantalla entera, `showLabel` para ver el texto— o `inline` junto a un texto, `compact` en xs) o `Skeleton` (`inline` dentro de texto o de un botón); datos ya en pantalla → `RefreshIndicator`; el indicador solo (junto a un interruptor, sobre una foto) → `Spinner size tone label` |
| Progreso | `Progress value max label size tone`: pista `sunk`, avance `primary` (o `success` al terminar), `xs` 4 px para los pasos de un flujo, `sm` 6 px en filas de datos, `md` 8 px como protagonista. `label` obligatorio (nombre del `progressbar`); el valor se recorta a `[0, max]` |
| Cifra protagonista | `Figure size tone kind as`: saldo, importe, conteo o código, en Gabarito bold con dígitos tabulares (§3). `md` dentro de una frase, `lg` en una tarjeta, `xl` protagonista de la pantalla; `absent` (ink-4) para el «—»; `warning`/`danger` para un saldo bajo o agotado; `kind="code"` abre el tracking |
| Término y definición | `DefinitionItem icon label prominent hint` dentro de un `<dl>` que pone la pantalla (su layout es de ella): ícono dentro del `dt`, definición alineada con el texto; `prominent` cuando la definición es el dato |
| Vacío | `EmptyState` (`empty` o `no-results`; `icon` recibe el componente de lucide y lo pinta en `2xl` light) |
| Tabla | **Toda tabla de listado es `DataTable`** (estándar de tablas, plan 20261120; `design:check` rechaza importar `ui/table` fuera de la primitiva: `handmade-table`). `serverPagination` (página del servidor: `pageIndex`, `pageCount`, `total` o `null`, `range` del servidor, `onPageChange`, `loading` deja la página anterior a la vista; sin orden por columna), `getRowTone` («warning»: la fila que ES un aviso), `isRowSelected` (la fila abierta en un panel), `footerText` (el pie en otro idioma), `meta.span` (celdas unidas: una leyenda en vez de varias vacías; `0` = la cubre una anterior). Agregar filas al final (carga progresiva) no devuelve a la página 1; buscar, filtrar u ordenar sí. Las columnas tienen que ser ESTABLES (constante de módulo o `useMemo`): TanStack monta cada celda como componente y una función nueva por render la remonta (el clic cae en un botón que ya no existe). Además: `pageSize` (10), `itemLabel` («Mostrando 1–10 de 28 alojamientos» + «Página 1 de 3»; sin paginador con una sola página), `getRowHref` (la fila entera navega reenviando el clic al enlace real de una celda, `TextLink`, con sus modificadores: Cmd/Ctrl+clic abre pestaña nueva; soltar tras seleccionar texto no navega). Las columnas de texto llevan `sortingFn` con `Intl.Collator` (TanStack, sin él, elige el criterio muestreando filas y deja «Álamo» tras «Zebra») y `renderMobileRow` (bajo `md`, fila apilada con la misma página y orden, en vez de seis columnas con scroll). Un dato ausente es «—» en `ink-4`, nunca un 0 inventado. Columnas agrupadas (`columns` anidadas) con su `colSpan`; `meta.align: "end"` para una columna de cifras (montos, precio): encabezado y celdas a la derecha y la flecha de orden ANTES del rótulo, para que el rótulo termine donde terminan las cifras (sin esto el botón de orden se encoge al contenido y el rótulo queda a la izquierda aunque pida `justify-end`; Tablero, 2026-11-27); `meta.headerClassName` y `meta.cellClassName` solo para otro layout; `meta.sticky: "left"` fija la columna al desplazar de lado, con fondo opaco y el mismo hover de fila (`TableRow` lleva `group/row`). Encabezado en `table-head` con un divisor `rule/70` entre columnas; la columna ordenada y el hover del encabezado en `primary-hover`; `meta.headerTone` (`accent` | `soft`) tiñe el encabezado de una columna de morado. `density="comfortable"` para un listado de pocas columnas (Alojamientos): encabezado de 44 px, filas de 56 px, 16 px a los lados desde 1024 px de TABLA (`@container`, `@5xl`) y 12 px por debajo, para que a 1280 px de ventana no aparezca el desplazamiento lateral; además la tabla lleva la sombra de una tarjeta. El pie resalta «Siguiente» con `Button outline-accent` y deja «Anterior» en `outline` (diseño de Alojamientos, 2026-11-24) |
| Celda de estado | `StatusTile tone icon count label` + `StatusTileSkeleton`: la celda de ancho fijo (64 × 32 px) de una tabla densa; con un contador largo («10/13») la pantalla omite el ícono, que ya está en el encabezado. `tone` `success` · `warning` · `danger` · `idle` (configurada, todavía no corre: ícono gris sin marca) · `data` (un DATO, no un estado: la capacidad; el morado claro de HitGuest como `Badge accent`: `bg-primary/10`, borde `primary/30`, ícono y cifra en `primary-hover`, porque `primary` bajaría a 4.41:1 sobre una fila en hover; sin marca) · `none` (no configurada o no declarada: guion y borde punteado). La marca de FORMA sigue al tono (✓, reloj, ✕): el estado nunca depende solo del color. `label` es el nombre accesible completo («Contrato: firmado»); `children` reemplaza al ícono (canales del link con `DeliveryChannelIcon`). Es un `<button type="button">` para abrir su `Toggletip` |
| Ícono | `Icon icon={…}` (escala `xs`…`4xl`, trazo `light`/`regular`/`bold`, decorativo salvo `label`) |
| Movimiento de una estadía | `MovementMark kind size bordered label`: el cuadro de check-in (`success`, flecha que entra) o de checkout (`warning`, flecha que sale) con el ícono blanco (5.3:1). La misma marca en la leyenda, en la barra de ocupación y en la grilla del mes: el movimiento se lee por el ícono además del color. `bordered` (borde blanco de 2 px) sobre la barra morada; `size` `sm` 20 · `md` 24; decorativa salvo `label` |
| Selección múltiple | `MultiSelect label allLabel options selected onToggle onClear icon selectedWord`: un filtro de varias opciones (propiedades, alojamientos del calendario). Disparador `Button field` que dice lo elegido («Todas las propiedades», el nombre de la única o «3 propiedades»); abierto, «todas» arriba (vacío = todas) y una `Checkbox` por opción con su `Label htmlFor` HERMANA. `label` es el nombre del filtro para lectores («Filtrar por propiedad») |
| Ocupación | `Timeline days today resourceLabel label footer footerNote` + `TimelineRow title subtitle tracks` + `TimelineBar start end track href label checkin checkout tone status detailTitle details` + `TimelineLegend stay tones`: el tablero de una fila por recurso y una columna por día (Calendario de Operaciones). Encabezado de días en `table-head`, fin de semana `table-head-accent` + `primary-hover`, hoy `primary`; carriles con fin de semana `primary/5` y hoy `primary/10`; columna de recursos fija. La barra es un ENLACE real (lila `timeline-bar` con texto `ink`, hover `timeline-bar-strong`, foco `ring`), va del centro del día de check-in al centro del de checkout (posiciones en días: «termina en la fecha de checkout» y una salida y una entrada el mismo día no se pisan), con `MovementMark bordered` en el extremo que cae en la vista; una noche: solo las marcas, más chicas; medio día (solo se ve un extremo): una sola marca chica sin relleno; entra y sale el mismo día: ocupa ese día entero con las dos marcas. El modo táctil se consulta una vez por tablero (contexto de `Timeline`), no una por barra. Con mouse, la barra es un enlace y el detalle va en `Tooltip` al pasar o enfocar; en táctil (`(hover: none)`) la barra es un botón y el primer toque abre el detalle en un `Popover` con «Ver reserva», así una estadía corta (solo marcas) se puede leer antes de entrar. El nombre accesible dice quién, dónde y las dos fechas. Dos estadías que se cruzan van en carriles distintos (`tracks`). **Estado (`tone`, 2026-11-25; tonos 2026-11-26):** el lila dice «ocupado» y el estado cambia el TRAZO: `default` sólida (`timeline-bar`, borde `primary/30`, texto `ink`); `progress` rayada (`pattern-progress`: rayas `timeline-bar-strong` sobre `timeline-bar`) + reloj en `primary-hover`; `past` en verde muy suave («terminó bien»: `success-sunk`, borde `success/30`, texto `success`, hover borde `success`) + check: es el único trazo que cambia de tono, y no compite con la marca de check-in porque esa es sólida (y en una finalizada casi siempre queda fuera de la vista); la pastilla del detalle sigue siendo la de la Lista (Finalizada en gris, `idle`), a propósito; `attention` punteada (`card`, borde 2 px dashed `primary`, texto `ink`) + aviso en `warning`; `unknown` tramada (`pattern-unknown`: `rule` sobre `sunk`, texto `ink-2`) + «?». El ícono no va en la barra compacta. Cada trazo tiene su hover un paso más fuerte; los pares de texto están en `globals-contrast.test.ts`. `status {label, tone}` va como `StatusPill` en el detalle y al final del nombre accesible. `TimelineLegend tones` pinta una muestra por trazo con la misma clase de la barra. Qué estado lleva qué trazo lo decide la pantalla (`barTone` en `lib/occupancy.ts`), no la primitiva. Los patrones son utilidades de `globals.css` (solo `background-image`), no un `bg-gradient-*` en la pantalla |
| Ícono con fondo | `IconBadge icon tone size shape`: el círculo que encabeza una pantalla de resultado o el recuadro de una categoría. `size` sm 32 · md 44 · lg 64 · xl 96; `shape` `circle` (estado) o `square` (categoría); sin borde; `tone="strong"` (relleno `primary`, ícono blanco) sobre una superficie oscura (la barra navy del periodo); `interactive` dentro de un pulsable con `group` (zona de carga, opción): toma el tinte de selección al pasar |
| Persona o cuenta | `Avatar size tone` (`sm`, `default`, `lg`, `xl`; `neutral`, `primary`, `inverse` sobre la navegación) con `AvatarFallback` |
| Celdas de tabla | `components/shared/table-cells.tsx`, las mismas en todas las tablas: `IdentityCell` (primera columna: nombre en semibold como `TextLink` si la fila navega, o `onOpen` con el mismo aspecto si abre un diálogo, y una línea secundaria; recortadas al ancho; si navega o abre, el nombre se pone `primary-hover` al pasar por la fila), `ChannelCell` (logo + nombre; con `detail`, se pulsa y abre su `Toggletip`; `chip` lo pone dentro de un `Badge integration`: la conexión de un alojamiento; «Sin vincular» es `Badge neutral`), `DataTileCell` (`StatusTile data` + `Toggletip`; sin nada declarado, `none` deshabilitada «sin declarar»; con `declared` y sin cifra, solo el ícono y sigue abriendo su detalle). En Alojamientos la capacidad es UNA columna: la cifra de huéspedes en la celda y huéspedes, habitaciones y baños en el detalle, `ColumnHeader` (ícono sobre el nombre para columnas de íconos; `inline`, el ícono a la izquierda en una línea, en la tabla cómoda), el precio por noche en `Badge data size="md"`, la propiedad de un alojamiento como `TextLink` muted a su ficha con el edificio en `primary` (`ListingProperty`; sin enlace, el ícono en ink-3: morado = se pulsa), `AbsentValue` («—» ink-4), `ActionsHeader` + `RowActionsMenu` (el menú «⋮» de la fila, última columna, con nombre propio) y `MobileTileList` (las celdas de íconos con su nombre debajo en la fila apilada, porque ahí no hay encabezados). Los íconos de cada automatización salen de UN mapa, `shared/automation-icons.ts` (`AUTOMATION_ICONS`): Operaciones y las columnas de consumo del Tablero usan los mismos. El detalle de una celda va SIEMPRE en `Toggletip`, nunca en `title` |
| Marca | `Logo`, `ChannelLogo`, `DeliveryChannelIcon` (WhatsApp, correo u OTA, monocromo para tomar el color del estado) |

### Componentes de pantalla (armados con primitivas)

No son primitivas nuevas: componen las de arriba y viven en su feature. Tienen
maestro en el manual de Figma porque se repiten en varias vistas o fijan una
decisión visual que no se puede perder (2026-11-24).

| Componente (código) | Maestro en Figma | Qué fija |
|---|---|---|
| `BalanceWidget` (`features/billing`) | `Saldo · header`, variante Estado: Con saldo · Bajo · Agotado | `Button accent` con saldo; `outline-warning` bajo (≤ 5 USD); `outline-destructive` agotado. Cifra `Figure md` y «USD» una sola vez. Sin saldo conocido no se muestra |
| `AccountBalanceStrip` (`features/dashboard`) | `Saldo · Tablero`, variante Estado: Con saldo · Bajo · Agotado · Sin dato | `Surface accent` / `warning` / `danger`, `IconBadge` con la billetera, cifra `Figure xl`; sin dato «—» en ink-4, nunca 0. La tarjeta de Facturación no se tiñe |
| `ListingProperty` (`features/properties/listing-columns`) | `Celda · propiedad`, variante Estado: Enlace · Enlace hover · Sin enlace | `TextLink muted` a la ficha con el edificio en `primary`; sin enlace, ícono ink-3 |
| `CapacityCell` + `CapacityDetail` (ídem) | `Celda · capacidad` (Con huéspedes · Solo ícono · Sin declarar) y `Toggletip · capacidad` | UNA columna: `DataTileCell` con los huéspedes; habitaciones y baños en el detalle; lo no declarado se dice |

Si uno de estos cambia en el código, se actualiza su maestro en el plugin
(`build/figma-manual-de-marca/code.src.js`, sección 8f).

No se crean botones, inputs, selects, textareas, avisos, spinners o pastillas a
mano dentro de una feature. Una excepción técnica debe quedar documentada junto
al código y no puede convertirse en un patrón visual alternativo.

## 6. Iconografía

- `lucide-react` es la biblioteca funcional única, y un ícono se pinta siempre
  con la primitiva `Icon`: `<Icon icon={Mail} />`, nunca `<Mail />` ni
  `<item.icon />`. Los componentes de lucide se importan solo para pasarlos
  como valor (`icon={Mail}`).
- Escala única (prop `size`, nunca clases `h-*`/`w-*`/`size-*`):

  | Paso | px | Uso |
  |---|---|---|
  | `xs` | 12 | dentro de una pastilla o de texto `text-xs` |
  | `sm` | 14 | junto a un rótulo o dato pequeño |
  | `md` | 16 | predeterminado: texto, campos y todo ícono dentro de `Button`, menús, `Tabs` y `Select` |
  | `lg` | 20 | navegación y encabezados de tarjeta |
  | `xl` | 24 | mensajes destacados |
  | `2xl` | 32 | estado vacío (`EmptyState`), ilustración de una tarjeta |
  | `3xl` | 40 | resultado de un paso del portal (éxito, espera, error) |
  | `4xl` | 48 | pantalla final del portal |

- Trazo: `regular` (2) siempre; `bold` (3) solo para el check de un paso
  completado; `light` (1,5) para los pasos de ilustración.
- Decorativo por omisión (`aria-hidden`). Si el ícono es el único portador del
  significado, `label` lo convierte en imagen con nombre. El color va en
  `className` con tokens; la posición también (`absolute left-3`).
- Un botón que solo contiene un ícono necesita nombre accesible y usa el tamaño
  `icon`, `icon-sm` o `icon-lg` de `Button`.
- Logos de canales se resuelven mediante `ChannelLogo`, nunca mediante texto,
  emojis o dibujos aproximados.

## 7. Interacción y accesibilidad

- Todos los controles tienen hover, active, focus-visible y disabled.
- El foco lo pinta la primitiva con el contorno `ring`; ninguna pantalla lo
  elimina.
- Objetivo mínimo: 40 px por defecto y 32 px en densidad compacta.
- El estado no depende solo del color: se acompaña de palabra, icono o forma.
- Texto normal: contraste mínimo 4.5:1. Controles y foco: 3:1.
- Carga inicial, actualización, vacío, sin resultados, error, datos parciales y
  éxito siguen la escala documentada en `hitguest-standards`.

## 8. Aplicación y control

`npm run design:check` revisa el árbol y rechaza deuda visual nueva. La línea
base en `scripts/design-system-baseline.json` describe únicamente deuda
preexistente; no es una lista de estilos aprobados.

Qué rechaza (cada regla tiene su `id` en el reporte):

| Regla | Ejemplo prohibido | Qué usar |
|---|---|---|
| `tailwind-palette-color` | `text-slate-500`, `bg-amber-50` | `text-ink-3`, `bg-warning-sunk` |
| `arbitrary-color`, `raw-color-literal` | `bg-[#8b3ee0]`, `text-[var(--x)]` | la utilidad del token |
| `brand-color-interaction` | `bg-brand-purple`, `text-brand-blue` | `primary`, `secondary` (los de marca, solo logo e ilustración) |
| `arbitrary-type-size`, `arbitrary-font` | `text-[13px]` | la escala (`text-xs`, `text-sm`…) |
| `arbitrary-radius`, `arbitrary-shadow`, `gradient` | `rounded-[13px]`, `bg-gradient-to-r` | los radios y sombras del §4; sin degradados |
| `native-control`, `native-label` | `<button>`, `<label>` fuera de `components/ui` | `Button`, `Label` y demás primitivas |
| `color-function-literal` | `"rgb(0 0 0 / .1)"` en código | un token |
| `inline-visual-style` | `style={{ color: … }}`, `style={{ borderRadius: 8 }}` | clases con tokens (se permiten medidas dinámicas como `width`) |
| `radius-scale` | `rounded`, `rounded-2xl` | `rounded-xs`, `md`, `lg`, `xl`, `full` |
| `shadow-scale` | `shadow-lg` en una tarjeta | `shadow-sm` (`md` si flota) |
| `arbitrary-length` | `w-[180px]`, `h-[2.5rem]` | `w-45`, `h-10` |
| `font-weight-scale` | `font-black` | `font-bold` |
| `uppercase-text` | `uppercase`, `tracking-[0.2em]` | caso de oración; `Overline` para rótulos de grupo |
| `primitive-override` | `<Input className="rounded-xl bg-sunk">`, `<Switch className="data-[state=checked]:bg-primary">` | la primitiva tal cual; solo layout (ancho, relleno para un ícono) |
| `button-override` | `<Button className="bg-primary h-11 font-bold">` | `variant`/`size` (`lg`); solo layout en `className` |
| `pressable-fill` | `<UnstyledButton className="bg-primary">`, `<Link className="h-12 bg-primary">` | `Button`, `Button asChild` |
| `label-override` | `<Badge className="bg-success-sunk text-success">` | `tone="success"` |
| `tabs-override` | `<TabsTrigger className="data-[state=active]:bg-brand-navy font-bold">`, `<TabsList className="bg-sunk/50 h-12">` | la primitiva tal cual; `TabsList size="sm"` para densidad; solo `grid`, `grid-cols-*`, ancho y márgenes |
| `handmade-pill` | `<span className="rounded-full bg-success-sunk px-2 text-xs">` | `Badge` o `StatusPill` |
| `icon-direct` | `<Mail />`, `<item.icon />` | `<Icon icon={Mail} />` |
| `icon-size-override` | `<Icon className="h-5 w-5" />` | `<Icon size="lg" />` |
| `nonstandard-icon-library` | `react-icons` | `lucide-react` |
| `heading-direct` | `<h2 className="text-3xl font-bold">` | `Heading level={2}` o `PageHeader` |
| `heading-override` | `<Heading className="font-semibold text-primary">` | `size`/`tone` |
| `handmade-notice` | `<div className="rounded-xl border border-danger/30 bg-danger-sunk px-4">` | `FeedbackBanner tone="danger"` |
| `handmade-card` | `<div className="rounded-xl border border-rule bg-white p-5 shadow-sm">` | `Surface className="p-5"`, `Card`, `SectionCard` |
| `handmade-search` | `<div className="relative"><Icon icon={Search} className="absolute left-3 …" /><Input className="pl-9" /></div>` | `SearchField` |
| `handmade-spinner` | `<Icon icon={Loader2} className="animate-spin" />` | `Button loading`, `LoadingState`, `RefreshIndicator`, `Spinner` |
| `handmade-skeleton` | `<div className="h-4 animate-pulse bg-sunk" />` | `Skeleton` |
| `handmade-field-error` | `<p className="text-xs text-danger">` | `FieldError`, `FieldHint invalid`, `FormMessage` |
| `text-link` | `<Link className="text-primary underline">` | `Button variant="link" asChild`, `TextLink` |
| `text-action` | `<UnstyledButton className="text-danger">Eliminar` | `Button variant="ghost-destructive"` (el morado de selección sí se permite) |
| `opacity-scale` | `bg-sunk/60`, `opacity-40` | la escala del §4 |
| `type-scale-max` | `text-4xl` | `text-3xl` (el máximo) |
| `native-table` | `<table>`, `<td>` | `Table`, `DataTable` |
| `handmade-overlay` | `<div className="fixed inset-0 bg-black/70">` | `Dialog`, `AlertDialog`, `Sheet` |
| `handmade-icon-badge` | `<div className="flex size-16 items-center justify-center rounded-full bg-success-sunk"><Icon … /></div>`, `<div className="rounded-xl bg-primary/10 p-3"><Icon … /></div>` | `IconBadge` |
| `legacy-token` | `text-muted-foreground`, `text-destructive`, `bg-muted`, `border-border` | `text-ink-3`, `text-danger`, `bg-sunk`, `border-rule` |
| `unnamed-switch` | `<Switch checked={on} onCheckedChange={…} />` junto a un `span` o a un `Label` sin `htmlFor` | `SwitchField` (título, texto y error unidos al control) o `aria-label` |
| `surface-white` | `bg-white` como superficie | `bg-card` (`text-white` y `bg-white/80` sobre oscuro sí se permiten; un blanco pleno sobre navy, como el nodo de la línea de tiempo de la garantía, se exime por archivo en la regla con su motivo) |
| `handmade-bottom-bar` | `<div className="fixed bottom-0 left-0 right-0 p-4 bg-white/80 …">` | `BottomBar` |
| `link-icon-button` | `<Link className="p-2 rounded-full hover:bg-sunk"><Icon icon={ArrowLeft} /></Link>` | `Button variant="ghost" size="icon" asChild` con `aria-label` en el Link |
| `handmade-progress` | `<div className="h-2 w-full rounded-full bg-sunk"><div style={{ width }} /></div>` | `Progress value max label` |
| `native-disclosure` | `<details><summary>…</summary></details>` | `Disclosure` |
| `surface-override` | `<Card className="border-none bg-primary shadow-sm">`, `<Surface className="hover:border-primary/30">` | `tone="inverse"`, `interactive`, `dashed`, `flat`; solo layout en `className` |
| `title-override` | `<DialogTitle className="text-2xl font-bold">` | la primitiva tal cual; solo layout (`truncate`, `flex gap-2`) |
| `handmade-figure` | `<span className="text-3xl font-bold tabular-nums">` | `Figure size="xl"` |
| `native-definition` | `<dt>…</dt><dd>…</dd>` a mano | `DefinitionItem` dentro del `<dl>` |
| `handmade-note` | `<p className="rounded-lg bg-sunk/50 px-3 py-2 text-xs">`, `<div className="rounded-xl border border-primary/20 bg-primary/5 p-4">` | `Note`, `Note tone="accent"` |
| `handmade-sunk-surface` | `<div className="rounded-xl border border-rule bg-sunk/50 p-4">` | `Surface tone="sunk"` (o `dashed` para un hueco) |

Revisa los textos fijos y también los trozos fijos de los template literals
(`` `p-2 ${x}` ``). Las pruebas y las copias de Finder («Archivo 2.tsx») quedan
fuera.

**Estado (2026-11-11): la línea base está en cero y el gate es estricto.** Las
2511 desviaciones heredadas se migraron; `scripts/design-system-baseline.json`
es `{}`. Cualquier estilo fuera de este manual hace fallar `npm run verify`.
Nunca se vuelve a escribir la línea base para hacer pasar un cambio.

Excepciones legítimas, centralizadas y documentadas en el verificador
(`COLOR_EXCEPTIONS`):

- `src/components/brand/`: colores oficiales de marcas ajenas (OTAs, PMS) en
  `ChannelLogo` y `ProviderMarks`.
- `src/lib/design-tokens.ts`: espejo JS de los tokens para lo que no lee CSS
  (Stripe Elements, la firma); su prueba falla si se desalinea de globals.css.
