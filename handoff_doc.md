# Project Handoff: Self-Contained 3D Historical Globe (Cliopatria + PaleoDEM)

## Goal
Build a **single, self-contained HTML file** (`globe.html`) featuring an interactive 3D Earth globe with:
- **Grayscale land elevation + 3D displacement** (`>= 0 m` shaded dark grey at sea level → light grey/white at high peaks, plus real 3D mesh displacement so mountains physically protrude).
- **Blue oceans** (`< 0 m` shaded in bathymetric blue, shallow coastal shelf → dark abyssal trenches).
- **Historical political borders & fills** from **Cliopatria** (3400 BCE – 2024 CE).
- **A time slider** to scrub backward and forward in time across historical snapshots (and optionally deep geological time).
- **Touch / mobile gestures** (pinch-to-zoom, drag-to-orbit) working smoothly alongside mouse/trackpad controls.
- **Fuse.js fuzzy search box** to find any polity or region:
  - If it **exists** at the current year on the slider → smoothly animate the camera to zoom onto its centroid/bounds.
  - If it does **not** exist at the current year → display a prompt with a **one-click "Time-travel" button** that jumps the slider to its active era (e.g., `fromYear` or midpoint) and flies the camera straight to it.

## Tech Stack
- **Offline Build Pipeline:** **Python** (`duckdb`, `xarray`/`netCDF4`, `numpy`, `Pillow`, `shapely`) **OR** **Rust** (`geo`, `geojson`, `ndarray`, `image`, `flate2`). *Python is recommended for fastest DuckDB spatial + NetCDF handling.*
- **Frontend (inside `globe.html`):** Vanilla JS + **Three.js** (`OrbitControls` for mouse + pinch/touch) + **Fuse.js** (via CDN or inlined), with base64-encoded WebP/PNG textures and gzipped border data.

## Data Sources
1. **Cliopatria (Historical Political Borders, 3400 BCE – 2024 CE)**
   - **Repo:** https://github.com/Seshat-Global-History-Databank/cliopatria
   - **Contents:** Single `cliopatria.geojson` with `Name`, `FromYear`, `ToYear`, `Area`, and `MemberOf`.
   - **Snapshot Query:** For any year `Y` (negative = BCE), filter `FromYear <= Y AND ToYear >= Y`.
   - **License Check:** Confirm `LICENSE.md` in the repo before any commercial distribution.

2. **PALEOMAP PaleoDEMs (Elevation & Bathymetry, 540 Ma – Present)**
   - **Download:** https://zenodo.org/records/5348492 (`Scotese_Wright_2018_Maps_1-88_1degX1deg_PaleoDEMS_nc.zip`, ~9.3 MB)
   - **Format:** `1° × 1°` NetCDF (`.nc`) grids at 5 Myr intervals (`lat`, `lon`, `elevation_meters`).

## Space Optimization Strategy (Target: ~1–3 MB `globe.html`)
1. **Textures & Heightmaps:**
   - Save the equirectangular albedo (`2048×1024`) as **WebP (quality ~75–80)** (~150–300 KB).
   - Downscale the grayscale displacement map to **`1024×512`** (or `512×256`) PNG/WebP (~40–100 KB).
   - Reuse the single `0 Ma` slice for all of human history (`-3400` to `2024`).
2. **Vector Borders (Cliopatria):**
   - Simplify aggressively (`ST_SimplifyPreserveTopology` or Mapshaper ~5%) and drop micro-polities below a minimum area threshold unless desired.
   - Deduplicate unchanged polygon shapes: store each unique polity shape **once** with its `[fromYear, toYear]` interval, and pre-compute its **centroid `[lat, lon]`** for instant camera zooming.
   - Round coordinates to `1–2` decimal places (or convert to **TopoJSON** shared arcs with quantized integers).
   - **Gzip** the final JSON in Python/Rust, base64-encode it into a `<script>` tag, and decompress it client-side on load using the browser's native **`DecompressionStream('gzip')`** API (zero extra libraries).

## Architecture & Build Steps

