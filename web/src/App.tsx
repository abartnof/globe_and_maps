import * as React from 'react';
import { Clock, Crosshair, Globe2, X } from 'lucide-react';
import { GlobeScene, type FocusTarget } from '@/components/GlobeScene';
import { SearchBar } from '@/components/SearchBar';
import { ControlsPopover } from '@/components/ControlsPopover';
import {
  MAX_YEAR,
  MIN_YEAR,
  TimeBar,
  type StepSpeed,
} from '@/components/TimeBar';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  CELESTIAL_GZIP_B64,
  CLIOPATRIA_GZIP_B64,
} from '@/generated/globeAssets';
import {
  decompressGzipBase64,
  formatYear,
  hashColor,
} from '@/lib/dataLoader';
import { findPolityAtCoord } from '@/lib/geo';
import type {
  CelestialPayload,
  CliopatriaPayload,
  PolityRecord,
  PolitySummary,
} from '@/lib/types';

const DEFAULT_YEAR = 100;
const INITIAL_FOCUS: FocusTarget = { lat: 28, lon: 25, dist: 4.9, ts: 0 };
const SPEED_ORDER: StepSpeed[] = [10, 50, 100];

type InfoCardState =
  | {
      type: 'active';
      name: string;
      fromYear: number;
      toYear: number;
      memberOf?: string;
      area: number;
      centroid: [number, number];
      color: string;
    }
  | {
      type: 'travel';
      summary: PolitySummary;
    };

function buildSummaries(records: PolityRecord[]): PolitySummary[] {
  const byName = new Map<string, PolitySummary>();

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const existing = byName.get(rec.n);
    if (!existing) {
      byName.set(rec.n, {
        name: rec.n,
        fromYear: rec.f,
        toYear: rec.t,
        memberOf: rec.m,
        maxArea: rec.a,
        centroid: rec.c,
        color: hashColor(rec.n),
      });
    } else {
      if (rec.f < existing.fromYear) existing.fromYear = rec.f;
      if (rec.t > existing.toYear) existing.toYear = rec.t;
      if (rec.a > existing.maxArea) {
        existing.maxArea = rec.a;
        existing.centroid = rec.c;
        existing.memberOf = rec.m;
      }
    }
  }

  return Array.from(byName.values()).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
}

function computeZoomDist(areaKm2: number): number {
  if (!Number.isFinite(areaKm2) || areaKm2 <= 0) return 3.6;
  const logFactor = Math.max(
    0,
    Math.min(1, (Math.log10(areaKm2) - 4.0) / 3.4)
  );
  return Number((3.4 + logFactor * 0.85).toFixed(2));
}

function formatArea(areaKm2: number): string {
  if (!Number.isFinite(areaKm2) || areaKm2 <= 0) return '—';
  return `${Math.round(areaKm2).toLocaleString()} km²`;
}

