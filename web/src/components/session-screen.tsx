'use client';

import { useEffect, useRef, useState } from 'react';
import { ListedTicket, TicketList } from '@/components/ticket-list';
import { Button } from '@/components/ui/button';
import { Select, TextInput } from '@/components/ui/fields';
import { WorkSkeleton } from '@/components/ui/skeleton';
import { StatusCounts, WorkTiles } from '@/components/work-tiles';
import { ApiError, api, Role } from '@/lib/api';
import { priorities, priorityLabels, statusLabels } from '@/lib/labels';

type TicketView = 'cards' | 'table';

const viewKey = 'ticket-view';

type TicketListPage = {
  tickets: ListedTicket[];
  total: number;
};

type Department = {
  id: number;
  name: string;
};

type ListFilters = {
  status: string;
  priority: string;
  departmentId: string;
  search: string;
  page: number;
};

const pageLimit = 10;

const emptyFilters: ListFilters = {
  status: '',
  priority: '',
  departmentId: '',
  search: '',
  page: 1,
};

function ticketListPath(filters: ListFilters) {
  const params = new URLSearchParams();
  if (filters.status) params.set('status', filters.status);
  if (filters.priority) params.set('priority', filters.priority);
  if (filters.departmentId) params.set('departmentId', filters.departmentId);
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

function storedView(): TicketView {
  if (typeof localStorage === 'undefined') return 'cards';
  return localStorage.getItem(viewKey) === 'table' ? 'table' : 'cards';
}

export function SessionScreen({
  role,
  onUnauthorized,
}: {
  role: Role;
  onUnauthorized: () => void;
}) {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [filters, setFilters] = useState<ListFilters>(emptyFilters);
  const [list, setList] = useState<TicketListPage>({ tickets: [], total: 0 });
  const [counts, setCounts] = useState<StatusCounts | null>(null);
  const [countsError, setCountsError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [view, setView] = useState<TicketView>(storedView);
  const [listError, setListError] = useState<string | null>(null);
  const requestId = useRef(0);
  const onUnauthorizedRef = useRef(onUnauthorized);

  useEffect(() => {
    onUnauthorizedRef.current = onUnauthorized;
  }, [onUnauthorized]);

  async function loadList(next: ListFilters) {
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

    async function load() {
      const countsTask = api<StatusCounts>('/tickets/counts')
        .then((loaded) => {
          if (!ignore) setCounts(loaded);
        })
        .catch((caught) => {
          if (ignore) return;
          if (isUnauthorized(caught)) {
            onUnauthorizedRef.current();
            return;
          }
          setCountsError(errorText(caught, 'Could not load counts'));
        });
      try {
        const listed = await api<Department[]>('/departments');
        if (!ignore) setDepartments(listed);
      } catch (caught) {
        if (ignore) return;
        if (isUnauthorized(caught)) {
          onUnauthorizedRef.current();
          return;
        }
        setListError(errorText(caught, 'Could not load departments'));
      }
      if (!ignore) await loadList(emptyFilters);
      void countsTask;
    }

    load().finally(() => {
      if (!ignore) setReady(true);
    });

    return () => {
      ignore = true;
    };
  }, []);

  function applyFilters(patch: Partial<ListFilters>) {
    const next = { ...filters, ...patch, page: patch.page ?? 1 };
    setFilters(next);
    void loadList(next);
  }

  function chooseTile(status: string) {
    applyFilters({ status: filters.status === status ? '' : status });
  }

  function chooseView(next: TicketView) {
    setView(next);
    localStorage.setItem(viewKey, next);
  }

  if (!ready) {
    return <WorkSkeleton />;
  }

  const onFirstPage = filters.page <= 1;
  const onLastPage = filters.page * pageLimit >= list.total;

  return (
    <section className="flex w-full flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">My Work</h1>
      {countsError ? <p role="alert" className="text-sm text-danger">{countsError}</p> : null}
      <WorkTiles role={role} counts={counts} status={filters.status} onSelect={chooseTile} />
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-medium">Tickets</h2>
          <div className="flex gap-2" role="group" aria-label="Ticket view">
            <Button
              type="button"
              variant={view === 'cards' ? 'primary' : 'secondary'}
              aria-pressed={view === 'cards'}
              onClick={() => chooseView('cards')}
            >
              Cards
            </Button>
            <Button
              type="button"
              variant={view === 'table' ? 'primary' : 'secondary'}
              aria-pressed={view === 'table'}
              onClick={() => chooseView('table')}
            >
              Table
            </Button>
          </div>
        </div>
        <label className="flex flex-col gap-1 text-sm">
          Search
          <TextInput
            type="search"
            value={filters.search}
            onChange={(event) => applyFilters({ search: event.target.value })}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Status
          <Select
            value={filters.status}
            onChange={(event) => applyFilters({ status: event.target.value })}
          >
            <option value="">Any</option>
            {Object.entries(statusLabels).map(([status, label]) => (
              <option key={status} value={status}>
                {label}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Priority
          <Select
            value={filters.priority}
            onChange={(event) => applyFilters({ priority: event.target.value })}
          >
            <option value="">Any</option>
            {priorities.map((priority) => (
              <option key={priority} value={priority}>
                {priorityLabels[priority]}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Department
          <Select
            value={filters.departmentId}
            onChange={(event) => applyFilters({ departmentId: event.target.value })}
          >
            <option value="">Any</option>
            {departments.map((department) => (
              <option key={department.id} value={department.id}>
                {department.name}
              </option>
            ))}
          </Select>
        </label>
        <p className="text-sm text-muted">
          {list.total} {list.total === 1 ? 'ticket' : 'tickets'}
        </p>
        {listError ? <p role="alert" className="text-sm text-danger">{listError}</p> : null}
        <TicketList
          tickets={list.tickets}
          view={view}
          role={role}
          filtered={
            filters.status !== '' ||
            filters.priority !== '' ||
            filters.departmentId !== '' ||
            filters.search.trim() !== ''
          }
        />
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
      </div>
    </section>
  );
}
