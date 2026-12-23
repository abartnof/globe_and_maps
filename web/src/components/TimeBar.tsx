import { Pause, Play } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Slider } from '@/components/ui/slider';
import { formatYear } from '@/lib/dataLoader';
import { cn } from '@/lib/utils';

export type StepSpeed = 10 | 50 | 100;

export const MIN_YEAR = -3400;
export const MAX_YEAR = 2024;

const ERA_CHIPS: Array<{ label: string; year: number }> = [
  { label: '3000 BCE', year: -3000 },
  { label: '500 BCE', year: -500 },
  { label: '100 CE', year: 100 },
  { label: '800 CE', year: 800 },
  { label: '1250 CE', year: 1250 },
  { label: '1500 CE', year: 1500 },
  { label: '1800 CE', year: 1800 },
  { label: '1914 CE', year: 1914 },
  { label: '2024 CE', year: 2024 },
];

export interface TimeBarProps {
  year: number;
  onYearChange: (year: number) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  stepSpeed: StepSpeed;
  onCycleStepSpeed: () => void;
  activeCount: number;
  className?: string;
}

export function TimeBar({
  year,
  onYearChange,
  isPlaying,
  onTogglePlay,
  stepSpeed,
  onCycleStepSpeed,
  activeCount,
  className,
}: TimeBarProps) {
  return (
    <Card
      className={cn(
        'w-full border-border/70 bg-card/80 px-3 py-2.5 shadow-2xl backdrop-blur-2xl sm:px-4 sm:py-3',
        className
      )}
    >
      {/* Row 1: Play/Pause, Year, Speed toggle, Active polity count */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-2.5">
          <Button
            type="button"
            variant="default"
            size="icon"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause timeline' : 'Play timeline'}
            className="h-9 w-9 shrink-0 rounded-full shadow-md"
          >
            {isPlaying ? (
              <Pause className="h-4 w-4" />
            ) : (
              <Play className="h-4 w-4 translate-x-[1px]" />
            )}
          </Button>
          <div className="font-mono text-lg font-bold tracking-tight tabular-nums text-foreground sm:text-xl">
            {formatYear(year)}
          </div>
          <button
            type="button"
            onClick={onCycleStepSpeed}
            aria-label={`Change playback step speed, currently ${stepSpeed} years per tick`}
            className="inline-flex h-6 items-center rounded-md border border-primary/35 bg-primary/15 px-2 font-mono text-[11px] font-semibold text-primary transition-colors hover:bg-primary/25 active:scale-95"
          >
            {stepSpeed}y
          </button>
        </div>

        <Badge
          variant="secondary"
          className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground"
        >
          {activeCount} {activeCount === 1 ? 'polity' : 'polities'}
        </Badge>
      </div>

      {/* Row 2: Touch-friendly timeline slider */}
      <div className="mt-1.5">
        <Slider
          min={MIN_YEAR}
          max={MAX_YEAR}
          step={1}
          value={[year]}
          onValueChange={(vals) => {
            if (typeof vals[0] === 'number') {
              onYearChange(Math.round(vals[0]));
            }
          }}
          aria-label="Historical year slider"
        />
      </div>

      {/* Row 3: Quick-jump era chips */}
      <div className="mt-1 flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {ERA_CHIPS.map((chip) => {
          const isCurrent = Math.abs(year - chip.year) <= 5;
          return (
            <Button
              key={chip.year}
              type="button"
              variant={isCurrent ? 'default' : 'secondary'}
              size="sm"
              onClick={() => onYearChange(chip.year)}
              className={cn(
                'h-7 shrink-0 rounded-full px-2.5 text-[11px] font-medium tabular-nums',
                !isCurrent &&
                  'border-border/60 bg-secondary/60 text-muted-foreground hover:text-foreground'
              )}
            >
              {chip.label}
            </Button>
          );
        })}
      </div>
    </Card>
  );
}
