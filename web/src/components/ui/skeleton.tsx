import { cn } from './cn';

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('animate-pulse rounded-lg bg-surface-muted', className)} />;
}

export function WorkSkeleton() {
  return (
    <section role="status" aria-busy="true" aria-label="Loading tickets" className="flex flex-col gap-4">
      <Skeleton className="h-8 w-40" />
      <div className="flex flex-wrap gap-2">
        <Skeleton className="h-20 w-28" />
        <Skeleton className="h-20 w-28" />
        <Skeleton className="h-20 w-28" />
        <Skeleton className="h-20 w-28" />
      </div>
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-32 w-full" />
    </section>
  );
}

export function TicketSkeleton() {
  return (
    <section role="status" aria-busy="true" aria-label="Loading ticket" className="flex flex-col gap-4">
      <Skeleton className="h-4 w-16" />
      <Skeleton className="h-8 w-2/3" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-40 w-full" />
    </section>
  );
}
