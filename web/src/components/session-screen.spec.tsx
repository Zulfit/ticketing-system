import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionScreen } from './session-screen';

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children?: ReactNode;
  }) => createElement('a', { href, ...props }, children),
}));

const apiOrigin = 'http://localhost:3001/api';

const leak = {
  id: 12,
  title: 'Leaking pipe under the pantry sink',
  status: 'OPEN',
  priority: 'HIGH',
  location: 'Level 2 pantry',
  department: { id: 1, name: 'Facilities' },
  creator: { id: 1, name: 'Riley Reporter' },
  assignee: null,
};

const aircond = {
  id: 13,
  title: 'Aircond not cooling in Meeting Room 3',
  status: 'IN_PROGRESS',
  priority: 'MEDIUM',
  location: 'Meeting Room 3',
  department: { id: 1, name: 'Facilities' },
  creator: { id: 1, name: 'Riley Reporter' },
  assignee: { id: 2, name: 'Taylor Technician' },
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function serve(tickets = [leak, aircond]) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      const path = url.slice(apiOrigin.length);
      calls.push(path);
      const authorization = new Headers(init?.headers).get('Authorization');
      if (authorization !== 'Bearer token') return json({ message: 'Unauthorized' }, 401);
      if (path.startsWith('/tickets')) return json({ tickets, total: tickets.length });
      return json({ message: `Unexpected ${path}` }, 500);
    }),
  );
  return calls;
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('access_token', 'token');
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('SessionScreen tickets', () => {
  it('shows each ticket as a row with its place, department, and assignee', async () => {
    const calls = serve();
    render(<SessionScreen role="REPORTER" onUnauthorized={vi.fn()} />);

    expect(await screen.findByRole('heading', { name: 'All tickets' })).toBeInTheDocument();
    expect(screen.getByText('Open tickets need a technician first.')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search by title' })).toBeInTheDocument();
    for (const name of ['All', 'Open', 'Assigned', 'In progress', 'Resolved', 'Closed']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(screen.queryByRole('button', { name: 'Rejected' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');

    const row = screen.getByRole('link', { name: leak.title }).closest('li');
    if (!(row instanceof HTMLElement)) throw new Error('No row');
    expect(row).toHaveTextContent('#12 · Level 2 pantry · Facilities · Not assigned');
    expect(row).toHaveTextContent('Open');
    expect(row).toHaveTextContent('High');

    const working = screen.getByRole('link', { name: aircond.title }).closest('li');
    if (!(working instanceof HTMLElement)) throw new Error('No row');
    expect(working).toHaveTextContent(
      '#13 · Meeting Room 3 · Facilities · Taylor Technician',
    );
    expect(working).toHaveTextContent('In progress');
    expect(working).not.toHaveTextContent('Medium');
    expect(calls.some((path) => path.startsWith('/tickets/counts'))).toBe(false);
    expect(calls.some((path) => path.startsWith('/departments'))).toBe(false);
  });

  it('filters by a status chip and returns to every status from All', async () => {
    const calls = serve();
    const user = userEvent.setup();
    render(<SessionScreen role="TECHNICIAN" onUnauthorized={vi.fn()} />);

    await user.click(await screen.findByRole('button', { name: 'Open' }));
    expect(calls.some((path) => path.includes('status=OPEN'))).toBe(true);
    expect(screen.getByRole('button', { name: 'Open' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(calls.at(-1)).toContain('status=OPEN');

    await user.click(screen.getByRole('button', { name: 'All' }));
    expect(calls.at(-1)).not.toContain('status=');
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('searches by title', async () => {
    const calls = serve();
    const user = userEvent.setup();
    render(<SessionScreen role="ADMIN" onUnauthorized={vi.fn()} />);

    await user.type(await screen.findByRole('searchbox', { name: 'Search by title' }), 'leak');
    expect(calls.some((path) => path.includes('search=leak'))).toBe(true);
  });

  it('invites a reporter to file a ticket when the list is empty', async () => {
    serve([]);
    render(<SessionScreen role="REPORTER" onUnauthorized={vi.fn()} />);

    expect(await screen.findByText('No tickets in this view.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'File a ticket' })).toHaveAttribute(
      'href',
      '/tickets/new',
    );
  });

  it('does not offer filing when a technician has no tickets', async () => {
    serve([]);
    render(<SessionScreen role="TECHNICIAN" onUnauthorized={vi.fn()} />);

    expect(await screen.findByText('No tickets in this view.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'File a ticket' })).not.toBeInTheDocument();
  });

  it('says the filter is empty when a chosen status has no tickets', async () => {
    serve([]);
    const user = userEvent.setup();
    render(<SessionScreen role="ADMIN" onUnauthorized={vi.fn()} />);

    expect(await screen.findByText('No tickets in this view.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByText('This filter is empty.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'File a ticket' })).not.toBeInTheDocument();
  });
});
