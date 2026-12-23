"""Offline data processing pipeline for the 3D Historical Globe.

Generates:
  - data/processed/earth_albedo.webp (2048x1024, RGB, quality 78)
  - data/processed/earth_displacement.webp (1024x512, L, quality 82)
  - data/processed/cliopatria.json.gz (gzip level 9)
  - data/processed/celestial.json.gz (gzip level 9)
  - web/src/generated/globeAssets.ts (base64-embedded runtime bundle)
"""

from __future__ import annotations

import base64
import gzip
import json
from collections import defaultdict
from pathlib import Path
from typing import Any

import netCDF4
import numpy as np
from PIL import Image
from shapely.geometry import MultiPolygon, Polygon, shape

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
PROCESSED_DIR = ROOT / "data" / "processed"
GENERATED_TS = ROOT / "web" / "src" / "generated" / "globeAssets.ts"

PALEODEM_PATH = (
    RAW_DIR
    / "paleodems"
    / "Scotese_Wright_2018_Maps_1-88_1degX1deg_PaleoDEMS_nc_v2"
    / "Map01_PALEOMAP_1deg_Holocene_0Ma.nc"
)
CLIOPATRIA_PATH = RAW_DIR / "cliopatria" / "cliopatria.geojson"
STARS_PATH = RAW_DIR / "stars.6.min.geojson"
CONSTELLATIONS_PATH = RAW_DIR / "constellations.lines.min.geojson"

ALBEDO_SIZE = (2048, 1024)
DISPLACEMENT_SIZE = (1024, 512)
SIMPLIFY_TOLERANCE = 0.30
MIN_RING_AREA = 0.08


def hex_to_rgb(hex_color: str) -> np.ndarray:
    """Convert a #rrggbb hex string to a float32 RGB array in [0, 255]."""
    h = hex_color.lstrip("#")
    return np.array([int(h[i : i + 2], 16) for i in (0, 2, 4)], dtype=np.float32)


def load_paleodem(nc_path: Path) -> tuple[np.ndarray, dict[str, Any]]:
    """Load the 0 Ma PaleoDEM grid with North at row 0 and -180 lon at col 0."""
    with netCDF4.Dataset(nc_path) as ds:
        lat = np.asarray(ds.variables["lat"][:], dtype=np.float64)
        lon = np.asarray(ds.variables["lon"][:], dtype=np.float64)
        z = np.asarray(ds.variables["z"][:], dtype=np.float32)

    lat_flipped = False
    if lat[0] < lat[-1]:
        # Southern hemisphere is at row 0; flip so North (+90) is at row 0.
        z = np.flipud(z)
        lat = lat[::-1]
        lat_flipped = True

    lon_flipped = False
    if lon[0] > lon[-1]:
        z = np.fliplr(z)
        lon = lon[::-1]
        lon_flipped = True

    dup_col_trimmed = False
    if z.shape[1] == 361 and abs(lon[0] + 180.0) < 1e-3 and abs(lon[-1] - 180.0) < 1e-3:
        # Remove the duplicate seam column at +180 so the grid wraps cleanly.
        z = z[:, :-1]
        lon = lon[:-1]
        dup_col_trimmed = True

    z = np.nan_to_num(z, nan=0.0)

    info = {
        "shape": list(z.shape),
        "latRange": [round(float(lat[0]), 2), round(float(lat[-1]), 2)],
        "lonRange": [round(float(lon[0]), 2), round(float(lon[-1]), 2)],
        "latFlipped": lat_flipped,
        "lonFlipped": lon_flipped,
        "duplicateColumnTrimmed": dup_col_trimmed,
        "minZ": round(float(z.min()), 1),
        "maxZ": round(float(z.max()), 1),
    }
    return z, info


