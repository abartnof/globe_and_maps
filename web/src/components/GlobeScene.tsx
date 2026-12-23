import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  EARTH_ALBEDO_DATA_URL,
  EARTH_DISPLACEMENT_DATA_URL,
} from '../generated/globeAssets';
import { bvToHex, hashColor } from '../lib/dataLoader';
import type { CelestialPayload, PolityRecord } from '../lib/types';

export interface FocusTarget {
  lat: number;
  lon: number;
  dist?: number;
  ts: number;
}

export interface GlobeSceneProps {
  records: PolityRecord[];
  year: number;
  reliefScale: number;
  showBorders: boolean;
  showLabels?: boolean;
  showConstellations: boolean;
  highlightedPolity: string | null;
  focusTarget: FocusTarget | null;
  celestial: CelestialPayload | null;
  onTapCoord?: (lat: number, lon: number) => void;
}

const EARTH_RADIUS = 2.0;
const OVERLAY_RADIUS = EARTH_RADIUS + 0.012;
const ATMOSPHERE_RADIUS = EARTH_RADIUS * 1.09;
const SKY_RADIUS = 90;
const MIN_CAMERA_DIST = 2.45;
const MAX_CAMERA_DIST = 8.5;
const OVERLAY_WIDTH = 2048;
const OVERLAY_HEIGHT = 1024;
const FLY_DURATION_MS = 900;
const TAP_MAX_MOVE_PX = 8;

const ATMOSPHERE_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewPos;

  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const ATMOSPHERE_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewPos;

  void main() {
    vec3 n = normalize(vNormal);
    vec3 viewDir = normalize(-vViewPos);
    // On a BackSide sphere, -dot(n, viewDir) is 0 at the outer limb and rises toward Earth's horizon.
    float ndotv = max(0.0, -dot(n, viewDir));
    float intensity = pow(clamp(ndotv / 0.44, 0.0, 1.0), 2.8);
    vec3 glowColor = mix(vec3(0.18, 0.46, 0.96), vec3(0.55, 0.80, 1.0), intensity);
    gl_FragColor = vec4(glowColor * intensity * 0.9, intensity * 0.72);
  }
`;

const STAR_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  uniform float uPixelRatio;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = color;
    vAlpha = aAlpha;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPixelRatio;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const STAR_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    float core = smoothstep(0.5, 0.0, d);
    float hotCore = smoothstep(0.18, 0.0, d);
    float alpha = (pow(core, 2.1) * 0.85 + hotCore * 0.35) * vAlpha;
    vec3 finalColor = mix(vColor, vec3(1.0), hotCore * 0.45);
    gl_FragColor = vec4(finalColor, alpha);
  }
`;

export function latLonToVec3(latDeg: number, lonDeg: number, radius: number): THREE.Vector3 {
  const phi = THREE.MathUtils.degToRad(90 - latDeg);
  const theta = THREE.MathUtils.degToRad(lonDeg + 180);
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta)
  );
}

export function vec3ToLatLon(vec: THREE.Vector3): { lat: number; lon: number } {
  const v = vec.clone().normalize();
  const phi = Math.acos(THREE.MathUtils.clamp(v.y, -1, 1));
  const lat = 90 - THREE.MathUtils.radToDeg(phi);
  let theta = Math.atan2(v.z, -v.x);
  if (theta < 0) {
    theta += Math.PI * 2;
  }
  let lon = THREE.MathUtils.radToDeg(theta) - 180;
  if (lon > 180) lon -= 360;
  if (lon < -180) lon += 360;
  return { lat, lon };
}

export function raDecToVec3(raDeg: number, decDeg: number, radius: number): THREE.Vector3 {
  const alpha = THREE.MathUtils.degToRad(raDeg);
  const delta = THREE.MathUtils.degToRad(decDeg);
  return new THREE.Vector3(
    radius * Math.cos(delta) * Math.cos(alpha),
    radius * Math.sin(delta),
    -radius * Math.cos(delta) * Math.sin(alpha)
  );
}

