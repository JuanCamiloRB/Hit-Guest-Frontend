---
name: hitguest-component-standard
description: Estándar de calidad de las primitivas de HitGuest (`src/components/ui/`): el contrato que cumple toda pieza (variantes por intención, API del elemento nativo, ref y props reenviados, nada del dominio, accesibilidad, todos los estados, pruebas por rol), cómo se crea, se cambia y se retira una primitiva, la definición de hecho, la lista de revisión y la deuda conocida. Activar al crear, cambiar, extender o borrar cualquier archivo de `src/components/ui/`; al agregar una variante, un tamaño o una prop a un componente; al revisar un componente o un diff que toca uno; y cuando el usuario pida «estandarizar componentes», «crear un componente», «una primitiva nueva» o «revisar la accesibilidad de un componente». Qué pieza usar y de qué color lo decide `hitguest-design-system`.
---

# HitGuest — Estándar de primitivas

`hitguest-design-system` dice **qué pieza usar y cómo se ve** (su Regla 1 trae
el catálogo verificado: necesidad → primitiva → archivo). Este skill dice **cómo
tiene que estar hecha una primitiva** para entrar en `src/components/ui/`, y
qué hacer para crearla, cambiarla o retirarla. Las reglas generales
(verificación real, no sobreingeniería, mantener los skills al día) están en
`hitguest-standards`.

Verificado contra el código el 2026-12-21 (commit `11db21c`).

## El contrato de una primitiva

1. **Un concepto, una pieza.** Antes de crear, buscar (Regla 1 del manual). Si
   el concepto ya existe, se extiende la pieza; no se crea una segunda.
   Contraejemplo vivo: `SearchableSelect` del check-in duplica `Combobox`.
2. **Se usa tal cual** (Regla 2 del manual). `className` desde fuera solo
   coloca (margen, ancho, grilla). Si hace falta otra apariencia, se agrega una
   variante a la primitiva, con su prueba.
3. **Variantes en un solo lugar y por intención.** `cva` exportado junto a la
   pieza (`buttonVariants`, `statusPillVariants`, `noteVariants`). Nombres por
   lo que hacen: `default`, `secondary`, `destructive`, `ghost`, `inverse`;
   tonos `info`, `success`, `warning`, `danger`, `idle`, `accent`. Nunca por
   color o tamaño inventado.
4. **Solo tokens.** Nada de hex, paleta cruda ni tamaños arbitrarios (Regla 3 del
   manual y el doc §4). Deshabilitado = `sunk` + `ink-3`, sin `opacity-50`.
5. **API del elemento nativo.**
   - `React.ComponentProps<"elemento">` + `VariantProps`, y `...props` al
     elemento. En React 19.2 `ref` es una prop: llega sola con `...props`, sin
     `forwardRef`.
   - `data-slot="nombre-de-la-pieza"` en el elemento raíz, como el resto de
     `ui/`.
   - Nombres del DOM (`disabled`, `value`, `onValueChange`, `open`,
     `onOpenChange`); controlado y no controlado si el nativo lo es.
   - Composición antes que configuración: partes con nombre (`DialogHeader`,
     `DialogFooter`) en vez de muchas props booleanas. Con más de unas ocho
     props de comportamiento, probablemente son dos piezas.
6. **Nada del dominio.** Una primitiva no importa de `@/features/**` ni de un
   servicio, y no conoce estados de negocio ni códigos del backend. La
   traducción estado → tono vive en la feature (`getReservationStatusMeta`,
   `getStatusMeta`), y `code` → mensaje en la capa de errores
   (`extractFieldErrors`, `notifyError`). Contraejemplo vivo:
   `ui/phone-input-field.tsx:13` importa `catalogService` de
   `@/features/auth`.
7. **Accesible por construcción.**
   - El elemento correcto: `<button>` hace, `Link` va, `<label htmlFor>` nombra,
     Radix superpone. Para un clic sin forma de botón está `UnstyledButton`;
     nunca un `div` con `onClick`.
   - Nombre accesible siempre (`aria-label` si es solo ícono). Foco visible con
     el anillo del sistema.
   - Teclado según el patrón WAI-ARIA del concepto. Un panel que se superpone
     devuelve el foco a quien lo abrió (`useRestoreFocusToOpener`, en
     `ui/dialog.tsx`).
   - Un error se anuncia: `role="alert"` si bloquea, `role="status"` si no.
     `FeedbackBanner` ya decide el rol por el tono.
   - El color nunca es la única señal: va con un ícono, un punto o una palabra.
     Objetivo táctil de 44 px en lo que se toca en el teléfono.
8. **Todos los estados.** Reposo, `focus-visible`, deshabilitado, ocupado
   (`aria-busy` / `data-loading`, sin cambiar de ancho), error (`aria-invalid`
   + mensaje por `aria-describedby`) y solo lectura. Una vista de datos resuelve
   además cargando, vacío y error de carga, y un error nunca se ve como «vacío».
9. **Probada por lo que hace.** Testing Library por rol y nombre: cada variante
   con efecto real, teclado y foco, los `aria-*` de cada estado, y que las props
   llegan al elemento. La prueba va en `xxx.test.tsx` al lado, o en la prueba de
   grupo que ya la cubre (`fields.test.tsx`, `states.test.tsx`,
   `selection-controls.test.tsx`, `portal-pieces.test.tsx`…).
10. **Documentada en el mismo commit:** el catálogo de la Regla 1 del manual y
    el §5 de `docs/hitguest-design-system.md`.

## Crear una primitiva

