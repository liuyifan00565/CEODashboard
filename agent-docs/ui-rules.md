# UI Rules

Read when touching frontend visual styling — cards, buttons, panels, tables, chart tooltips.

- Cards/buttons reuse the existing glass system (`GlassSurface`, `var(--line-2)`, `var(--glass-blur)`, `var(--glass-shadow)`, transparent panels) — no one-off solid backgrounds/borders/shadows. New variants become a shared style/theme variable.
- Maintenance pages (toolbar, cards, tables) reuse the compute-usage-page glass CSS: `background: transparent`, `border: 1px solid var(--line-2)`, `backdrop-filter: var(--glass-blur)`, `box-shadow: var(--glass-shadow)`, consistent radius — no solid dark backgrounds, purple gradients, glow spots, or a separate `--glass-panel-bg`.
- Maintenance toolbars keep their original compact height.
- Maintenance tables: transparent scroll shell, header/sticky-column low-opacity black glass (`rgba(0,0,0,.16)`/`.14` + `blur(14px)`), no solid/high-saturation summary rows, hover uses `var(--glass-cell-hover)`.
- Half-ring chart hover tooltips reuse the KPI modal's glass border/blur/shadow, dark enough to read — no color-by-percentage switching.
