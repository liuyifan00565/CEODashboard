# UI Rules

Read when touching frontend visual styling — colors, cards, buttons, panels, tables, chart tooltips.

## Where colors live (sources of truth)

- Surface/theme tokens: CSS custom properties in `cockpit/src/index.css` (dark + midnight + light blocks; `midnight` is the deep-navy glass variant — soft background glows are intentional there so backdrop blur reads, components stay flat).
- Chart tokens: `cockpit/src/lib/theme.js` — `useThemeTokens()` reads the CSS vars at runtime; `FALLBACK_TOKENS` mirrors dark.
- Status semantics: `cockpit/src/lib/format.js` `COLOR` (good/warn/gold).
- Categorical series: the shared `CATEGORICAL` / `CATEGORICAL_LIGHT` palette in `lib/theme.js`; `CategoricalPalette.test.js` bans raw categorical hexes in chart components.
- Never hardcode a new hex in a component — reuse a token, or register a new one in the appropriate source above first.

## Color semantics (enforced by tests)

- Status colors are reserved (`cockpit/src/lib/format.js` `COLOR`): green `good`/`up` = healthy/rising only; rose `warn`/`down` = risk/falling only; champagne gold `gold` = goal reached. Never use green or the red family in categorical series — pick from the shared `CATEGORICAL` palette (violet/cyan/magenta/indigo/muted amber/blue/slate).
- Progress semantics: <80% risk rose, 80–99% flat brand violet fill, ≥100% champagne gold. No color-by-percentage schemes beyond these bands; changes here must keep `RiskColorSemantics` and `HighFruitPalette` tests passing.
- Accents are flat brand violet (`--brand-purple` family) — no gradient fills on components.
- **A channel keeps the same hue on every page**: `online` violet, `south` cyan, `east` magenta, `agent` amber, unresolved/`special` slate. `OperatingOverview` and `DeliveryPanel` both key colors off the channel, not the slice index; `CategoricalPalette.test.js` asserts the two agree. Index-based palettes are only for genuinely ordered series (e.g. product versions) and must be long enough that the last slice never wraps onto the first color — a 4-color list under 5 channels made 待归属 identical to 线上.
- Check both themes before picking a color: several `--accent-*` tokens collapse onto the same value in light mode (`--accent-start` and `--accent-mid` are the same violet there), so a ring that reads fine in dark can lose two slices in light. Same trap for near neighbours — `--semantic-capacity` and `--chart-cyan` are two blues most people cannot tell apart.

## Glass system

- Cards/buttons reuse the existing glass system (`GlassSurface`, `var(--line-2)`, `var(--glass-blur)`, `var(--glass-shadow)`, transparent panels) — no one-off solid backgrounds/borders/shadows. New variants become a shared style/theme variable.
- Maintenance pages (toolbar, cards, tables) reuse the compute-usage-page glass CSS: `background: transparent`, `border: 1px solid var(--line-2)`, `backdrop-filter: var(--glass-blur)`, `box-shadow: var(--glass-shadow)`, consistent radius — no solid dark backgrounds, purple gradients, glow spots, or a separate `--glass-panel-bg`.
- Maintenance toolbars keep their original compact height.
- Maintenance tables: transparent scroll shell; header/sticky-column surfaces use the theme-level `--table-header-overlay` and `--table-sticky-overlay` tokens with `blur(14px)`, no solid/high-saturation summary rows, and hover uses `var(--glass-cell-hover)`. Sticky cells must stay opaque: `<th>`/`<td>` ignore `backdrop-filter`, so sticky headers layer the theme overlay over `var(--bg)` and sticky name columns use `--mnt-cost-sticky-bg`; otherwise scrolled rows bleed through.
- Half-ring chart hover tooltips reuse the KPI modal's glass border/blur/shadow, dark enough to read — no color-by-percentage switching.