1. Buscar (Regla 1 del manual). Si hay tres o más copias a mano del mismo
   patrón en `src/features`, es momento de crearla.
2. Escribir primero el contrato: qué es, cuándo usarla y cuándo no, sus
   variantes, sus props, sus estados y su teclado. Si la decisión es visual,
   validarla con el manual.
3. Escribir la prueba primero (`hitguest-add-feature-tdd`).
4. Implementarla según el contrato de arriba, en `src/components/ui/<kebab-case>.tsx`.
5. Usarla en la pantalla que la pidió, y solo ahí. Migrar las copias a mano es
   otro trabajo, por flujo, mirando cada pantalla.
6. Documentarla en el mismo commit: catálogo de la Regla 1 del manual y §5 del doc.

## Cambiar una primitiva que ya se usa

- Contar los usos antes de tocarla: `git grep -l 'components/ui/<archivo>' -- src | wc -l`.
- Una prop que cambia de significado es un cambio incompatible: se agrega la
  nueva, se marca la vieja `/** @deprecated usar X */` y se migra por flujo.
- Mirar en el navegador cada uso distinto (sobre `Surface tone="inverse"`,
  dentro de un diálogo, en una tabla). Nunca un buscar-y-reemplazar de clases
  por todo el repo.

## Retirar una primitiva

`/** @deprecated usar X — motivo */` en el export, migrar por flujo, y borrarla
en el commit que deja cero usos. Las copias de Finder (`button 2.tsx`) no son
una versión: no se importan ni se editan.

## Definición de hecho

- [ ] No existía una pieza para el concepto, o se extendió la que existía.
- [ ] Variantes con nombre de intención, en un solo `cva`.
- [ ] Solo tokens; sin `opacity-50` para deshabilitado.
- [ ] `...props` y `ref` llegan al elemento; `data-slot` puesto.
- [ ] No importa nada de `@/features/**`.
- [ ] Elemento correcto, nombre accesible, foco visible, teclado y anuncios.
- [ ] Todos los estados del punto 8.
- [ ] Prueba por rol y nombre, en verde.
- [ ] `npm run verify` en verde y vista en el navegador a 1280 y 390 px.
- [ ] Catálogo del manual y §5 del doc actualizados en el mismo commit.

## Lista de revisión (para un diff que toca `ui/` o una pantalla)

1. ¿Se creó una pieza para un concepto que ya existía? → extender la existente.
2. ¿Un `className` externo cambia color, tamaño o tipografía? → variante.
3. ¿Hex, paleta cruda, tamaños arbitrarios, `opacity-50`? → token.
4. ¿Control sin nombre accesible, `div` clicable, foco invisible, error mudo? → defecto.
5. ¿El color es la única señal? → ícono, punto o palabra.
6. ¿La primitiva importa de `@/features` o conoce un estado de negocio? → sacarlo.
7. ¿La prueba busca por rol o por clase? → por rol.
8. ¿El catálogo del manual cambió en el mismo commit?

`design:check` **no alcanza** para revisar una primitiva: la mayoría de sus
reglas eximen `src/components/ui/` (`UI_ONLY` y los `ignore` de
`scripts/check-design-system.mjs`), porque `ui/` es donde se permite lo que en
las pantallas está prohibido. Dentro de `ui/` la revisión es esta lista, a ojo.

## Deuda conocida (verificada el 2026-12-21)

Si se arregla uno de estos puntos, se borra de aquí en el mismo commit
(Regla 7 de `hitguest-standards`).

- **`ui/sheet.tsx` no devuelve el foco** al disparador; `dialog.tsx` y
  `alert-dialog.tsx` sí (`useRestoreFocusToOpener`).
- **`FormMessage` (`ui/form.tsx`) no anuncia el error:** es un `<p>` sin
  `role` ni `aria-live`.
- **Deshabilitado con `opacity-50`** en `calendar`, `checkbox`,
  `dropdown-menu`, `label`, `radio`, `select`, `switch` y `tabs`.
- **`ui/phone-input-field.tsx:13` importa de una feature**
  (`@/features/auth/services/catalog-service`).
- **La acción destructiva del diálogo de alerta va por `className`:** 5 archivos
  de `src/features` pasan `buttonVariants({ variant: "destructive" })` a
  `AlertDialogAction`. Falta una `variant` en la acción, o un `ConfirmDialog`.
- **`SearchableSelect`** (`features/checkin/components/SearchableSelect.tsx`)
  duplica `Combobox`. Lo importan 7 archivos.
- **`toast` de `sonner` se importa directo** en 50 archivos fuera de `ui/`: no
  hay un envoltorio propio para éxito y advertencia (`notifyError` cubre solo
  los errores).
- **Piezas que faltan:**
  - `DatePicker` y `TimeField`: hay `<Input type="time">` y `Popover` +
    `Calendar` armados a mano.
  - Un aviso de «actualización fallida» con «Reintentar»: copiado en 5
    pantallas.
  - `StepLabel` del check-in («Paso N de M»).
- **Copias de Finder** (`badge 2.tsx`, `button 2.tsx`, `table 2.tsx` y sus
  pruebas) en `ui/`. Están ignoradas por git (`.gitignore`, `* [0-9]*.tsx`), así
  que no se importan ni se editan.

## Skills relacionados

- `hitguest-design-system`: qué primitiva usar, tokens, color y marca.
- `hitguest-standards`: reglas transversales; su Regla 7 obliga a mantener este
  skill al día.
- `hitguest-add-feature-tdd`: la prueba primero, también para una primitiva.
