# Chronosphere — Self-Contained 3D Historical Globe

Interactive single-file 3D Earth globe (`globe.html`, ~3.1 MB raw / ~2.0 MB gzipped) built for iPhone Safari and desktop browsers.

## Features
- **3D Displaced Relief:** Blue bathymetric ocean (`< 0 m`) and grayscale land elevation (`>= 0 m`) from the PALEOMAP 0 Ma PaleoDEM, with adjustable 3D mountain displacement.
- **Historical Political Borders (3400 BCE – 2024 CE):** 1,594 unique polities (`10,952` merged polygon records) from Cliopatria, decompressed in-browser via native `DecompressionStream('gzip')`.
- **Real J2000 Starfield & Constellations:** 5,044 naked-eye stars with B-V spectral colors and apparent magnitude sizing, plus 89 toggleable IAU constellation stick figures.
- **Fuzzy Search + Time-Travel:** Powered by **Fuse.js**. Selecting a polity active in the current year highlights it and flies the camera to it; selecting one from another era shows a one-click **Time-travel** button.
- **Touch & Desktop Controls:** Pinch-to-zoom, drag-to-orbit, tap-to-inspect polities, iOS safe-area insets, and `shadcn/ui` floating controls.

## Hosting on GitHub Pages
1. Push this repo to GitHub.
2. Open `https://<your-username>.github.io/<repo>/globe.html` on your iPhone or desktop browser.

## Project Structure
- `globe.html` — Ready-to-host, self-contained single-file build.
- `pipeline/build_assets.py` — Offline Python pipeline generating compressed textures, Cliopatria JSON, and celestial JSON.
- `web/` — Vite + React + TypeScript + Tailwind CSS + shadcn/ui + Three.js + Fuse.js frontend bundled via `vite-plugin-singlefile`.
- `CLEANUP_NOTES.md` — List of large raw/intermediate files to remove once you approve cleanup.
- `handoff_doc.md` — Original project handoff specification.

## Rebuilding
```bash
# 1. Regenerate embedded assets (requires data/raw/ datasets)
.venv/bin/python3.11 pipeline/build_assets.py

# 2. Rebuild self-contained globe.html
cd web && npm run build && cp dist/index.html ../globe.html
```

## Data Sources & Licenses
- **Cliopatria:** Seshat Global History Databank (CC-BY 4.0)
- **PALEOMAP PaleoDEM:** Scotese & Wright (2018) (CC-BY 4.0)
- **Celestial Data:** `dieghernan/celestial_data` / `d3-celestial` (BSD 3-Clause)
