import { cleanup, render, screen, within } from '@testing-library/react';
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

const updatedAt = new Date(Date.now() - (5 * 60 + 10) * 1000).toISOString();

const leak = {
  id: 12,
  title: 'Leaking pipe under the pantry sink',
  status: 'OPEN',
  priority: 'HIGH',
  department: { id: 1, name: 'Facilities' },
  creator: { id: 1, name: 'Riley Reporter' },
  assignee: null,
  updatedAt,
};

const aircond = {
  id: 13,
  title: 'Aircond not cooling in Meeting Room 3',
  status: 'IN_PROGRESS',
  priority: 'MEDIUM',
  department: { id: 1, name: 'Facilities' },
  creator: { id: 1, name: 'Riley Reporter' },
  assignee: { id: 2, name: 'Taylor Technician' },
  updatedAt,
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const counts = {
  OPEN: 1,
  ASSIGNED: 0,
  IN_PROGRESS: 1,
  RESOLVED: 2,
  CLOSED: 0,
  REJECTED: 3,
};

function serve(tickets = [leak, aircond], options?: { delayCounts?: boolean }) {
  const calls: string[] = [];
  let releaseCounts: (response: Response) => void = () => undefined;
  const countsGate = new Promise<Response>((resolve) => {
    releaseCounts = resolve;
  });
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
      if (path === '/departments') return json([{ id: 1, name: 'Facilities' }]);
      if (path === '/tickets/counts') {
        if (options?.delayCounts) return countsGate;
        return json(counts);
      }
      if (path.startsWith('/tickets')) return json({ tickets, total: tickets.length });
      return json({ message: `Unexpected ${path}` }, 500);
    }),
  );
  return {
    calls,
    releaseCounts: () => releaseCounts(json(counts)),
  };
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
  it('shows each ticket as a card with its people, badges, and updated time', async () => {
    serve();
    render(<SessionScreen role="REPORTER" onUnauthorized={vi.fn()} />);

    const card = (await screen.findByRole('link', { name: leak.title })).closest('li');
    if (!(card instanceof HTMLElement)) throw new Error('No card');
    expect(within(card).getByText('#12')).toBeInTheDocument();
    expect(within(card).getByText('Open')).toBeInTheDocument();
    expect(within(card).getByText('High')).toBeInTheDocument();
    expect(within(card).getByText('Facilities')).toBeInTheDocument();
    expect(within(card).getByText('Riley Reporter')).toBeInTheDocument();
    expect(within(card).getByText('No assignee')).toBeInTheDocument();
    expect(within(card).getByText('updated 5 min ago')).toBeInTheDocument();

    const working = screen.getByRole('link', { name: aircond.title }).closest('li');
    if (!(working instanceof HTMLElement)) throw new Error('No card');
    expect(within(working).getByText('In progress')).toBeInTheDocument();
    expect(within(working).getByText('Taylor Technician')).toBeInTheDocument();
  });

  it('switches to a table and remembers that choice', async () => {
    serve();
    const user = userEvent.setup();
    const view = render(<SessionScreen role="ADMIN" onUnauthorized={vi.fn()} />);

    await user.click(await screen.findByRole('button', { name: 'Table' }));

    const table = screen.getByRole('table');
    expect(within(table).getByRole('link', { name: leak.title })).toBeInTheDocument();
    expect(within(table).getByText('#12')).toBeInTheDocument();
    expect(within(table).getByText('Open')).toBeInTheDocument();
    expect(within(table).getByText('High')).toBeInTheDocument();
    expect(within(table).getByText('No assignee')).toBeInTheDocument();
    expect(within(table).getByText('Taylor Technician')).toBeInTheDocument();
    expect(within(table).getAllByText('updated 5 min ago')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'true');
    expect(localStorage.getItem('ticket-view')).toBe('table');

    view.unmount();
    render(<SessionScreen role="ADMIN" onUnauthorized={vi.fn()} />);
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('invites a reporter to file a ticket when the view is empty', async () => {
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

  it('filters the list from a reporter tile and clears it again', async () => {
    const { calls } = serve();
    const user = userEvent.setup();
    render(<SessionScreen role="REPORTER" onUnauthorized={vi.fn()} />);

    expect(await screen.findByRole('button', { name: '1 Open' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '0 Assigned' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1 In progress' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '2 Resolved' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '3 Rejected' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '1 Open' }));
    expect(calls.some((path) => path.includes('status=OPEN'))).toBe(true);
    expect(screen.getByRole('button', { name: '1 Open' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: '1 Open' }));
    expect(calls.at(-1)).not.toContain('status=');
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows a technician the work assigned to them, including zeros', async () => {
    serve();
    render(<SessionScreen role="TECHNICIAN" onUnauthorized={vi.fn()} />);

    expect(await screen.findByRole('button', { name: '0 Assigned' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1 In progress' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '2 Resolved' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Open/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Rejected/ })).not.toBeInTheDocument();
  });

  it('shows an admin the tickets that need them and keeps Summary out of the tiles', async () => {
    serve();
    render(<SessionScreen role="ADMIN" onUnauthorized={vi.fn()} />);

    expect(await screen.findByRole('button', { name: '1 Open' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '0 Assigned' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Rejected/ })).not.toBeInTheDocument();
  });

  it('says the filter is empty when a chosen status has no tickets', async () => {
    serve([]);
    const user = userEvent.setup();
    render(<SessionScreen role="ADMIN" onUnauthorized={vi.fn()} />);

    expect(await screen.findByText('No tickets in this view.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '1 Open' }));
    expect(screen.getByText('This filter is empty.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'File a ticket' })).not.toBeInTheDocument();
  });

  it('shows a loading state until the counts arrive', async () => {
    const { releaseCounts } = serve([leak], { delayCounts: true });
    render(<SessionScreen role="REPORTER" onUnauthorized={vi.fn()} />);

    expect(await screen.findByRole('status', { name: 'Loading counts' })).toBeInTheDocument();
    releaseCounts();
    expect(await screen.findByRole('button', { name: '1 Open' })).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Loading counts' })).not.toBeInTheDocument();
  });
});
