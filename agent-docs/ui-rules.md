# UI Rules

Read when touching frontend visual styling — colors, cards, buttons, panels, tables, chart tooltips.

## Color semantics (enforced by tests)

- Status colors are reserved (`cockpit/src/lib/format.js` `COLOR`): green `good`/`up` = healthy/rising only; rose `warn`/`down` = risk/falling only; champagne gold `gold` = goal reached. Never use green or the red family in categorical series — the existing ring palettes (violet/blue/magenta/indigo/muted amber/slate, e.g. `VERSION_RING_COLORS`, `SOURCE_RING_COLORS`) are the reference.
- Progress semantics: <80% risk rose, 80–99% flat brand violet fill, ≥100% champagne gold. No color-by-percentage schemes beyond these bands; changes here must keep `RiskColorSemantics` and `HighFruitPalette` tests passing.
- Accents are flat brand violet (`--brand-purple` family) — no gradient fills on components.

## Glass system

- Cards/buttons reuse the existing glass system (`GlassSurface`, `var(--line-2)`, `var(--glass-blur)`, `var(--glass-shadow)`, transparent panels) — no one-off solid backgrounds/borders/shadows. New variants become a shared style/theme variable.
- Maintenance pages (toolbar, cards, tables) reuse the compute-usage-page glass CSS: `background: transparent`, `border: 1px solid var(--line-2)`, `backdrop-filter: var(--glass-blur)`, `box-shadow: var(--glass-shadow)`, consistent radius — no solid dark backgrounds, purple gradients, glow spots, or a separate `--glass-panel-bg`.
- Maintenance toolbars keep their original compact height.
- Maintenance tables: transparent scroll shell, header/sticky-column low-opacity black glass (`rgba(0,0,0,.16)`/`.14` + `blur(14px)`), no solid/high-saturation summary rows, hover uses `var(--glass-cell-hover)`.
- Half-ring chart hover tooltips reuse the KPI modal's glass border/blur/shadow, dark enough to read — no color-by-percentage switching.
