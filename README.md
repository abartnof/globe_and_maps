# Chronosphere

Self-contained 3D historical globe (`globe.html`, ~3.1 MB raw / ~2.0 MB gzipped) built for iPhone Safari and desktop browsers.

- **3D terrain & ocean:** Blue bathymetry + grayscale land elevation with adjustable mountain relief.
- **Historical borders (3400 BCE – 2024 CE):** 1,594 polities with time slider, playback, tap-to-inspect, and crisp floating labels.
- **Search & time-travel:** Fuzzy search with one-click jump to any polity's active era.
- **Starfield & overlays:** 5,044 J2000 stars plus toggleable IAU constellations, equator line, and lat/lon grid.

Open **[globe.html](./globe.html)** directly (or visit the GitHub Pages URL).

## Data & Credits
- **Historical Borders:** [Cliopatria](https://github.com/Seshat-Global-History-Databank/cliopatria) — Seshat Global History Databank (CC-BY 4.0; geometry simplified, merged, and gzip-compressed).
- **Elevation & Bathymetry:** [PALEOMAP PaleoDEM](https://doi.org/10.5281/zenodo.5348492) — Christopher R. Scotese & Nicky M. Wright, 2018 (CC-BY 4.0; 0 Ma slice shaded, resampled, and WebP-encoded).
- **Stars & Constellations:** [celestial_data](https://github.com/dieghernan/celestial_data) / [d3-celestial](https://github.com/ofrohn/d3-celestial) — Diego Hernangómez & Olaf Frohn (BSD 3-Clause).
- **Libraries:** [Three.js](https://threejs.org/), [Fuse.js](https://www.fusejs.io/), [React](https://react.dev/), [shadcn/ui](https://ui.shadcn.com/) / [Radix UI](https://www.radix-ui.com/), [Tailwind CSS](https://tailwindcss.com/), [Lucide](https://lucide.dev/), [Vite](https://vite.dev/).

## License
Code in this repository is licensed under the [MIT License](./LICENSE). Embedded datasets remain under their respective upstream licenses listed above.
