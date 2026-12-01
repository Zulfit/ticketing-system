import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UsersScreen } from './users-screen';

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

const reporter = {
  id: 1,
  name: 'Riley Reporter',
  email: 'reporter@example.com',
  role: 'REPORTER' as const,
  department: null,
};

const technician = {
  id: 2,
  name: 'Taylor Technician',
  email: 'technician@example.com',
  role: 'TECHNICIAN' as const,
  department: { id: 4, name: 'Facilities' },
};

const admin = {
  id: 3,
  name: 'Avery Admin',
  email: 'admin@example.com',
  role: 'ADMIN' as const,
  department: null,
};

const departments = [
  { id: 4, name: 'Facilities' },
  { id: 5, name: 'IT' },
];

type Call = { method: string; path: string; body: unknown };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function serve(me: typeof admin | typeof reporter, directory = [reporter, technician, admin]) {
  const calls: Call[] = [];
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
      const authorization = new Headers(init?.headers).get('Authorization');
      if (authorization !== 'Bearer token') {
        return json({ message: 'Unauthorized' }, 401);
      }
      let body: unknown;
      if (typeof init?.body === 'string') body = JSON.parse(init.body);
      calls.push({ method, path, body });
      if (path === '/auth/me') return json(me);
      if (path === '/users' && method === 'GET') return json(directory);
      if (path === '/departments') return json(departments);
      if (path === '/users/1' && method === 'PATCH') {
        return json({ ...reporter, ...(body as object) });
      }
      if (path === '/users/2' && method === 'PATCH') {
        return json({ ...technician, role: 'REPORTER', department: null });
      }
      return json({ message: `Unexpected ${method} ${path}` }, 500);
    }),
  );
  return calls;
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

describe('UsersScreen', () => {
  it('shows each user to an admin', async () => {
    serve(admin);

    render(<UsersScreen />);

    expect(await screen.findByRole('heading', { name: 'Users' })).toBeInTheDocument();
    expect(screen.getByText('Riley Reporter')).toBeInTheDocument();
    expect(screen.getByText('Taylor Technician')).toBeInTheDocument();
    expect(screen.getByText('reporter@example.com')).toBeInTheDocument();
  });

  it('asks for a department when the draft role is technician, then saves that department', async () => {
    const calls = serve(admin);
    const user = userEvent.setup();

    render(<UsersScreen />);

    const role = await screen.findByRole('combobox', {
      name: 'Role for Riley Reporter',
    });
    expect(
      screen.queryByRole('combobox', { name: 'Department for Riley Reporter' }),
    ).not.toBeInTheDocument();

    await user.selectOptions(role, 'TECHNICIAN');
    const department = screen.getByRole('combobox', {
      name: 'Department for Riley Reporter',
    });
    await user.selectOptions(department, 'Facilities');
    await user.click(screen.getByRole('button', { name: 'Save Riley Reporter' }));

    const saved = calls.find((call) => call.method === 'PATCH');
    expect(saved).toEqual({
      method: 'PATCH',
      path: '/users/1',
      body: { role: 'TECHNICIAN', departmentId: 4 },
    });
  });

  it('clears the department when saving a reporter', async () => {
    const calls = serve(admin);
    const user = userEvent.setup();

    render(<UsersScreen />);

    const role = await screen.findByRole('combobox', {
      name: 'Role for Taylor Technician',
    });
    expect(
      screen.getByRole('combobox', { name: 'Department for Taylor Technician' }),
    ).toBeInTheDocument();

    await user.selectOptions(role, 'REPORTER');
    expect(
      screen.queryByRole('combobox', { name: 'Department for Taylor Technician' }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save Taylor Technician' }));

    const saved = calls.find((call) => call.method === 'PATCH');
    expect(saved).toEqual({
      method: 'PATCH',
      path: '/users/2',
      body: { role: 'REPORTER', departmentId: null },
    });
  });

  it('shows no editor to a reporter', async () => {
    const calls = serve(reporter);

    render(<UsersScreen />);

    expect(
      await screen.findByText("Only an admin can change a user's role."),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Save/ })).not.toBeInTheDocument();
    expect(calls.some((call) => call.path === '/users')).toBe(false);
  });
});