def upsample_elevation(z: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    """Smoothly upsample a float32 elevation grid using Pillow BICUBIC."""
    img = Image.fromarray(z, mode="F")
    resized = img.resize(size, resample=Image.Resampling.BICUBIC)
    return np.asarray(resized, dtype=np.float32)


def build_earth_textures(nc_path: Path) -> tuple[Path, Path, dict[str, Any]]:
    """Build albedo and displacement WebP textures from the PaleoDEM grid."""
    z_raw, orientation_info = load_paleodem(nc_path)
    min_z = float(z_raw.min())
    max_z = float(z_raw.max())
    min_depth = max(abs(min_z), 1.0)
    max_elev = max(max_z, 1.0)

    # 1. Albedo (2048x1024 RGB, WebP quality 78)
    z_alb = upsample_elevation(z_raw, ALBEDO_SIZE)
    albedo = np.zeros((*z_alb.shape, 3), dtype=np.float32)

    ocean_mask = z_alb < 0.0
    land_mask = ~ocean_mask

    shallow_rgb = hex_to_rgb("#4a90d9")
    deep_rgb = hex_to_rgb("#0a1f3d")
    if np.any(ocean_mask):
        depth_norm = np.clip(-z_alb[ocean_mask] / min_depth, 0.0, 1.0)
        # Power curve (< 1) makes coastal shelves stand out clearly from basins.
        t_ocean = np.power(depth_norm, 0.55)[:, None]
        albedo[ocean_mask] = shallow_rgb * (1.0 - t_ocean) + deep_rgb * t_ocean

    lowland_rgb = hex_to_rgb("#2b2b2b")
    peak_rgb = hex_to_rgb("#f5f5f5")
    if np.any(land_mask):
        elev_norm = np.clip(z_alb[land_mask] / max_elev, 0.0, 1.0)
        # Gentle power curve keeps lowlands dark-mid grey and mountains bright.
        t_land = np.power(elev_norm, 0.6)[:, None]
        albedo[land_mask] = lowland_rgb * (1.0 - t_land) + peak_rgb * t_land

    albedo_path = PROCESSED_DIR / "earth_albedo.webp"
    Image.fromarray(np.clip(np.rint(albedo), 0, 255).astype(np.uint8), mode="RGB").save(
        albedo_path, format="WEBP", quality=78, method=6
    )

    # 2. Displacement (1024x512 grayscale L, WebP quality 82)
    z_disp = upsample_elevation(z_raw, DISPLACEMENT_SIZE)
    disp = np.zeros_like(z_disp, dtype=np.float32)

    disp_ocean = z_disp < 0.0
    disp_land = ~disp_ocean
    if np.any(disp_ocean):
        # Deep ocean -> 0, shallow shelf -> 48
        shelf_t = np.clip(1.0 + z_disp[disp_ocean] / min_depth, 0.0, 1.0)
        disp[disp_ocean] = 48.0 * shelf_t
    if np.any(disp_land):
        # Sea level -> 52, highest peak -> 255
        elev_t = np.clip(z_disp[disp_land] / max_elev, 0.0, 1.0)
        disp[disp_land] = 52.0 + 203.0 * elev_t

    displacement_path = PROCESSED_DIR / "earth_displacement.webp"
    Image.fromarray(np.clip(np.rint(disp), 0, 255).astype(np.uint8), mode="L").save(
        displacement_path, format="WEBP", quality=82, method=6
    )

    meta = {
        "orientation": orientation_info,
        "albedo": {"width": ALBEDO_SIZE[0], "height": ALBEDO_SIZE[1], "bytes": albedo_path.stat().st_size},
        "displacement": {
            "width": DISPLACEMENT_SIZE[0],
            "height": DISPLACEMENT_SIZE[1],
            "bytes": displacement_path.stat().st_size,
        },
    }
    return albedo_path, displacement_path, meta


def _extract_polygons(geom: Any) -> list[Polygon]:
    """Extract Polygon parts from any Shapely geometry."""
    if geom is None or geom.is_empty:
        return []
    if isinstance(geom, Polygon):
        return [geom]
    if isinstance(geom, MultiPolygon):
        return [p for p in geom.geoms if not p.is_empty]
    if hasattr(geom, "geoms"):
        polys: list[Polygon] = []
        for g in geom.geoms:
            polys.extend(_extract_polygons(g))
        return polys
    return []


def _round_ring(coords: Any, decimals: int = 1) -> list[list[float]]:
    """Round a coordinate sequence and collapse consecutive duplicate points."""
    out: list[list[float]] = []
    for pt in coords:
        lon_r = round(float(pt[0]), decimals)
        lat_r = round(float(pt[1]), decimals)
        if not out or out[-1][0] != lon_r or out[-1][1] != lat_r:
            out.append([lon_r, lat_r])
    if len(out) >= 2 and out[0] != out[-1]:
        out.append(out[0])
    return out


def _simplify_polity_rings(geom: Any, tolerance: float, min_ring_area: float) -> list[list[list[float]]]:
    """Simplify polity geometry and drop tiny rings while preserving the largest."""
    simplified = geom.simplify(tolerance, preserve_topology=True)
    polys = _extract_polygons(simplified)
    if not polys:
        polys = _extract_polygons(geom)
    if not polys:
        return []

    polys_with_area = [(p, float(p.area)) for p in polys]
    polys_with_area.sort(key=lambda item: item[1], reverse=True)

    kept: list[Polygon] = []
    for idx, (poly, area) in enumerate(polys_with_area):
        if idx == 0 or area >= min_ring_area:
            kept.append(poly)

    rings: list[list[list[float]]] = []
    for poly in kept:
        ring = _round_ring(poly.exterior.coords, decimals=1)
        if len(ring) >= 4:
            rings.append(ring)

    # Fallback: if rounding collapsed every ring below 4 points, keep the largest raw ring.
    if not rings:
        fallback_ring = _round_ring(polys_with_area[0][0].exterior.coords, decimals=1)
        if len(fallback_ring) >= 3:
            rings.append(fallback_ring)

    return rings


def build_cliopatria(
    geojson_path: Path,
    tolerance: float = SIMPLIFY_TOLERANCE,
    min_ring_area: float = MIN_RING_AREA,
) -> tuple[Path, dict[str, Any]]:
    """Convert Cliopatria GeoJSON into a compact gzipped JSON dataset."""
    with geojson_path.open("r", encoding="utf-8") as f:
        data = json.load(f)

    # Group by (name, rings_key) to merge identical adjacent time intervals.
    grouped: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    raw_polity_features = 0

    for feat in data.get("features", []):
        props = feat.get("properties") or {}
        if props.get("Type") != "POLITY":
            continue
        name = (props.get("Name") or "").strip()
        if not name:
            continue
        geom_raw = feat.get("geometry")
        if not geom_raw:
            continue

        geom = shape(geom_raw)
        if geom.is_empty:
            continue
        if not geom.is_valid:
            geom = geom.buffer(0)
            if geom.is_empty:
                continue

        raw_polity_features += 1
        rings = _simplify_polity_rings(geom, tolerance=tolerance, min_ring_area=min_ring_area)
        if not rings:
            continue

        rep = geom.representative_point()
        centroid = [round(float(rep.y), 2), round(float(rep.x), 2)]

        from_year = int(round(float(props.get("FromYear", 0))))
        to_year = int(round(float(props.get("ToYear", 0))))
        area = int(round(float(props.get("Area") or 0)))
        member_of = (props.get("MemberOf") or "").strip()

        rings_key = json.dumps(rings, separators=(",", ":"))
        grouped[(name, rings_key)].append(
            {
                "n": name,
                "f": from_year,
                "t": to_year,
                "m": member_of,
                "a": area,
                "c": centroid,
                "r": rings,
            }
        )

    records: list[dict[str, Any]] = []
    merged_count = 0
    for items in grouped.values():
        items.sort(key=lambda rec: (rec["f"], rec["t"]))
        cur = items[0]
        for nxt in items[1:]:
            if nxt["f"] <= cur["t"] + 1:
                cur["t"] = max(cur["t"], nxt["t"])
                if nxt["a"] > cur["a"]:
                    cur["a"] = nxt["a"]
                if not cur["m"] and nxt["m"]:
                    cur["m"] = nxt["m"]
                merged_count += 1
            else:
                records.append(cur)
                cur = nxt
        records.append(cur)

    # Omit empty MemberOf field to save bytes.
    for rec in records:
        if not rec["m"]:
            del rec["m"]

    records.sort(key=lambda rec: (rec["f"], rec["t"], rec["n"]))

    polity_names = {rec["n"] for rec in records}
    min_year = min(rec["f"] for rec in records)
    max_year = max(rec["t"] for rec in records)

    payload = {
        "meta": {
            "minYear": min_year,
            "maxYear": max_year,
            "polityCount": len(polity_names),
            "recordCount": len(records),
        },
        "records": records,
    }

    raw_bytes = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    out_path = PROCESSED_DIR / "cliopatria.json.gz"
    out_path.write_bytes(gzip.compress(raw_bytes, compresslevel=9, mtime=0))

    stats = {
        "minYear": min_year,
        "maxYear": max_year,
        "polityCount": len(polity_names),
        "recordCount": len(records),
        "rawPolityFeatures": raw_polity_features,
        "mergedIntervals": merged_count,
        "tolerance": tolerance,
        "minRingArea": min_ring_area,
        "jsonBytes": len(raw_bytes),
        "gzipBytes": out_path.stat().st_size,
    }
    return out_path, stats


def build_celestial(stars_path: Path, constellations_path: Path) -> tuple[Path, dict[str, Any]]:
    """Convert star catalog and constellation lines to a compact gzipped JSON."""
    with stars_path.open("r", encoding="utf-8") as f:
        stars_geojson = json.load(f)

    stars: list[list[float]] = []
    for feat in stars_geojson.get("features", []):
        geom = feat.get("geometry") or {}
        coords = geom.get("coordinates")
        if not coords or len(coords) < 2:
            continue
        props = feat.get("properties") or {}
        lon = round(float(coords[0]), 2)
        lat = round(float(coords[1]), 2)
        mag = round(float(props.get("mag", 6.0)), 2)
        bv_raw = props.get("bv")
        bv = 0.65 if bv_raw is None else round(float(bv_raw), 2)
        stars.append([lon, lat, mag, bv])

    with constellations_path.open("r", encoding="utf-8") as f:
        const_geojson = json.load(f)

    constellations: list[dict[str, Any]] = []
    segment_count = 0
    for feat in const_geojson.get("features", []):
        props = feat.get("properties") or {}
        geom = feat.get("geometry") or {}
        if geom.get("type") != "MultiLineString":
            continue
        lines: list[list[list[float]]] = []
        for line in geom.get("coordinates") or []:
            rounded_line = [[round(float(pt[0]), 1), round(float(pt[1]), 1)] for pt in line]
            if len(rounded_line) >= 2:
                lines.append(rounded_line)
                segment_count += 1
        constellations.append(
            {
                "id": props.get("id", ""),
                "n": props.get("name", ""),
                "l": lines,
            }
        )

    payload = {
        "stars": stars,
        "constellations": constellations,
    }
    raw_bytes = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    out_path = PROCESSED_DIR / "celestial.json.gz"
    out_path.write_bytes(gzip.compress(raw_bytes, compresslevel=9, mtime=0))

    stats = {
        "starCount": len(stars),
        "constellationCount": len(constellations),
        "segmentCount": segment_count,
        "jsonBytes": len(raw_bytes),
        "gzipBytes": out_path.stat().st_size,
    }
    return out_path, stats


def write_generated_ts(
    albedo_path: Path,
    displacement_path: Path,
    cliopatria_gz_path: Path,
    celestial_gz_path: Path,
    asset_meta: dict[str, Any],
) -> Path:
    """Emit TypeScript module exporting base64-encoded assets and metadata."""
    GENERATED_TS.parent.mkdir(parents=True, exist_ok=True)

    albedo_b64 = base64.b64encode(albedo_path.read_bytes()).decode("ascii")
    disp_b64 = base64.b64encode(displacement_path.read_bytes()).decode("ascii")
    clio_b64 = base64.b64encode(cliopatria_gz_path.read_bytes()).decode("ascii")
    cel_b64 = base64.b64encode(celestial_gz_path.read_bytes()).decode("ascii")

    meta_json = json.dumps(asset_meta, indent=2)
    content = (
        "// Auto-generated by pipeline/build_assets.py — do not edit by hand.\n\n"
        f'export const EARTH_ALBEDO_DATA_URL = "data:image/webp;base64,{albedo_b64}";\n'
        f'export const EARTH_DISPLACEMENT_DATA_URL = "data:image/webp;base64,{disp_b64}";\n'
        f'export const CLIOPATRIA_GZIP_B64 = "{clio_b64}";\n'
        f'export const CELESTIAL_GZIP_B64 = "{cel_b64}";\n'
        f"export const ASSET_META = {meta_json} as const;\n"
    )
    GENERATED_TS.write_text(content, encoding="utf-8")
    return GENERATED_TS


def main() -> None:
    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)

    albedo_path, displacement_path, earth_meta = build_earth_textures(PALEODEM_PATH)
    cliopatria_path, clio_meta = build_cliopatria(
        CLIOPATRIA_PATH,
        tolerance=SIMPLIFY_TOLERANCE,
        min_ring_area=MIN_RING_AREA,
    )
    celestial_path, cel_meta = build_celestial(STARS_PATH, CONSTELLATIONS_PATH)

    asset_meta = {
        "earth": earth_meta,
        "cliopatria": clio_meta,
        "celestial": cel_meta,
    }
    ts_path = write_generated_ts(
        albedo_path,
        displacement_path,
        cliopatria_path,
        celestial_path,
        asset_meta,
    )

    report = {
        "outputs": {
            str(albedo_path.relative_to(ROOT)): albedo_path.stat().st_size,
            str(displacement_path.relative_to(ROOT)): displacement_path.stat().st_size,
            str(cliopatria_path.relative_to(ROOT)): cliopatria_path.stat().st_size,
            str(celestial_path.relative_to(ROOT)): celestial_path.stat().st_size,
            str(ts_path.relative_to(ROOT)): ts_path.stat().st_size,
        },
        "meta": asset_meta,
    }
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
