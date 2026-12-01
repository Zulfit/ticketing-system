import { cleanup, render, screen, within } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SummaryScreen } from './summary-screen';

const { router } = vi.hoisted(() => {
  return { router: { replace: vi.fn() } };
});

vi.mock('next/navigation', () => ({
  useRouter: () => router,
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    className,
  }: {
    href: string;
    children?: ReactNode;
    className?: string;
  }) => createElement('a', { href, className }, children),
}));

const apiOrigin = 'http://localhost:3001/api';

const admin = {
  id: 3,
  name: 'Avery Admin',
  email: 'admin@example.com',
  role: 'ADMIN',
  department: null,
};

type Summary = {
  byStatus: Record<string, number>;
  byPriority: Record<string, number>;
  averageResolutionMs: number | null;
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function serve(summary: Summary) {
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
      const authorization = new Headers(init?.headers).get('Authorization');
      if (authorization !== 'Bearer token') {
        return json({ message: 'Unauthorized' }, 401);
      }
      if (path === '/auth/me') return json(admin);
      if (path === '/dashboard/summary') return json(summary);
      return json({ message: `Unexpected ${path}` }, 500);
    }),
  );
}

function expectRow(heading: string, label: string, count: string) {
  const title = screen.getByRole('heading', { name: heading });
  const group = title.parentElement;
  if (!(group instanceof HTMLElement)) {
    throw new Error(`No ${heading} group`);
  }
  const row = within(group).getByText(label).closest('li');
  if (!(row instanceof HTMLElement)) {
    throw new Error(`No ${label} row`);
  }
  expect(within(row).getByText(count)).toBeInTheDocument();
}

beforeEach(() => {
  localStorage.setItem('access_token', 'token');
  router.replace.mockReset();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('SummaryScreen', () => {
  it('shows the counts and the average in hours and minutes', async () => {
    serve({
      byStatus: {
        OPEN: 2,
        ASSIGNED: 0,
        IN_PROGRESS: 1,
        RESOLVED: 3,
        CLOSED: 0,
        REJECTED: 4,
      },
      byPriority: {
        LOW: 1,
        MEDIUM: 4,
        HIGH: 0,
        URGENT: 5,
      },
      averageResolutionMs: 8_100_000,
    });

    render(<SummaryScreen />);

    expect(
      await screen.findByRole('heading', { name: 'Status' }),
    ).toBeInTheDocument();
    expectRow('Status', 'Open', '2');
    expectRow('Status', 'Assigned', '0');
    expectRow('Status', 'In progress', '1');
    expectRow('Status', 'Resolved', '3');
    expectRow('Status', 'Closed', '0');
    expectRow('Status', 'Rejected', '4');
    expectRow('Priority', 'Low', '1');
    expectRow('Priority', 'Medium', '4');
    expectRow('Priority', 'High', '0');
    expectRow('Priority', 'Urgent', '5');
    expect(
      screen.getByText('Average time to resolution: 2 hours 15 minutes'),
    ).toBeInTheDocument();
  });

  it('says no ticket has been resolved when the average is empty', async () => {
    serve({
      byStatus: {
        OPEN: 0,
        ASSIGNED: 0,
        IN_PROGRESS: 0,
        RESOLVED: 0,
        CLOSED: 0,
        REJECTED: 0,
      },
      byPriority: {
        LOW: 0,
        MEDIUM: 0,
        HIGH: 0,
        URGENT: 0,
      },
      averageResolutionMs: null,
    });

    render(<SummaryScreen />);

    expect(
      await screen.findByText(
        'Average time to resolution: No ticket has been resolved',
      ),
    ).toBeInTheDocument();
    expectRow('Status', 'Open', '0');
    expectRow('Status', 'Assigned', '0');
    expectRow('Status', 'In progress', '0');
    expectRow('Status', 'Resolved', '0');
    expectRow('Status', 'Closed', '0');
    expectRow('Status', 'Rejected', '0');
    expectRow('Priority', 'Low', '0');
    expectRow('Priority', 'Medium', '0');
    expectRow('Priority', 'High', '0');
    expectRow('Priority', 'Urgent', '0');
  });
});