### Step 1: Offline Generator Script (`build_globe.py` or `src/main.rs`)
1. **Generate Blue-Ocean + Grayscale-Land Albedo Texture & Heightmap:**
   - Read the `0 Ma` `.nc` grid (`lat`, `lon`, `z` elevation in meters).
   - **Albedo PNG/WebP (RGB):**
     - **Ocean (`z < 0`):** Blue gradient from shallow shelf (e.g., `#4a90d9`) down to deep abyssal trench (`#0a1f3d`).
     - **Land (`z >= 0`):** Grayscale gradient from **dark grey** at low elevation (e.g., `#2b2b2b`–`#404040`) up to **bright white** (`#f5f5f5`) at the highest mountain peaks (Himalayas, Andes, Rockies).
   - **Displacement Map (Grayscale):**
     - Normalize `z` (e.g., `[-11000, +9000]` → `[0, 255]`) so mountains rise physically off the sphere while oceans remain recessed.
2. **Pre-process & Compress Cliopatria Borders:**
   - Load `cliopatria.geojson` via DuckDB `spatial` (`ST_Read`).
   - Build a compact search index array: `[{ name, fromYear, toYear, memberOf, centroid: [lat, lon], rings }]`.
   - Gzip + base64-encode the JSON payload and embed it inside `globe.html`.
3. **Emit `globe.html`:**
   - Inject base64 textures + gzipped Cliopatria payload into the HTML template and write `globe.html`.

### Step 2: Inside `globe.html` (Three.js + Fuse.js)
1. **Decompress Data on Load:**
   - Decode the base64 border string into a `Uint8Array`, pipe through `new DecompressionStream('gzip')`, and parse JSON.
2. **3D Spheroid & Touch Controls:**
   - `THREE.SphereGeometry(R, 192, 96)` with `displacementMap` (`displacementScale` ~`0.03 * R` to `0.06 * R`) and the blue-ocean / grayscale-land albedo `map`.
   - Configure `OrbitControls` with `enableDamping = true`, `enablePan = false`, and explicit touch support (`touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }`), plus `touch-action: none` in CSS on the `<canvas>` so pinch-to-zoom never accidentally zooms the browser page.
3. **Border & Fill Overlay:**
   - Draw active polygons (`fromYear <= currentYear && toYear >= currentYear`) onto an offscreen equirectangular `<canvas>` bound to a `THREE.CanvasTexture` layered at `R + epsilon` above the displaced surface (or use `THREE.LineSegments` offset slightly above terrain height).
   - Helper for camera targeting and line projection:
     ```js
     function latLonToVec3(latDeg, lonDeg, radius) {
       const phi = THREE.MathUtils.degToRad(90 - latDeg);
       const theta = THREE.MathUtils.degToRad(lonDeg + 180);
       return new THREE.Vector3(
         -radius * Math.sin(phi) * Math.cos(theta),
          radius * Math.cos(phi),
          radius * Math.sin(phi) * Math.sin(theta)
       );
     }
     ```
4. **Fuse.js Search & Time-Travel Logic:**
   - Index all unique polity names with **Fuse.js** (`keys: ['name']`, `threshold: 0.35`).
   - When the user selects a search result `P`:
     - **If `P.fromYear <= currentYear && P.toYear >= currentYear`:** Smoothly tween/slerp the camera toward `latLonToVec3(P.centroid[0], P.centroid[1], zoomDist)` and highlight `P` on the globe.
     - **Else (does not exist in currentYear):** Show a compact inline card/banner:
       `"<Name> did not exist in <currentYear> (active <fromYear> – <toYear>)."`
       with a **"Time-travel to <fromYear>"** button that sets the slider to `P.fromYear`, redraws the globe for that year, highlights `P`, and smoothly flies the camera to `P.centroid`.
5. **Minimal Floating UI:**
   - **Top-left:** Fuse.js search box + dropdown + conditional "Time-travel" prompt.
   - **Bottom bar:** Time slider (`-3400` to `2024`), Play/Pause button, and BCE/CE year display.
   - **Compact corner toggle:** Relief exaggeration slider (`displacementScale`) and optional Deep-Time PaleoDEM toggle.

## First Task for Gemini
Write the offline **Python** (or **Rust**) generator script (`build_globe.py` or `src/main.rs`) that:
1. Reads a `0 Ma` PALEOMAP NetCDF file, creates the **blue-ocean / grayscale-land** albedo WebP and downscaled grayscale displacement PNG/WebP, and base64-encodes both.
2. Reads `cliopatria.geojson`, simplifies & deduplicates polities with centroids, gzips + base64-encodes the compact JSON.
3. Outputs the complete, self-contained **`globe.html`** with Three.js (`OrbitControls` + pinch/touch gestures), **Fuse.js search with time-travel fallback**, 3D mountain relief, and the backward/forward **time slider**.
