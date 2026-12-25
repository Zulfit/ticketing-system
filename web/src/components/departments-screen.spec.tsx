import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DepartmentsScreen } from './departments-screen';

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

const reporter = {
  id: 1,
  name: 'Riley Reporter',
  email: 'reporter@example.com',
  role: 'REPORTER',
  department: null,
};

const facilities = { id: 1, name: 'Facilities' };
const informationTechnology = { id: 2, name: 'IT' };
const electrical = { id: 3, name: 'Electrical' };

const taylor = {
  id: 4,
  name: 'Taylor Technician',
  email: 'technician@example.com',
  role: 'TECHNICIAN',
  department: facilities,
};

type Call = { method: string; path: string; body: unknown };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function serve(options: {
  user: typeof admin;
  deleteStatus?: number;
  deleteMessage?: string;
}) {
  const calls: Call[] = [];
  let departments = [facilities, informationTechnology, electrical];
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
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
      calls.push({ method, path, body });
      if (authorization !== 'Bearer token') {
        return json({ message: 'Unauthorized' }, 401);
      }
      if (path === '/auth/me') return json(options.user);
      if (path === '/departments' && method === 'GET') return json(departments);
      if (path.startsWith('/users?')) return json([taylor]);
      if (method === 'DELETE' && path.startsWith('/departments/')) {
        if (options.deleteStatus) {
          return json({ message: options.deleteMessage }, options.deleteStatus);
        }
        const id = Number(path.slice('/departments/'.length));
        departments = departments.filter((department) => department.id !== id);
        return new Response(null, { status: 204 });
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

describe('DepartmentsScreen', () => {
  it('places a technician in another department when an admin deletes one', async () => {
    const calls = serve({ user: admin });
    const user = userEvent.setup();
    render(<DepartmentsScreen />);

    expect(await screen.findByRole('link', { name: 'Users' })).toHaveAttribute('href', '/users');
    await user.click(screen.getByRole('button', { name: 'Delete Facilities' }));
    await user.selectOptions(
      await screen.findByRole('combobox', {
        name: 'New department or role for Taylor Technician',
      }),
      'department:2',
    );
    await user.click(screen.getByRole('button', { name: 'Delete department' }));
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));

    expect(
      await screen.findByRole('textbox', { name: 'Rename IT' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('textbox', { name: 'Rename Facilities' }),
    ).not.toBeInTheDocument();
    expect(calls).toContainEqual({
      method: 'DELETE',
      path: '/departments/1',
      body: {
        technicians: [{ userId: 4, role: 'TECHNICIAN', departmentId: 2 }],
      },
    });
  });

  it('gives a technician another role when an admin deletes a department', async () => {
    const calls = serve({ user: admin });
    const user = userEvent.setup();
    render(<DepartmentsScreen />);

    await user.click(await screen.findByRole('button', { name: 'Delete Facilities' }));
    await user.selectOptions(
      await screen.findByRole('combobox', {
        name: 'New department or role for Taylor Technician',
      }),
      'REPORTER',
    );
    await user.click(screen.getByRole('button', { name: 'Delete department' }));
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));

    await waitFor(() => {
      expect(
        screen.queryByRole('textbox', { name: 'Rename Facilities' }),
      ).not.toBeInTheDocument();
    });
    expect(calls).toContainEqual({
      method: 'DELETE',
      path: '/departments/1',
      body: {
        technicians: [{ userId: 4, role: 'REPORTER' }],
      },
    });
  });

  it('shows the refusal when a ticket still points at the department', async () => {
    serve({
      user: admin,
      deleteStatus: 409,
      deleteMessage: 'A ticket still points at this department',
    });
    const user = userEvent.setup();
    render(<DepartmentsScreen />);

    await user.click(await screen.findByRole('button', { name: 'Delete Facilities' }));
    await user.selectOptions(
      await screen.findByRole('combobox', {
        name: 'New department or role for Taylor Technician',
      }),
      'department:2',
    );
    await user.click(screen.getByRole('button', { name: 'Delete department' }));
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));

    expect(
      await screen.findByText('A ticket still points at this department'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('textbox', { name: 'Rename Facilities' }),
    ).toBeInTheDocument();
  });

  it('does not offer delete to a reporter', async () => {
    serve({ user: reporter });
    render(<DepartmentsScreen />);

    expect(await screen.findByText('Facilities')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete Facilities' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();
  });
});
