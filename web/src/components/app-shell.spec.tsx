import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CurrentUser } from '@/lib/api';
import { AppShell } from './app-shell';

const { pathname, replace } = vi.hoisted(() => {
  return { pathname: { current: '/' }, replace: vi.fn() };
});

vi.mock('next/navigation', () => ({
  usePathname: () => pathname.current,
  useRouter: () => ({ replace, push: vi.fn() }),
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

const reporter: CurrentUser = {
  id: 1,
  name: 'Riley Reporter',
  email: 'reporter@example.com',
  role: 'REPORTER',
  department: null,
};

const technician: CurrentUser = {
  id: 2,
  name: 'Taylor Technician',
  email: 'technician@example.com',
  role: 'TECHNICIAN',
  department: { id: 1, name: 'Facilities' },
};

const admin: CurrentUser = {
  id: 3,
  name: 'Avery Admin',
  email: 'admin@example.com',
  role: 'ADMIN',
  department: null,
};

function installMatchMedia(matches: boolean) {
  window.matchMedia = (query: string) =>
    ({
      matches,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }) as MediaQueryList;
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  pathname.current = '/';
  replace.mockReset();
  Reflect.deleteProperty(window, 'matchMedia');
});

describe('AppShell', () => {
  it('shows My Work, filing, and departments to a reporter, and highlights the current page', () => {
    pathname.current = '/tickets/new';
    render(
      <AppShell user={reporter}>
        <p>File form</p>
      </AppShell>,
    );

    expect(screen.getByRole('link', { name: 'My Work' })).not.toHaveAttribute('aria-current');
    const fileLinks = screen.getAllByRole('link', { name: 'File a ticket' });
    expect(fileLinks).toHaveLength(2);
    expect(fileLinks.some((link) => link.getAttribute('aria-current') === 'page')).toBe(true);
    expect(screen.getByRole('link', { name: 'Departments' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Summary' })).not.toBeInTheDocument();
    expect(screen.getByText('Riley Reporter · Reporter')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    expect(screen.getByText('File form')).toBeInTheDocument();
  });

  it('highlights My Work on a ticket', () => {
    pathname.current = '/tickets/12';
    render(
      <AppShell user={reporter}>
        <p>Ticket</p>
      </AppShell>,
    );

    expect(screen.getByRole('link', { name: 'My Work' })).toHaveAttribute('aria-current', 'page');
  });

  it('hides filing from a technician and keeps departments', () => {
    render(
      <AppShell user={technician}>
        <p>Work</p>
      </AppShell>,
    );

    expect(screen.getByRole('link', { name: 'My Work' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Departments' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'File a ticket' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Summary' })).not.toBeInTheDocument();
    expect(screen.getByText('Taylor Technician · Technician')).toBeInTheDocument();
  });

  it('shows users and summary to an admin, and not filing', () => {
    pathname.current = '/summary';
    render(
      <AppShell user={admin}>
        <p>Counts</p>
      </AppShell>,
    );

    expect(screen.getByRole('link', { name: 'My Work' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Departments' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Users' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Summary' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('link', { name: 'File a ticket' })).not.toBeInTheDocument();
    expect(screen.getByText('Avery Admin · Admin')).toBeInTheDocument();
  });

  it('opens the sidebar as a menu on a narrow screen and closes it from a link', async () => {
    installMatchMedia(true);
    const user = userEvent.setup();
    render(
      <AppShell user={reporter}>
        <p>Work</p>
      </AppShell>,
    );

    expect(await screen.findByRole('button', { name: 'Menu' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.queryByRole('link', { name: 'My Work' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'File a ticket' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Menu' }));

    expect(screen.getByRole('button', { name: 'Menu' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'My Work' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Departments' })).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'My Work' }));

    expect(screen.getByRole('button', { name: 'Menu' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: 'My Work' })).not.toBeInTheDocument();
  });

  it('signs out and leaves the shell', async () => {
    localStorage.setItem('access_token', 'token');
    const onSignOut = vi.fn();
    const user = userEvent.setup();
    render(
      <AppShell user={admin} onSignOut={onSignOut}>
        <p>Counts</p>
      </AppShell>,
    );

    await user.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(localStorage.getItem('access_token')).toBeNull();
    expect(onSignOut).toHaveBeenCalledOnce();
    expect(replace).not.toHaveBeenCalled();
  });
});