function slerpUnitVectors(
  start: THREE.Vector3,
  end: THREE.Vector3,
  t: number,
  target: THREE.Vector3
): THREE.Vector3 {
  const dot = THREE.MathUtils.clamp(start.dot(end), -1, 1);
  if (dot > 0.9999) {
    return target.copy(start).lerp(end, t).normalize();
  }
  if (dot < -0.9999) {
    // Choose a deterministic orthogonal axis for 180-degree turns
    const axis =
      Math.abs(start.y) < 0.9
        ? new THREE.Vector3(0, 1, 0).cross(start).normalize()
        : new THREE.Vector3(1, 0, 0).cross(start).normalize();
    return target.copy(start).applyAxisAngle(axis, Math.PI * t).normalize();
  }
  const omega = Math.acos(dot);
  const sinOmega = Math.sin(omega);
  const w0 = Math.sin((1 - t) * omega) / sinOmega;
  const w1 = Math.sin(t * omega) / sinOmega;
  return target
    .set(
      start.x * w0 + end.x * w1,
      start.y * w0 + end.y * w1,
      start.z * w0 + end.z * w1
    )
    .normalize();
}

function ringCrossesAntimeridian(ring: Array<[number, number]>): boolean {
  if (ring.length < 2) return false;
  let prevLon = ring[0][0];
  for (let pi = 1; pi < ring.length; pi++) {
    const lon = ring[pi][0];
    if (Math.abs(lon - prevLon) > 180) {
      return true;
    }
    prevLon = lon;
  }
  return Math.abs(ring[0][0] - prevLon) > 180;
}

function tracePolityRings(
  ctx: CanvasRenderingContext2D,
  rings: Array<Array<[number, number]>>,
  closeRings: boolean
): void {
  ctx.beginPath();
  for (let ri = 0; ri < rings.length; ri++) {
    const ring = rings[ri];
    if (ring.length < 2) continue;

    let prevLon = ring[0][0];
    ctx.moveTo(
      ((prevLon + 180) / 360) * OVERLAY_WIDTH,
      ((90 - ring[0][1]) / 180) * OVERLAY_HEIGHT
    );

    for (let pi = 1; pi < ring.length; pi++) {
      const lon = ring[pi][0];
      const lat = ring[pi][1];
      const x = ((lon + 180) / 360) * OVERLAY_WIDTH;
      const y = ((90 - lat) / 180) * OVERLAY_HEIGHT;

      if (Math.abs(lon - prevLon) > 180) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
      prevLon = lon;
    }
    if (closeRings) {
      ctx.closePath();
    }
  }
}

function drawPolityShape(
  ctx: CanvasRenderingContext2D,
  rings: Array<Array<[number, number]>>,
  fillStyle: string,
  fillAlpha: number,
  strokeStyle: string,
  strokeAlpha: number,
  strokeWidth: number
): void {
  const normalRings: Array<Array<[number, number]>> = [];
  const seamRings: Array<Array<[number, number]>> = [];

  for (let i = 0; i < rings.length; i++) {
    if (ringCrossesAntimeridian(rings[i])) {
      seamRings.push(rings[i]);
    } else {
      normalRings.push(rings[i]);
    }
  }

  if (normalRings.length > 0) {
    tracePolityRings(ctx, normalRings, true);
    ctx.globalAlpha = fillAlpha;
    ctx.fillStyle = fillStyle;
    ctx.fill('evenodd');

    ctx.globalAlpha = strokeAlpha;
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = strokeWidth;
    ctx.stroke();
  }

  if (seamRings.length > 0) {
    tracePolityRings(ctx, seamRings, false);
    ctx.globalAlpha = strokeAlpha;
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = strokeWidth;
    ctx.stroke();
  }
}

interface LabelBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function boxesOverlapWrapped(a: LabelBox, b: LabelBox): boolean {
  if (a.y2 < b.y1 || a.y1 > b.y2) return false;
  if (!(a.x2 < b.x1 || a.x1 > b.x2)) return true;
  if (!(a.x2 + OVERLAY_WIDTH < b.x1 || a.x1 + OVERLAY_WIDTH > b.x2)) return true;
  if (!(a.x2 - OVERLAY_WIDTH < b.x1 || a.x1 - OVERLAY_WIDTH > b.x2)) return true;
  return false;
}

interface FlyAnimation {
  startDir: THREE.Vector3;
  endDir: THREE.Vector3;
  startDist: number;
  endDist: number;
  startTime: number;
  duration: number;
}

