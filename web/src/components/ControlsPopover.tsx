import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { ASSET_META } from '@/generated/globeAssets';

export interface ControlsPopoverProps {
  reliefScale: number;
  onReliefScaleChange: (value: number) => void;
  showBorders: boolean;
  onShowBordersChange: (checked: boolean) => void;
  showLabels: boolean;
  onShowLabelsChange: (checked: boolean) => void;
  showConstellations: boolean;
  onShowConstellationsChange: (checked: boolean) => void;
  showEquator: boolean;
  onShowEquatorChange: (checked: boolean) => void;
  showGrid: boolean;
  onShowGridChange: (checked: boolean) => void;
  onResetView: () => void;
}

export function ControlsPopover({
  reliefScale,
  onReliefScaleChange,
  showBorders,
  onShowBordersChange,
  showLabels,
  onShowLabelsChange,
  showConstellations,
  onShowConstellationsChange,
  showEquator,
  onShowEquatorChange,
  showGrid,
  onShowGridChange,
  onResetView,
}: ControlsPopoverProps) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="secondary"
          size="icon"
          aria-label="Globe display settings"
          className="h-10 w-10 shrink-0 rounded-xl border-border/70 bg-card/80 shadow-lg backdrop-blur-xl hover:bg-secondary/90"
        >
          <SlidersHorizontal className="h-4 w-4 text-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-72 border-border/70 bg-popover/90 p-4 shadow-2xl backdrop-blur-2xl"
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Display Controls
            </h2>
            <Badge variant="secondary" className="font-mono text-[10px]">
              3D Atlas
            </Badge>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-foreground">
                3D Mountain Relief
              </span>
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                {reliefScale.toFixed(2)}
              </span>
            </div>
            <Slider
              min={0}
              max={0.24}
              step={0.01}
              value={[reliefScale]}
              onValueChange={(vals) => {
                if (typeof vals[0] === 'number') {
                  onReliefScaleChange(vals[0]);
                }
              }}
              aria-label="3D Mountain Relief"
            />
          </div>

          <div className="space-y-3 border-t border-border/60 pt-3">
            <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">
              <span className="font-medium text-foreground">
                Borders &amp; Fills
              </span>
              <Switch
                checked={showBorders}
                onCheckedChange={onShowBordersChange}
                aria-label="Toggle borders and fills"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">
              <span className="font-medium text-foreground">Map Labels</span>
              <Switch
                checked={showLabels}
                onCheckedChange={onShowLabelsChange}
                aria-label="Toggle map labels"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">
              <span className="font-medium text-foreground">
                IAU Constellations
              </span>
              <Switch
                checked={showConstellations}
                onCheckedChange={onShowConstellationsChange}
                aria-label="Toggle IAU constellations"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">
              <span className="font-medium text-foreground">Equator Line</span>
              <Switch
                checked={showEquator}
                onCheckedChange={onShowEquatorChange}
                aria-label="Toggle equator line"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">
              <span className="font-medium text-foreground">Lat/Lon Grid</span>
              <Switch
                checked={showGrid}
                onCheckedChange={onShowGridChange}
                aria-label="Toggle latitude and longitude grid"
              />
            </label>
          </div>

          <div className="border-t border-border/60 pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onResetView}
              className="w-full justify-center gap-2 rounded-lg text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset View
            </Button>
          </div>

          <div className="space-y-1 border-t border-border/60 pt-3 text-[10px] leading-relaxed text-muted-foreground">
            <div className="font-medium text-foreground/80">
              {ASSET_META.cliopatria.polityCount.toLocaleString()} polities ·{' '}
              {ASSET_META.celestial.starCount.toLocaleString()} stars ·{' '}
              {ASSET_META.celestial.constellationCount} constellations
            </div>
            <div>
              Cliopatria CC-BY 4.0 · PALEOMAP CC-BY 4.0 · Celestial Data BSD-3
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
