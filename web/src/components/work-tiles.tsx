import { cn } from '@/components/ui/cn';
import { Skeleton } from '@/components/ui/skeleton';
import type { Role, TicketStatus } from '@/lib/api';
import { statusLabel } from '@/lib/labels';

const tilesFor: Record<Role, TicketStatus[]> = {
  REPORTER: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'REJECTED'],
  TECHNICIAN: ['ASSIGNED', 'IN_PROGRESS', 'RESOLVED'],
  ADMIN: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED'],
};

export type StatusCounts = Record<TicketStatus, number>;

const tileClass =
  'flex min-w-28 flex-col items-start rounded-xl border px-4 py-3 text-left';

export function WorkTiles({
  role,
  counts,
  status,
  onSelect,
}: {
  role: Role;
  counts: StatusCounts | null;
  status: string;
  onSelect: (status: string) => void;
}) {
  if (!counts) {
    return (
      <div role="status" aria-busy="true" aria-label="Loading counts" className="flex flex-wrap gap-2">
        <Skeleton className="h-20 w-28" />
        <Skeleton className="h-20 w-28" />
        <Skeleton className="h-20 w-28" />
        <Skeleton className="h-20 w-28" />
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        aria-pressed={status === ''}
        onClick={() => onSelect('')}
        className={cn(
          tileClass,
          status === '' ? 'border-accent bg-surface' : 'border-border bg-surface',
        )}
      >
        <span className="text-sm font-medium">All</span>
      </button>
      {tilesFor[role].map((tile) => {
        const selected = status === tile;
        return (
          <button
            key={tile}
            type="button"
            aria-pressed={selected}
            onClick={() => onSelect(tile)}
            className={cn(
              tileClass,
              selected ? 'border-accent bg-surface' : 'border-border bg-surface',
            )}
          >
            <span className="text-2xl font-semibold">{counts[tile]}</span>
            <span className="text-sm text-muted">{statusLabel(tile)}</span>
          </button>
        );
      })}
    </div>
  );
}
