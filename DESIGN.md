# Design

The desktop app's identity, carried to the web: the proforma letterhead on a calm, light office tool.

## World

- **Mode:** Operate. A working back-office tool; familiarity beats expression.
- **Light theme:** used in a daytime office and on a phone at the warehouse.
- **Signature move:** the proforma letterhead rule, a blue band over a thin red band (`.brand-rule`, 8px), across the top of every screen.
- **Shell:** white sidebar holding the logo (it has a white background, so it always sits on white), canvas-grey work area. Active section is a solid brand-blue pill with white text.
- **Sign-in:** split screen. Left (desktop only): white plate with logo, one plain statement, address and the fruit mascots. Right: brand-blue field (`brand-700`) with a white card holding the form. On phones only the blue field and the card remain, with the logo inside the card.

## Tokens (`src/styles.css`, Tailwind v4 `@theme`)

| Token                    | Value                 | Use                                        |
| ------------------------ | --------------------- | ------------------------------------------ |
| `brand-600`              | `#1e3f9e`             | Primary actions, active nav, focus, links  |
| `brand-700`              | `#183384`             | Hover, sign-in field                       |
| `brand-50/100/200`       | `#eef2fb` …           | Tints, selection, link underline           |
| `accent-600`             | `#d7191f`             | Letterhead rule only (red is not a button) |
| `ink` / `ink-muted`      | `#1b2133` / `#545c73` | Text (muted passes 4.5:1 on white/canvas)  |
| `line` / `line-strong`   | `#e2e6ee` / `#c9cfdb` | Dividers / input borders                   |
| `canvas`                 | `#f3f5f9`             | App background                             |
| `danger-*` / `success-*` |                       | Form errors and confirmations              |
| `shadow-panel`           |                       | The sign-in card only                      |

## Type

Figtree Variable, self-hosted via `@fontsource-variable/figtree`, one family for everything. Fixed rem scale: page title 1.75rem bold, card title 1.5rem bold, body 0.9375rem, labels 0.875rem semibold. Tight tracking only on headings.

## Components (shared classes in `styles.css`)

- `.btn-primary`: 44px tall, brand-600, 8px radius; disabled shows progress cursor with spinner and verb ("Entrando…").
- `.btn-icon`: 40px square ghost button for icon actions; always has `aria-label`.
- `.link`: brand-blue with a soft underline that darkens on hover.
- `.nav-link`: 44px rows with an 18px Lucide icon.
- `app-text-field`: label above, 44px input, error replaces hint below, password fields get a show/hide toggle.
- `.btn-secondary` / `.btn-ghost`: outlined and text buttons. `.btn-danger` (solid red) only inside a delete confirmation; `.btn-danger-ghost` opens it.
- `app-status-badge`: green Active / grey Inactive pill in lists.
- Lists: white panel, toolbar with search and a segmented filter that shows counts, blue table header (from the proforma), rows turn into stacked cards below `lg` (the header row is hidden there, and each figure gets a screen-reader-only label such as "Teléfono:"). While loading, `app-list-skeleton` draws grey rows shaped like the list (they appear after 0.3 s, pulse unless reduced motion is asked for, and say "Loading invoices…" where the paginator goes). When there is nothing to show, `app-empty-state`: `empty` (nothing exists yet: blue icon, heading, one line, the action that fixes it) or `no-match` (the search or filters found nothing: grey search icon, what was searched, a button to clear it). Load errors stay in `app-form-alert`. No stat cards.
- Forms (one look everywhere, Dec 2026): a white `.form-card` of 1024px at most (estimates and invoices, which carry a lines table, use the full width with the same pieces); sections in `.form-block`, divided by lines, each titled with `.form-heading` (Lucide icon + small upper-case brand-blue text); fields as wide as what is typed (36px tall, 44px on touch); required fields marked with `*` (`.marked`), never "(optional)"; placeholders start with "Ej." / "e.g."; hints fit on one line. The `.save-bar` sticks to the bottom: primary Save + Cancel on the left, "Unsaved · Ctrl + S" (`app-save-shortcut`, with `form[appSaveShortcut]`) on the right, delete at the far right; form-level messages sit above the buttons.
- Home (`/`, after sign-in): greeting with the date, then arranged by each person's use (counted in the browser, no Firebase cost): "What you use most" as 8 shortcut cards (6 on phones; the first filled in brand blue), each with a live line when there is one (to order, missing data); "Pick up where you left off" (last screens and records by name); "Needs attention" (Produce to order, missing data, website changes; first on phones); the rest as small chip links. No money figures: invoices are made in QuickBooks.
- Confirmations use a native `<dialog>` (focus trapped, Escape closes), only for destructive actions. The one other dialog is the inactivity warning (`app-idle-logout`): one minute before the 15-minute sign-out, a countdown with "Stay signed in" (primary, focused) and "Sign out"; Escape counts as staying.
- `app-form-alert`: tinted block with icon for form-level errors (`role=alert`) and confirmations (`role=status`).

## Two businesses: Nezka and Produce

- The sidebar has one shared group (Inicio, Clientes, Estimados) and then a labelled group per business: **Nezka** (branded products with photo and UPC: Productos, Catálogo) and **Produce** (fresh fruits and vegetables: Precios, Lista de precios). No mode switch: everything is one tap away.
- Produce pages carry a small green eyebrow ("Produce · frescos", `success-700`) over the title, so it is clear which business a page belongs to.
- Produce has no photos: stock rotates daily. The Prices page edits prices in place in the table, rows grouped by kind with a `brand-50` group band; changes collect in a sticky bar and are saved together.
- The price list PDF reuses the catalog letterhead (logo, address, mascots, title band) and prints two columns grouped by kind, each group under a blue band. Items without a price are left out unless asked, then printed as "Call".
- The inventory PDF ("Stock on Hand") saves ink: black and white with the grey logo, no filled bands, only thin lines, two columns grouped by kind (Item, Pack, Cases, Status) at about a hundred items a page, with the date and time and what the screen was filtered to. OUT and Low are bold so they read without colour. It prints every row that matches, not only the page shown.

## Icons

Lucide (`@lucide/angular`), stroke 2, 16–20px, decorative icons `aria-hidden`.

## Motion

Short colour transitions (150ms), drawer slide (200ms ease-out), router view transitions. All reduced under `prefers-reduced-motion`.

## Browser surfaces

Selection in brand tint, brand caret, 2px brand focus ring with offset, thin neutral scrollbars.

## Accessibility checks

`src/app/accessibility.spec.ts` runs axe on every list in each state (loading, with data, no matches, empty) as part of `npm test`; `src/testing/axe.ts` is the helper. Colour contrast cannot be measured in jsdom, so it rests on the tokens above.

## Touch

On touch screens (`pointer-coarse:`) every control is at least 44px tall, row checkboxes are 24px inside a 44px label, and text fields use 16px type so iOS Safari does not zoom on focus.

## Installed app (PWA)

`public/manifest.webmanifest` and the Angular service worker (`ngsw-config.json`) make the site installable. The icon is the blue "E" tile with the red band (`public/brand/icon-*.png`; the maskable ones keep the mark inside the safe zone). Two floating notices sit outside the shell, in `App`: a dark pill at the top while offline (`OfflineBanner`) and a white card at the bottom when a new version is ready (`UpdateBanner`), which never reloads by itself so no form is lost.
