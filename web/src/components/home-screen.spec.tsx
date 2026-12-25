import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HomeScreen } from './home-screen';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    onClick,
    ...props
  }: {
    href: string;
    children?: ReactNode;
    onClick?: () => void;
  }) => createElement('a', { href, onClick, ...props }, children),
}));

const apiOrigin = 'http://localhost:3001/api';

const reporter = {
  id: 1,
  name: 'Riley Reporter',
  email: 'reporter@example.com',
  role: 'REPORTER',
  department: null,
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function serve() {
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
      const method = init?.method ?? 'GET';
      if (method === 'POST' && path === '/auth/login') {
        return json({ access_token: 'token' });
      }
      const authorization = new Headers(init?.headers).get('Authorization');
      if (authorization !== 'Bearer token') return json({ message: 'Unauthorized' }, 401);
      if (path === '/auth/me') return json(reporter);
      if (path === '/departments') return json([{ id: 1, name: 'Facilities' }]);
      if (path === '/tickets/counts') {
        return json({
          OPEN: 1,
          ASSIGNED: 0,
          IN_PROGRESS: 0,
          RESOLVED: 0,
          CLOSED: 0,
          REJECTED: 0,
        });
      }
      if (path.startsWith('/tickets')) {
        return json({
          tickets: [
            {
              id: 1,
              title: 'Leaking pipe under the pantry sink',
              status: 'OPEN',
              priority: 'HIGH',
              location: 'Level 2 pantry',
              department: { id: 1, name: 'Facilities' },
              creator: { id: 1, name: 'Riley Reporter' },
              assignee: null,
              updatedAt: new Date().toISOString(),
            },
          ],
          total: 1,
        });
      }
      return json({ message: `Unexpected ${method} ${path}` }, 500);
    }),
  );
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('HomeScreen', () => {
  it('keeps sign-in outside the shell', async () => {
    render(<HomeScreen />);

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Tickets' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
  });

  it('opens the ticket list inside the shell after sign-in and returns to sign-in on sign out', async () => {
    serve();
    const user = userEvent.setup();
    render(<HomeScreen />);

    await user.type(await screen.findByRole('textbox', { name: 'Email' }), reporter.email);
    await user.type(screen.getByLabelText('Password'), 'password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'All tickets' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tickets' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'File a ticket' })).toHaveAttribute(
      'href',
      '/tickets/new',
    );
    const ticket = screen.getByRole('link', { name: 'Leaking pipe under the pantry sink' });
    expect(ticket.closest('li')).toHaveTextContent('Open');
    expect(screen.queryByRole('heading', { name: 'Sign in' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(localStorage.getItem('access_token')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Tickets' })).not.toBeInTheDocument();
  });
});