export default function App() {
  const [records, setRecords] = React.useState<PolityRecord[]>([]);
  const [celestial, setCelestial] = React.useState<CelestialPayload | null>(
    null
  );
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [year, setYear] = React.useState<number>(DEFAULT_YEAR);
  const [isPlaying, setIsPlaying] = React.useState(false);
  const [stepSpeed, setStepSpeed] = React.useState<StepSpeed>(10);

  const [reliefScale, setReliefScale] = React.useState<number>(0.08);
  const [showBorders, setShowBorders] = React.useState<boolean>(true);
  const [showLabels, setShowLabels] = React.useState<boolean>(true);
  const [showConstellations, setShowConstellations] =
    React.useState<boolean>(true);
  const [showEquator, setShowEquator] = React.useState<boolean>(true);
  const [showGrid, setShowGrid] = React.useState<boolean>(true);

  const [highlightedPolity, setHighlightedPolity] = React.useState<
    string | null
  >(null);
  const [focusTarget, setFocusTarget] = React.useState<FocusTarget | null>(
    INITIAL_FOCUS
  );
  const [infoCard, setInfoCard] = React.useState<InfoCardState | null>(null);

  React.useEffect(() => {
    let cancelled = false;

    async function loadAssets() {
      try {
        const [cliopatria, celestialData] = await Promise.all([
          decompressGzipBase64<CliopatriaPayload>(CLIOPATRIA_GZIP_B64),
          decompressGzipBase64<CelestialPayload>(CELESTIAL_GZIP_B64),
        ]);
        if (cancelled) return;
        setRecords(cliopatria.records);
        setCelestial(celestialData);
        setIsLoading(false);
      } catch (err) {
        if (cancelled) return;
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to decompress embedded globe datasets.';
        setLoadError(message);
        setIsLoading(false);
      }
    }

    loadAssets();
    return () => {
      cancelled = true;
    };
  }, []);

  const summaries = React.useMemo(() => buildSummaries(records), [records]);

  const activeByName = React.useMemo(() => {
    const map = new Map<string, PolityRecord>();
    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      if (rec.f <= year && rec.t >= year) {
        const existing = map.get(rec.n);
        if (!existing || rec.a > existing.a) {
          map.set(rec.n, rec);
        }
      }
    }
    return map;
  }, [records, year]);

  const activeNames = React.useMemo(
    () => new Set(activeByName.keys()),
    [activeByName]
  );

  const activeCount = activeByName.size;

  React.useEffect(() => {
    if (infoCard?.type !== 'active') return;
    const activeRec = activeByName.get(infoCard.name);
    if (!activeRec) {
      setInfoCard(null);
      setHighlightedPolity((curr) => (curr === infoCard.name ? null : curr));
      return;
    }
    if (
      infoCard.fromYear !== activeRec.f ||
      infoCard.toYear !== activeRec.t ||
      infoCard.memberOf !== activeRec.m ||
      infoCard.area !== activeRec.a ||
      infoCard.centroid[0] !== activeRec.c[0] ||
      infoCard.centroid[1] !== activeRec.c[1]
    ) {
      setInfoCard({
        ...infoCard,
        fromYear: activeRec.f,
        toYear: activeRec.t,
        memberOf: activeRec.m,
        area: activeRec.a,
        centroid: activeRec.c,
      });
    }
  }, [activeByName, infoCard]);

  React.useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setYear((prev) => {
        let next = prev + stepSpeed;
        if (next === 0) next = stepSpeed > 0 ? 1 : -1;
        return next > MAX_YEAR ? MIN_YEAR : next;
      });
    }, 120);
    return () => window.clearInterval(timer);
  }, [isPlaying, stepSpeed]);

  const handleCycleStepSpeed = React.useCallback(() => {
    setStepSpeed((prev) => {
      const idx = SPEED_ORDER.indexOf(prev);
      return SPEED_ORDER[(idx + 1) % SPEED_ORDER.length];
    });
  }, []);

  const handleSelectPolity = React.useCallback(
    (summary: PolitySummary) => {
      const activeRec = activeByName.get(summary.name);
      if (activeRec) {
        setHighlightedPolity(activeRec.n);
        setInfoCard({
          type: 'active',
          name: activeRec.n,
          fromYear: activeRec.f,
          toYear: activeRec.t,
          memberOf: activeRec.m,
          area: activeRec.a,
          centroid: activeRec.c,
          color: summary.color,
        });
        setFocusTarget({
          lat: activeRec.c[0],
          lon: activeRec.c[1],
          dist: computeZoomDist(activeRec.a),
          ts: Date.now(),
        });
      } else {
        setInfoCard({ type: 'travel', summary });
      }
    },
    [activeByName]
  );

  const handleTimeTravel = React.useCallback((summary: PolitySummary) => {
    setIsPlaying(false);
    setYear(summary.fromYear);
    setHighlightedPolity(summary.name);
    setInfoCard({
      type: 'active',
      name: summary.name,
      fromYear: summary.fromYear,
      toYear: summary.toYear,
      memberOf: summary.memberOf,
      area: summary.maxArea,
      centroid: summary.centroid,
      color: summary.color,
    });
    setFocusTarget({
      lat: summary.centroid[0],
      lon: summary.centroid[1],
      dist: computeZoomDist(summary.maxArea),
      ts: Date.now(),
    });
  }, []);

  const handleTapCoord = React.useCallback(
    (lat: number, lon: number) => {
      if (records.length === 0) return;
      const hit = findPolityAtCoord(records, year, lat, lon);
      if (hit) {
        setHighlightedPolity(hit.n);
        setInfoCard({
          type: 'active',
          name: hit.n,
          fromYear: hit.f,
          toYear: hit.t,
          memberOf: hit.m,
          area: hit.a,
          centroid: hit.c,
          color: hashColor(hit.n),
        });
      } else {
        setHighlightedPolity(null);
        setInfoCard(null);
      }
    },
    [records, year]
  );

  const handleDismissCard = React.useCallback(() => {
    setInfoCard(null);
    setHighlightedPolity(null);
  }, []);

  const handleResetView = React.useCallback(() => {
    setFocusTarget({ ...INITIAL_FOCUS, ts: Date.now() });
  }, []);

  const handleYearChange = React.useCallback((nextYear: number) => {
    const clamped = Math.max(MIN_YEAR, Math.min(MAX_YEAR, nextYear));
    setYear((prev) => (clamped === 0 ? (prev < 0 ? 1 : -1) : clamped));
  }, []);

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#050811] text-foreground">
      {/* Full-bleed 3D WebGL Globe */}
      <GlobeScene
        records={records}
        year={year}
        reliefScale={reliefScale}
        showBorders={showBorders}
        showLabels={showLabels}
        showConstellations={showConstellations}
        showEquator={showEquator}
        showGrid={showGrid}
        highlightedPolity={highlightedPolity}
        focusTarget={focusTarget}
        celestial={celestial}
        onTapCoord={handleTapCoord}
      />

      {/* Top Overlay: Search + Controls + Info / Time-Travel Card */}
      <header className="pointer-events-none fixed left-0 right-0 top-0 z-20 px-3 pt-3 pt-safe sm:px-5 sm:pt-4">
        <div className="mx-auto flex w-full max-w-md flex-col gap-2">
          <div className="pointer-events-auto flex items-start gap-2">
            <SearchBar
              summaries={summaries}
              currentYear={year}
              activeNames={activeNames}
              onSelectPolity={handleSelectPolity}
              className="flex-1"
            />
            <ControlsPopover
              reliefScale={reliefScale}
              onReliefScaleChange={setReliefScale}
              showBorders={showBorders}
              onShowBordersChange={setShowBorders}
              showLabels={showLabels}
              onShowLabelsChange={setShowLabels}
              showConstellations={showConstellations}
              onShowConstellationsChange={setShowConstellations}
              showEquator={showEquator}
              onShowEquatorChange={setShowEquator}
              showGrid={showGrid}
              onShowGridChange={setShowGrid}
              onResetView={handleResetView}
            />
          </div>

          {infoCard?.type === 'travel' && (
            <Card className="pointer-events-auto border-sky-400/35 bg-card/90 p-3 shadow-2xl backdrop-blur-2xl">
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs leading-relaxed text-foreground">
                  <span className="font-semibold text-sky-300">
                    {infoCard.summary.name}
                  </span>{' '}
                  did not exist in{' '}
                  <span className="font-mono font-medium">
                    {formatYear(year)}
                  </span>{' '}
                  (active{' '}
                  <span className="font-mono tabular-nums text-muted-foreground">
                    {formatYear(infoCard.summary.fromYear)} –{' '}
                    {formatYear(infoCard.summary.toYear)}
                  </span>
                  ).
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={handleDismissCard}
                  aria-label="Dismiss time-travel prompt"
                  className="-mr-1 -mt-1 h-7 w-7 shrink-0 rounded-lg text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
              <div className="mt-2.5">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleTimeTravel(infoCard.summary)}
                  className="h-8 w-full gap-1.5 rounded-lg text-xs font-semibold"
                >
                  <Clock className="h-3.5 w-3.5" />
                  Time-travel to {formatYear(infoCard.summary.fromYear)}
                </Button>
              </div>
            </Card>
          )}

          {infoCard?.type === 'active' && (
            <Card className="pointer-events-auto border-border/75 bg-card/85 px-3 py-2.5 shadow-xl backdrop-blur-2xl">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white/30"
                      style={{ backgroundColor: infoCard.color }}
                    />
                    <h2 className="truncate text-sm font-semibold text-foreground">
                      {infoCard.name}
                    </h2>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                      <button
                        type="button"
                        onClick={() => handleYearChange(infoCard.fromYear)}
                        title={`Jump to ${formatYear(infoCard.fromYear)}`}
                        aria-label={`Jump to start year ${formatYear(infoCard.fromYear)}`}
                        className="rounded px-1 py-0.5 transition-colors hover:bg-secondary hover:text-foreground"
                      >
                        {formatYear(infoCard.fromYear)}
                      </button>
                      <span className="text-muted-foreground/60">–</span>
                      <button
                        type="button"
                        onClick={() => handleYearChange(infoCard.toYear)}
                        title={`Jump to ${formatYear(infoCard.toYear)}`}
                        aria-label={`Jump to end year ${formatYear(infoCard.toYear)}`}
                        className="rounded px-1 py-0.5 transition-colors hover:bg-secondary hover:text-foreground"
                      >
                        {formatYear(infoCard.toYear)}
                      </button>
                    </span>
                    {infoCard.area > 0 && (
                      <Badge
                        variant="secondary"
                        className="h-5 px-1.5 py-0 font-mono text-[10px] tabular-nums"
                      >
                        {formatArea(infoCard.area)}
                      </Badge>
                    )}
                    {infoCard.memberOf && (
                      <Badge
                        variant="outline"
                        className="h-5 max-w-[180px] truncate px-1.5 py-0 text-[10px]"
                      >
                        Part of {infoCard.memberOf}
                      </Badge>
                    )}
                  </div>
                </div>
                <div className="-mr-1 -mt-0.5 flex shrink-0 items-center gap-0.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() =>
                      setFocusTarget({
                        lat: infoCard.centroid[0],
                        lon: infoCard.centroid[1],
                        dist: computeZoomDist(infoCard.area),
                        ts: Date.now(),
                      })
                    }
                    title={`Re-center on ${infoCard.name}`}
                    aria-label={`Re-center on ${infoCard.name}`}
                    className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground"
                  >
                    <Crosshair className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={handleDismissCard}
                    aria-label="Close polity info"
                    className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </div>
      </header>

      {/* Bottom Overlay: TimeBar */}
      <footer className="pointer-events-none fixed bottom-0 left-0 right-0 z-20 px-3 pb-3 pb-safe sm:px-5 sm:pb-4">
        <div className="pointer-events-auto mx-auto w-full max-w-xl">
          <TimeBar
            year={year}
            onYearChange={handleYearChange}
            isPlaying={isPlaying}
            onTogglePlay={() => setIsPlaying((prev) => !prev)}
            stepSpeed={stepSpeed}
            onCycleStepSpeed={handleCycleStepSpeed}
            activeCount={activeCount}
          />
        </div>
      </footer>

      {/* Loading Overlay */}
      {isLoading && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#050811] px-6 text-center">
          <div className="relative flex h-16 w-16 items-center justify-center">
            <div className="absolute inset-0 animate-ping rounded-full bg-primary/20" />
            <div className="flex h-14 w-14 items-center justify-center rounded-full border border-primary/40 bg-card/80 shadow-2xl">
              <Globe2 className="h-7 w-7 animate-pulse text-primary" />
            </div>
          </div>
          <h1 className="mt-5 text-base font-semibold tracking-tight text-foreground">
            Loading Historical Globe
          </h1>
          <p className="mt-1.5 text-xs text-muted-foreground">
            Decompressing 5,400 years of empires &amp; celestial data…
          </p>
        </div>
      )}

      {/* Error Overlay */}
      {!isLoading && loadError && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050811]/95 px-4">
          <Card className="w-full max-w-sm border-destructive/50 bg-card/95 p-5 text-center shadow-2xl">
            <h1 className="text-sm font-semibold text-foreground">
              Failed to Load Atlas Data
            </h1>
            <p className="mt-2 break-words text-xs text-muted-foreground">
              {loadError}
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="mt-4 w-full"
              onClick={() => window.location.reload()}
            >
              Reload Page
            </Button>
          </Card>
        </div>
      )}
    </div>
  );
}
