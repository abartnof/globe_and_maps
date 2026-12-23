/**
 * Decompresses a base64-encoded gzip payload into a parsed JSON object
 * using the browser-native DecompressionStream API (iOS Safari 16.4+, modern Chromium/Firefox).
 */
export async function decompressGzipBase64<T>(b64: string): Promise<T> {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'));
  const text = await new Response(stream).text();
  return JSON.parse(text) as T;
}

/**
 * Formats an astronomical year number into a human-readable BCE/CE label.
 * e.g. -500 -> "500 BCE", 0 -> "1 BCE", 1492 -> "1492 CE"
 */
export function formatYear(year: number): string {
  const rounded = Math.round(year);
  if (rounded < 0) return `${Math.abs(rounded)} BCE`;
  if (rounded === 0) return '1 BCE';
  return `${rounded} CE`;
}

const COLOR_CACHE = new Map<string, string>();

/**
 * Produces a deterministic, muted cartographic HSL color string for a polity name.
 */
export function hashColor(name: string): string {
  const cached = COLOR_CACHE.get(name);
  if (cached !== undefined) return cached;

  let hash = 2166136261;
  for (let i = 0; i < name.length; i++) {
    hash ^= name.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const unsigned = hash >>> 0;
  // Golden-angle hue distribution across the full spectrum
  const hue = Math.round(((unsigned * 137.508) % 360 + 360) % 360);
  // Subtle variation in saturation and lightness for a cohesive atlas palette
  const saturation = 38 + ((unsigned >> 8) % 24); // 38% - 61%
  const lightness = 46 + ((unsigned >> 16) % 16); // 46% - 61%
  const color = `hsl(${hue}, ${saturation}%, ${lightness}%)`;
  COLOR_CACHE.set(name, color);
  return color;
}

/**
 * Converts an astronomical B-V color index to linear-ish RGB [0..1, 0..1, 0..1].
 * Blue-white hot stars (B-V ≈ -0.4) through white (0.3) and yellow (0.65) to warm orange/red (2.0).
 */
export function bvToHex(bv: number): [number, number, number] {
  const clamped = Math.max(-0.4, Math.min(2.0, bv));
  let r = 0;
  let g = 0;
  let b = 0;

  if (clamped < 0.0) {
    const t = (clamped + 0.4) / 0.4;
    r = 0.61 + 0.19 * t;
    g = 0.72 + 0.18 * t;
    b = 1.0;
  } else if (clamped < 0.4) {
    const t = clamped / 0.4;
    r = 0.8 + 0.2 * t;
    g = 0.9 + 0.09 * t;
    b = 1.0 - 0.06 * t;
  } else if (clamped < 0.8) {
    const t = (clamped - 0.4) / 0.4;
    r = 1.0;
    g = 0.99 - 0.13 * t;
    b = 0.94 - 0.29 * t;
  } else if (clamped < 1.4) {
    const t = (clamped - 0.8) / 0.6;
    r = 1.0;
    g = 0.86 - 0.24 * t;
    b = 0.65 - 0.31 * t;
  } else {
    const t = (clamped - 1.4) / 0.6;
    r = 1.0;
    g = 0.62 - 0.17 * t;
    b = 0.34 - 0.12 * t;
  }

  return [
    Math.max(0, Math.min(1, r)),
    Math.max(0, Math.min(1, g)),
    Math.max(0, Math.min(1, b)),
  ];
}
