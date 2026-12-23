# Cleanup Notes

Once the build is finished and you approve, delete the large raw and intermediate files below to reclaim disk space. All required assets are already compressed and embedded directly inside the self-contained HTML output (`globe.html` / `docs/index.html`).

## Large Files / Directories to Delete (After Approval)

- `data/raw/cliopatria/` (~340+ MB — full git clone, `cliopatria.geojson.zip`, extracted 169 MB `cliopatria.geojson`, and original map images)
- `data/raw/paleodems/` (~10+ MB — unzipped 540 Ma–0 Ma NetCDF files)
- `data/raw/Scotese_Wright_2018_Maps_1-88_1degX1deg_PaleoDEMS_nc.zip` (~8.9 MB)
- `data/raw/stars.6.min.geojson` (~751 KB)
- `data/raw/constellations.lines.min.geojson` (~28 KB)
- `data/processed/` (intermediate `.webp` and `.json.gz` outputs)
- `.venv/` (Python virtual environment, optional — only needed if re-running `pipeline/build_assets.py`)
- `web/node_modules/` (optional — only needed if rebuilding the frontend bundle)

## Safe One-Line Cleanup (Data Only)

```bash
rm -rf data/raw data/processed
```

> Do **not** run cleanup until the user explicitly confirms they are satisfied with the built `globe.html`.
