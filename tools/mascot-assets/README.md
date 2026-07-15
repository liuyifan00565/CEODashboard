<!-- Updated: 2026-07-15 15:25 CST | Documented retained mascot authoring assets that are intentionally excluded from the web deployment. -->

# Mascot Authoring Assets

This directory stores source, preview, and historical mascot files that are useful for regeneration but are not loaded by the dashboard.

- `sources/`: reference images used by `cockpit/scripts/build_mascot_actions.py`.
- `3d/`: retired GLB models, previews, and the logo input used by the optional generation scripts.
- `legacy-2d/`: superseded sprite and scenario images retained as design source material.

Only browser-requested assets belong in `cockpit/public`. Running the sprite generator writes the active action sheets and audit manifest there; the retired 3D scripts write back into this authoring directory.