interface SceneRefs {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
  earthMat: THREE.MeshStandardMaterial;
  overlayMat: THREE.MeshStandardMaterial;
  overlayMesh: THREE.Mesh;
  overlayCanvas: HTMLCanvasElement;
  overlayCtx: CanvasRenderingContext2D;
  overlayTexture: THREE.CanvasTexture;
  starGroup: THREE.Group;
  starPoints: THREE.Points | null;
  starMat: THREE.ShaderMaterial | null;
  constellationLines: THREE.LineSegments | null;
  flyAnim: FlyAnimation | null;
}

export function GlobeScene({
  records,
  year,
  reliefScale,
  showBorders,
  showLabels = true,
  showConstellations,
  highlightedPolity,
  focusTarget,
  celestial,
  onTapCoord,
}: GlobeSceneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const refsRef = useRef<SceneRefs | null>(null);
  const onTapCoordRef = useRef(onTapCoord);
  const showConstellationsRef = useRef(showConstellations);

  onTapCoordRef.current = onTapCoord;
  showConstellationsRef.current = showConstellations;

  // Initialize Three.js scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#050811');

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 250);
    camera.position.copy(latLonToVec3(28, 25, 4.9));

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.domElement.className = 'globe-canvas block h-full w-full';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = false;
    controls.enablePan = false;
    controls.minDistance = MIN_CAMERA_DIST;
    controls.maxDistance = MAX_CAMERA_DIST;
    controls.rotateSpeed = 0.85;
    controls.zoomSpeed = 0.95;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_ROTATE,
    };

    // Lighting: balanced sunlit key + subtle ambient + cool rim fill
    const ambientLight = new THREE.AmbientLight(0xdbeafe, 0.85);
    scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 2.25);
    keyLight.position.set(8, 5, 10);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.65);
    rimLight.position.set(-9, -3, -8);
    scene.add(rimLight);

    // Load embedded Earth textures
    const textureLoader = new THREE.TextureLoader();
    const maxAnisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);

    const albedoTexture = textureLoader.load(EARTH_ALBEDO_DATA_URL);
    albedoTexture.colorSpace = THREE.SRGBColorSpace;
    albedoTexture.anisotropy = maxAnisotropy;

    const displacementTexture = textureLoader.load(EARTH_DISPLACEMENT_DATA_URL);
    displacementTexture.colorSpace = THREE.NoColorSpace;
    displacementTexture.anisotropy = maxAnisotropy;

    // Earth sphere with topographic relief
    const earthGeo = new THREE.SphereGeometry(EARTH_RADIUS, 192, 96);
    const earthMat = new THREE.MeshStandardMaterial({
      map: albedoTexture,
      displacementMap: displacementTexture,
      displacementScale: reliefScale,
      roughness: 0.92,
      metalness: 0.04,
    });
    const earthMesh = new THREE.Mesh(earthGeo, earthMat);
    scene.add(earthMesh);

    // Atmosphere Fresnel rim glow
    const atmoGeo = new THREE.SphereGeometry(ATMOSPHERE_RADIUS, 96, 48);
    const atmoMat = new THREE.ShaderMaterial({
      vertexShader: ATMOSPHERE_VERTEX_SHADER,
      fragmentShader: ATMOSPHERE_FRAGMENT_SHADER,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
    scene.add(atmoMesh);

    // Offscreen equirectangular canvas for Cliopatria borders & fills
    const overlayCanvas = document.createElement('canvas');
    overlayCanvas.width = OVERLAY_WIDTH;
    overlayCanvas.height = OVERLAY_HEIGHT;
    const overlayCtx = overlayCanvas.getContext('2d');
    if (!overlayCtx) {
      throw new Error('Could not acquire 2D context for polity overlay canvas.');
    }

    const overlayTexture = new THREE.CanvasTexture(overlayCanvas);
    overlayTexture.colorSpace = THREE.SRGBColorSpace;
    overlayTexture.anisotropy = maxAnisotropy;

    const overlayGeo = new THREE.SphereGeometry(OVERLAY_RADIUS, 192, 96);
    const overlayMat = new THREE.MeshStandardMaterial({
      map: overlayTexture,
      displacementMap: displacementTexture,
      displacementScale: reliefScale,
      transparent: true,
      depthWrite: false,
      roughness: 0.9,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const overlayMesh = new THREE.Mesh(overlayGeo, overlayMat);
    overlayMesh.visible = showBorders;
    scene.add(overlayMesh);

    // Celestial sphere group (stars + constellations populated reactively)
    const starGroup = new THREE.Group();
    scene.add(starGroup);

    const refs: SceneRefs = {
      scene,
      camera,
      renderer,
      controls,
      earthMat,
      overlayMat,
      overlayMesh,
      overlayCanvas,
      overlayCtx,
      overlayTexture,
      starGroup,
      starPoints: null,
      starMat: null,
      constellationLines: null,
      flyAnim: null,
    };
    refsRef.current = refs;

    // Cancel camera fly-to animation as soon as the user interacts
    const handleControlStart = () => {
      refs.flyAnim = null;
    };
    controls.addEventListener('start', handleControlStart);

    // Tap / click detection via raycasting
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let pointerDown: { x: number; y: number; id: number } | null = null;

    const handlePointerDown = (e: PointerEvent) => {
      if (e.isPrimary) {
        pointerDown = { x: e.clientX, y: e.clientY, id: e.pointerId };
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (!pointerDown || e.pointerId !== pointerDown.id) return;
      const dx = e.clientX - pointerDown.x;
      const dy = e.clientY - pointerDown.y;
      pointerDown = null;

      if (Math.hypot(dx, dy) >= TAP_MAX_MOVE_PX) return;
      if (!onTapCoordRef.current) return;

      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObject(earthMesh, false);
      if (hits.length > 0) {
        const { lat, lon } = vec3ToLatLon(hits[0].point);
        onTapCoordRef.current(lat, lon);
      }
    };

    const handlePointerCancel = () => {
      pointerDown = null;
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);
    renderer.domElement.addEventListener('pointercancel', handlePointerCancel);

    // Responsive sizing for desktop & iOS Safari dynamic viewport / orientation changes
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(Math.floor(entry.contentRect.width), 1);
        const h = Math.max(Math.floor(entry.contentRect.height), 1);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setPixelRatio(dpr);
        renderer.setSize(w, h, false);
        if (refs.starMat) {
          refs.starMat.uniforms.uPixelRatio.value = dpr;
        }
      }
    });
    resizeObserver.observe(container);

    // Animation loop
    const tempDir = new THREE.Vector3();
    let rafId = 0;

    const animate = () => {
      rafId = requestAnimationFrame(animate);

      if (refs.flyAnim) {
        const anim = refs.flyAnim;
        const elapsed = performance.now() - anim.startTime;
        const rawT = Math.min(Math.max(elapsed / anim.duration, 0), 1);
        const easedT = 1 - Math.pow(1 - rawT, 3);

        slerpUnitVectors(anim.startDir, anim.endDir, easedT, tempDir);
        const dist = THREE.MathUtils.lerp(anim.startDist, anim.endDist, easedT);
        camera.position.copy(tempDir).multiplyScalar(dist);
        camera.lookAt(0, 0, 0);

        if (rawT >= 1) {
          refs.flyAnim = null;
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', handleControlStart);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('pointercancel', handlePointerCancel);

      controls.dispose();
      earthGeo.dispose();
      earthMat.dispose();
      atmoGeo.dispose();
      atmoMat.dispose();
      overlayGeo.dispose();
      overlayMat.dispose();
      albedoTexture.dispose();
      displacementTexture.dispose();
      overlayTexture.dispose();

      if (refs.starPoints) {
        refs.starPoints.geometry.dispose();
        (refs.starPoints.material as THREE.Material).dispose();
      }
      if (refs.constellationLines) {
        refs.constellationLines.geometry.dispose();
        (refs.constellationLines.material as THREE.Material).dispose();
      }

      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      refsRef.current = null;
    };
    // Mount once; prop updates are synchronized in dedicated effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync topographic relief scale on both Earth and border overlay
  useEffect(() => {
    const refs = refsRef.current;
    if (!refs) return;
    refs.earthMat.displacementScale = reliefScale;
    refs.overlayMat.displacementScale = reliefScale;
  }, [reliefScale]);

  // Redraw Cliopatria political borders, fills & labels when data, year, selection, or toggles change
  useEffect(() => {
    const refs = refsRef.current;
    if (!refs) return;

    const frameId = requestAnimationFrame(() => {
      const { overlayCtx: ctx, overlayTexture, overlayMesh } = refs;
      overlayMesh.visible = showBorders;
      ctx.clearRect(0, 0, OVERLAY_WIDTH, OVERLAY_HEIGHT);

      if (!showBorders) {
        overlayTexture.needsUpdate = true;
        return;
      }

      const activeByName = new Map<string, PolityRecord>();
      const highlightedRecords: PolityRecord[] = [];
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      for (let i = 0; i < records.length; i++) {
        const rec = records[i];
        if (rec.f > year || rec.t < year) continue;

        const existing = activeByName.get(rec.n);
        if (!existing || rec.a > existing.a) {
          activeByName.set(rec.n, rec);
        }

        if (highlightedPolity && rec.n === highlightedPolity) {
          highlightedRecords.push(rec);
          continue;
        }

        const color = hashColor(rec.n);
        drawPolityShape(ctx, rec.r, color, 0.32, color, 0.75, 1.25);
      }

      // Draw highlighted polity on top with crisp glowing gold outline
      for (let i = 0; i < highlightedRecords.length; i++) {
        const rec = highlightedRecords[i];
        const color = hashColor(rec.n);
        ctx.save();
        ctx.shadowColor = 'rgba(254, 240, 138, 0.85)';
        ctx.shadowBlur = 8;
        drawPolityShape(ctx, rec.r, color, 0.52, '#fef08a', 0.96, 3);
        ctx.restore();
      }

      // Draw smart, legible polity labels sorted largest-area first (highlighted always first)
      if (showLabels) {
        const candidates = Array.from(activeByName.values()).sort((a, b) => {
          const aHi = highlightedPolity !== null && a.n === highlightedPolity;
          const bHi = highlightedPolity !== null && b.n === highlightedPolity;
          if (aHi !== bHi) return aHi ? -1 : 1;
          return b.a - a.a;
        });

        const placedBoxes: LabelBox[] = [];
        const padX = 6;
        const padY = 3;

        ctx.globalAlpha = 1;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(5, 8, 17, 0.85)';
        ctx.lineWidth = 4;

        for (let i = 0; i < candidates.length; i++) {
          const rec = candidates[i];
          const isHighlighted = highlightedPolity !== null && rec.n === highlightedPolity;
          if (!isHighlighted && rec.a < 120000) continue;

          const [lat, lon] = rec.c;
          const x = ((lon + 180) / 360) * OVERLAY_WIDTH;
          const y = ((90 - lat) / 180) * OVERLAY_HEIGHT;

          const fontSize = Math.round(
            THREE.MathUtils.clamp(
              11 + Math.log10(Math.max(rec.a, 10000) / 10000) * 5.2,
              11,
              22
            )
          );
          ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;

          const textWidth = ctx.measureText(rec.n).width;
          const box: LabelBox = {
            x1: x - textWidth / 2 - padX,
            y1: y - fontSize / 2 - padY,
            x2: x + textWidth / 2 + padX,
            y2: y + fontSize / 2 + padY,
          };

          let overlaps = false;
          for (let bi = 0; bi < placedBoxes.length; bi++) {
            if (boxesOverlapWrapped(box, placedBoxes[bi])) {
              overlaps = true;
              break;
            }
          }
          if (overlaps) continue;

          placedBoxes.push(box);
          ctx.fillStyle = isHighlighted ? '#fef08a' : 'rgba(241, 245, 249, 0.92)';
          ctx.strokeText(rec.n, x, y);
          ctx.fillText(rec.n, x, y);
        }
      }

      ctx.globalAlpha = 1;
      overlayTexture.needsUpdate = true;
    });

    return () => cancelAnimationFrame(frameId);
  }, [records, year, highlightedPolity, showBorders, showLabels]);

  // Build real J2000 starfield & constellations when celestial payload loads
  useEffect(() => {
    const refs = refsRef.current;
    if (!refs) return;

    // Clean up any previous celestial objects
    if (refs.starPoints) {
      refs.starGroup.remove(refs.starPoints);
      refs.starPoints.geometry.dispose();
      (refs.starPoints.material as THREE.Material).dispose();
      refs.starPoints = null;
      refs.starMat = null;
    }
    if (refs.constellationLines) {
      refs.starGroup.remove(refs.constellationLines);
      refs.constellationLines.geometry.dispose();
      (refs.constellationLines.material as THREE.Material).dispose();
      refs.constellationLines = null;
    }

    if (!celestial) return;

    // 1. Stars
    const starCount = celestial.stars.length;
    if (starCount > 0) {
      const positions = new Float32Array(starCount * 3);
      const colors = new Float32Array(starCount * 3);
      const sizes = new Float32Array(starCount);
      const alphas = new Float32Array(starCount);

      for (let i = 0; i < starCount; i++) {
        const [ra, dec, mag, bv] = celestial.stars[i];
        const pos = raDecToVec3(ra, dec, SKY_RADIUS);
        const idx = i * 3;
        positions[idx] = pos.x;
        positions[idx + 1] = pos.y;
        positions[idx + 2] = pos.z;

        const [r, g, b] = bvToHex(bv);
        colors[idx] = r;
        colors[idx + 1] = g;
        colors[idx + 2] = b;

        const brightness = THREE.MathUtils.clamp((6.5 - mag) / 8.0, 0.08, 1.25);
        sizes[i] = 1.2 + Math.pow(brightness, 1.85) * 5.6;
        alphas[i] = THREE.MathUtils.clamp(0.32 + Math.pow(brightness, 1.1) * 0.68, 0.28, 1.0);
      }

      const starGeo = new THREE.BufferGeometry();
      starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      starGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      starGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
      starGeo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));

      const starMat = new THREE.ShaderMaterial({
        vertexShader: STAR_VERTEX_SHADER,
        fragmentShader: STAR_FRAGMENT_SHADER,
        uniforms: {
          uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        },
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });

      const starPoints = new THREE.Points(starGeo, starMat);
      refs.starGroup.add(starPoints);
      refs.starPoints = starPoints;
      refs.starMat = starMat;
    }

    // 2. Constellation stick figures
    const lineCoords: number[] = [];
    for (let ci = 0; ci < celestial.constellations.length; ci++) {
      const polylines = celestial.constellations[ci].l;
      for (let pi = 0; pi < polylines.length; pi++) {
        const line = polylines[pi];
        for (let si = 0; si < line.length - 1; si++) {
          const p0 = raDecToVec3(line[si][0], line[si][1], SKY_RADIUS);
          const p1 = raDecToVec3(line[si + 1][0], line[si + 1][1], SKY_RADIUS);
          lineCoords.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
        }
      }
    }

    if (lineCoords.length > 0) {
      const lineGeo = new THREE.BufferGeometry();
      lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(lineCoords, 3));
      const lineMat = new THREE.LineBasicMaterial({
        color: 0x60a5fa,
        opacity: 0.24,
        transparent: true,
        depthWrite: false,
      });
      const constellationLines = new THREE.LineSegments(lineGeo, lineMat);
      constellationLines.visible = showConstellationsRef.current;
      refs.starGroup.add(constellationLines);
      refs.constellationLines = constellationLines;
    }
  }, [celestial]);

  // Toggle constellation visibility without rebuilding geometry
  useEffect(() => {
    const refs = refsRef.current;
    if (refs?.constellationLines) {
      refs.constellationLines.visible = showConstellations;
    }
  }, [showConstellations]);

  // Trigger smooth camera fly-to when focusTarget updates
  useEffect(() => {
    const refs = refsRef.current;
    if (!refs || !focusTarget) return;

    const endDir = latLonToVec3(focusTarget.lat, focusTarget.lon, 1).normalize();
    const endDist = THREE.MathUtils.clamp(
      focusTarget.dist ?? 3.9,
      MIN_CAMERA_DIST,
      MAX_CAMERA_DIST
    );

    if (focusTarget.ts === 0) {
      refs.flyAnim = null;
      refs.camera.position.copy(endDir).multiplyScalar(endDist);
      refs.camera.lookAt(0, 0, 0);
      refs.controls.update();
      return;
    }

    const startPos = refs.camera.position;
    const startDist = startPos.length();
    const startDir = startPos.clone().normalize();

    refs.flyAnim = {
      startDir,
      endDir,
      startDist,
      endDist,
      startTime: performance.now(),
      duration: FLY_DURATION_MS,
    };
  }, [focusTarget]);

  return <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-[#050811]" />;
}

export default GlobeScene;
