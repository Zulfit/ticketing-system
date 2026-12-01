'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { StatusBadge } from '@/components/ui/badge';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select, TextInput } from '@/components/ui/fields';
import {
  ApiError,
  api,
  clearToken,
  CurrentUser,
  getToken,
  roleLabel,
  setToken,
  TicketStatus,
} from '@/lib/api';
import { priorities, priorityLabels, statusLabels } from '@/lib/labels';

type TicketSummary = {
  id: number;
  title: string;
  status: TicketStatus;
};

type TicketListPage = {
  tickets: TicketSummary[];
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

export function SessionScreen() {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [filters, setFilters] = useState<ListFilters>(emptyFilters);
  const [list, setList] = useState<TicketListPage>({ tickets: [], total: 0 });
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const requestId = useRef(0);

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
        clearToken();
        setUser(null);
        setList({ tickets: [], total: 0 });
        return;
      }
      setListError(errorText(caught, 'Could not load tickets'));
    }
  }

  async function openSession() {
    const current = await api<CurrentUser>('/auth/me');
    setUser(current);
    try {
      setDepartments(await api<Department[]>('/departments'));
    } catch (caught) {
      if (isUnauthorized(caught)) throw caught;
      setListError(errorText(caught, 'Could not load departments'));
    }
    setFilters(emptyFilters);
    await loadList(emptyFilters);
  }

  useEffect(() => {
    if (!getToken()) {
      // The server has no localStorage, so the signed-out screen waits until
      // after hydration. Setting ready here is the client half of that.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setReady(true);
      return;
    }
    let ignore = false;
    openSession()
      .catch((caught) => {
        if (ignore) return;
        if (isUnauthorized(caught)) {
          clearToken();
          setUser(null);
          return;
        }
        setListError(errorText(caught, 'Could not load tickets'));
      })
      .finally(() => {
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

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const session = await api<{ access_token: string }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setToken(session.access_token);
      await openSession();
    } catch (caught) {
      if (isUnauthorized(caught)) clearToken();
      setError(errorText(caught, 'Could not sign in'));
    } finally {
      setPending(false);
    }
  }

  function signOut() {
    clearToken();
    setUser(null);
    setDepartments([]);
    setFilters(emptyFilters);
    setList({ tickets: [], total: 0 });
    setListError(null);
    setPassword('');
  }

  if (!ready) {
    return <p className="text-sm text-muted">Loading…</p>;
  }

  if (user) {
    const onFirstPage = filters.page <= 1;
    const onLastPage = filters.page * pageLimit >= list.total;
    return (
      <Card className="flex w-full max-w-sm flex-col gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Signed in</h1>
        <p className="text-lg">{user.name}</p>
        <p className="text-sm text-muted">{roleLabel(user.role)}</p>
        {user.role === 'REPORTER' ? (
          <ButtonLink href="/tickets/new" variant="secondary">
            File a ticket
          </ButtonLink>
        ) : null}
        <div className="flex flex-col gap-2">
          <h2 className="text-sm font-medium">Tickets</h2>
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
          {listError ? <p className="text-sm text-danger">{listError}</p> : null}
          {list.tickets.length === 0 ? (
            <p className="text-sm text-muted">No tickets</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {list.tickets.map((ticket) => (
                <li key={ticket.id} className="flex flex-col items-start gap-1">
                  <Link href={`/tickets/${ticket.id}`} className="text-sm font-medium">
                    {ticket.title}
                  </Link>
                  <StatusBadge status={ticket.status} />
                </li>
              ))}
            </ul>
          )}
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
        {user.role === 'ADMIN' ? (
          <>
            <ButtonLink href="/summary" variant="secondary">
              Summary
            </ButtonLink>
            <ButtonLink href="/users" variant="secondary">
              Users
            </ButtonLink>
          </>
        ) : null}
        <ButtonLink href="/departments" variant="secondary">
          Departments
        </ButtonLink>
        <Button type="button" variant="secondary" onClick={signOut}>
          Sign out
        </Button>
      </Card>
    );
  }

  return (
    <Card className="w-full max-w-sm">
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
          <p className="mt-1 text-sm text-muted">Maintenance tickets</p>
        </div>
        <label className="flex flex-col gap-1 text-sm">
          Email
          <TextInput
            required
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Password
          <TextInput
            required
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {error ? <p className="text-sm text-danger">{error}</p> : null}
        {listError ? <p className="text-sm text-danger">{listError}</p> : null}
        <Button type="submit" disabled={pending}>
          {pending ? 'Signing in…' : 'Sign in'}
        </Button>
        <p className="text-sm text-muted">
          New here?{' '}
          <Link href="/register" className="font-medium text-foreground">
            Register
          </Link>
        </p>
      </form>
    </Card>
  );
}
