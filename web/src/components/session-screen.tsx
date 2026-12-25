'use client';

import { useEffect, useRef, useState } from 'react';
import { ListedTicket, TicketList } from '@/components/ticket-list';
import { Button, ButtonLink } from '@/components/ui/button';
import { TextInput } from '@/components/ui/fields';
import { cn } from '@/components/ui/cn';
import { WorkSkeleton } from '@/components/ui/skeleton';
import { ApiError, api, Role } from '@/lib/api';
import { listChipStatuses, statusLabel, type ListChipStatus } from '@/lib/labels';

type TicketListPage = {
  tickets: ListedTicket[];
  total: number;
};

type TicketListFilters = {
  status: '' | ListChipStatus;
  search: string;
  page: number;
};

const pageLimit = 10;

const emptyFilters: TicketListFilters = {
  status: '',
  search: '',
  page: 1,
};

function ticketListPath(filters: TicketListFilters) {
  const params = new URLSearchParams();
  if (filters.status) params.set('status', filters.status);
  const search = filters.search.trim();
  if (search) params.set('search', search);
  params.set('page', String(filters.page));
  params.set('limit', String(pageLimit));
  return `/tickets?${params}`;
}

function isUnauthorized(caught: unknown) {
  return caught instanceof ApiError && caught.status === 401;
}

function errorText(caught: unknown, fallback: string) {
  return caught instanceof Error ? caught.message : fallback;
}

function chipClass(selected: boolean) {
  return cn(
    'rounded-full px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
    selected
      ? 'bg-foreground text-background'
      : 'border border-border bg-surface text-foreground',
  );
}

export function SessionScreen({
  role,
  onUnauthorized,
}: {
  role: Role;
  onUnauthorized: () => void;
}) {
  const [filters, setFilters] = useState<TicketListFilters>(emptyFilters);
  const [list, setList] = useState<TicketListPage>({ tickets: [], total: 0 });
  const [ready, setReady] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const requestId = useRef(0);
  const onUnauthorizedRef = useRef(onUnauthorized);

  useEffect(() => {
    onUnauthorizedRef.current = onUnauthorized;
  }, [onUnauthorized]);

  async function loadList(next: TicketListFilters) {
    const id = requestId.current + 1;
    requestId.current = id;
    setListError(null);
    try {
      const listed = await api<TicketListPage>(ticketListPath(next));
      if (requestId.current !== id) return;
      setList(listed);
    } catch (caught) {
      if (requestId.current !== id) return;
      if (isUnauthorized(caught)) {
        onUnauthorizedRef.current();
        return;
      }
      setListError(errorText(caught, 'Could not load tickets'));
    }
  }

  useEffect(() => {
    let ignore = false;

    loadList(emptyFilters).finally(() => {
      if (!ignore) setReady(true);
    });

    return () => {
      ignore = true;
    };
  }, []);

  function applyFilters(patch: Partial<TicketListFilters>) {
    const next = { ...filters, ...patch, page: patch.page ?? 1 };
    setFilters(next);
    void loadList(next);
  }

  if (!ready) {
    return <WorkSkeleton />;
  }

  const onFirstPage = filters.page <= 1;
  const onLastPage = filters.page * pageLimit >= list.total;
  const filtered = filters.status !== '' || filters.search.trim() !== '';

  return (
    <section className="flex w-full flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">All tickets</h1>
          <p className="text-sm text-muted">Open tickets need a technician first.</p>
        </div>
        {role === 'REPORTER' ? (
          <ButtonLink href="/tickets/new">File a ticket</ButtonLink>
        ) : null}
      </div>
      <TextInput
        type="search"
        aria-label="Search by title"
        placeholder="Search by title"
        value={filters.search}
        onChange={(event) => applyFilters({ search: event.target.value })}
        className="max-w-md"
      />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Status">
        <button
          type="button"
          aria-pressed={filters.status === ''}
          onClick={() => applyFilters({ status: '' })}
          className={chipClass(filters.status === '')}
        >
          All
        </button>
        {listChipStatuses.map((status) => (
          <button
            key={status}
            type="button"
            aria-pressed={filters.status === status}
            onClick={() => applyFilters({ status })}
            className={chipClass(filters.status === status)}
          >
            {statusLabel(status)}
          </button>
        ))}
      </div>
      <p className="text-sm text-muted">
        {list.total} {list.total === 1 ? 'ticket' : 'tickets'}
      </p>
      {listError ? <p role="alert" className="text-sm text-danger">{listError}</p> : null}
      <TicketList tickets={list.tickets} filtered={filtered} />
      <div className="flex gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={onFirstPage}
          onClick={() => applyFilters({ page: filters.page - 1 })}
          className="flex-1"
        >
          Previous
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={onLastPage}
          onClick={() => applyFilters({ page: filters.page + 1 })}
          className="flex-1"
        >
          Next
        </Button>
      </div>
    </section>
  );
}
