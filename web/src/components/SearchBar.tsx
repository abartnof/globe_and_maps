import * as React from 'react';
import Fuse from 'fuse.js';
import { Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatYear } from '@/lib/dataLoader';
import type { PolitySummary } from '@/lib/types';
import { cn } from '@/lib/utils';

export interface SearchBarProps {
  summaries: PolitySummary[];
  currentYear: number;
  activeNames?: Set<string>;
  onSelectPolity: (summary: PolitySummary) => void;
  className?: string;
}

export function SearchBar({
  summaries,
  currentYear,
  activeNames,
  onSelectPolity,
  className,
}: SearchBarProps) {
  const [query, setQuery] = React.useState('');
  const [isOpen, setIsOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const fuse = React.useMemo(
    () =>
      new Fuse(summaries, {
        keys: ['name'],
        threshold: 0.35,
        minMatchCharLength: 2,
      }),
    [summaries]
  );

  const matches = React.useMemo(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) return [];
    return fuse.search(trimmed, { limit: 8 }).map((res) => res.item);
  }, [fuse, query]);

  React.useEffect(() => {
    function handleOutsideClick(event: MouseEvent | TouchEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false);
        inputRef.current?.blur();
      }
    }

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleClear = () => {
    setQuery('');
    setIsOpen(false);
    inputRef.current?.focus();
  };

  const handleSelect = (summary: PolitySummary) => {
    setQuery(summary.name);
    setIsOpen(false);
    inputRef.current?.blur();
    onSelectPolity(summary);
  };

  const showDropdown = isOpen && query.trim().length >= 2;

  return (
    <div ref={containerRef} className={cn('relative w-full', className)}>
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-3 h-4 w-4 text-muted-foreground" />
        <Input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          placeholder="Search empires & polities…"
          aria-label="Search empires and polities"
          className="h-10 rounded-xl border-border/70 bg-card/80 pl-9 pr-9 text-base shadow-lg backdrop-blur-xl placeholder:text-muted-foreground/80 focus-visible:ring-1 sm:text-sm"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
        />
        {query.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={handleClear}
            aria-label="Clear search"
            className="absolute right-1 h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      {showDropdown && (
        <Card className="mt-1.5 max-h-[60dvh] overflow-y-auto border-border/70 bg-card/90 p-1.5 shadow-2xl backdrop-blur-2xl">
          {matches.length === 0 ? (
            <div className="px-3 py-3 text-center text-xs text-muted-foreground">
              No polities found for “{query.trim()}”
            </div>
          ) : (
            <ul role="listbox" aria-label="Search results" className="space-y-0.5">
              {matches.map((item) => {
                const isActive = activeNames
                  ? activeNames.has(item.name)
                  : item.fromYear <= currentYear && item.toYear >= currentYear;
                return (
                  <li key={item.name} role="option" aria-selected={false}>
                    <button
                      type="button"
                      onClick={() => handleSelect(item)}
                      className="flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2.5 text-left transition-colors hover:bg-secondary/80 active:bg-secondary"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white/25"
                          style={{ backgroundColor: item.color }}
                        />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-foreground">
                            {item.name}
                          </div>
                          <div className="truncate text-[11px] tabular-nums text-muted-foreground">
                            {formatYear(item.fromYear)} – {formatYear(item.toYear)}
                          </div>
                        </div>
                      </div>
                      <Badge
                        variant="outline"
                        className={cn(
                          'shrink-0 border px-1.5 py-0 text-[10px] font-medium',
                          isActive
                            ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                            : 'border-sky-400/40 bg-sky-500/15 text-sky-300'
                        )}
                      >
                        {isActive ? 'Active' : 'Travel'}
                      </Badge>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
