'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/components/ui/cn';
import { ApiError, api, clearToken, CurrentUser, getToken, roleLabel } from '@/lib/api';

type NavIconName = 'work' | 'departments' | 'summary';

type NavItem = {
  href: string;
  label: string;
  icon: NavIconName;
};

const navIconPaths: Record<NavIconName, string> = {
  work: 'M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1v-9.5Z',
  departments: 'M4 20V9l8-5 8 5v11H4Zm5-6h2v2H9v-2Zm4 0h2v2h-2v-2Z',
  summary: 'M5 19V10M12 19V5M19 19v-7',
};

const navItems: NavItem[] = [
  { href: '/', label: 'Tickets', icon: 'work' },
  { href: '/summary', label: 'Summary', icon: 'summary' },
  { href: '/departments', label: 'Departments', icon: 'departments' },
];

function isCurrentPath(href: string, pathname: string) {
  if (href === '/') {
    return pathname === '/' || /^\/tickets\/(?!new$)[^/]+$/.test(pathname);
  }
  return pathname === href;
}

function useNarrowScreen() {
  const [narrow, setNarrow] = useState(false);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(max-width: 767px)');
    const onChange = () => setNarrow(query.matches);
    onChange();
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  return narrow;
}

function NavIcon({ name }: { name: NavIconName }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="h-5 w-5 shrink-0 fill-none stroke-current"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={navIconPaths[name]} />
    </svg>
  );
}

export function AppShell({
  children,
  user: providedUser,
  onSignOut,
}: {
  children: ReactNode;
  user?: CurrentUser;
  onSignOut?: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const narrow = useNarrowScreen();
  const [menuOpen, setMenuOpen] = useState(false);
  const [user, setUser] = useState<CurrentUser | null>(providedUser ?? null);
  const [ready, setReady] = useState(providedUser !== undefined);

  useEffect(() => {
    if (providedUser) return;
    if (!getToken()) {
      router.replace('/');
      return;
    }

    let ignore = false;
    api<CurrentUser>('/auth/me')
      .then((current) => {
        if (ignore) return;
        setUser(current);
        setReady(true);
      })
      .catch((caught) => {
        if (ignore) return;
        if (caught instanceof ApiError && caught.status === 401) clearToken();
        router.replace('/');
      });

    return () => {
      ignore = true;
    };
  }, [providedUser, router]);

  function signOut() {
    clearToken();
    setMenuOpen(false);
    if (onSignOut) {
      onSignOut();
      return;
    }
    router.replace('/');
  }

  if (!ready || !user) {
    return <p className="p-6 text-sm text-muted">Loading…</p>;
  }

  const navigation = (
    <PrimaryNav items={navItems} pathname={pathname} onNavigate={() => setMenuOpen(false)} />
  );
  const sidebar = (
    <>
      <div className="px-4 pt-5 pb-2">
        <Link href="/" className="text-sm font-semibold tracking-tight">
          Maintenance tickets
        </Link>
      </div>
      {navigation}
      <div className="mt-auto border-t border-border p-3">
        <p className="px-3 text-sm font-medium">{user.name}</p>
        <p className="px-3 pb-3 text-sm text-muted">{roleLabel(user.role)}</p>
        <Button type="button" variant="secondary" onClick={signOut} className="w-full">
          Sign out
        </Button>
      </div>
    </>
  );

  return (
    <div className="flex min-h-full w-full flex-1 bg-background">
      {narrow ? null : (
        <aside className="flex w-60 shrink-0 flex-col border-r border-border bg-surface">
          {sidebar}
        </aside>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        {narrow ? (
          <header className="z-40 border-b border-border bg-surface">
            <div className="flex items-center gap-3 px-4 py-3">
              <Button
                type="button"
                variant="secondary"
                aria-expanded={menuOpen}
                aria-controls="app-nav"
                onClick={() => setMenuOpen((open) => !open)}
              >
                Menu
              </Button>
              <Link href="/" className="text-sm font-semibold tracking-tight">
                Maintenance tickets
              </Link>
            </div>
          </header>
        ) : null}
        <div className="relative flex min-h-0 flex-1 flex-col">
          {narrow && menuOpen ? (
            <>
              <button
                type="button"
                aria-label="Close menu"
                className="absolute inset-0 z-20 bg-foreground/40"
                onClick={() => setMenuOpen(false)}
              />
              <aside
                id="app-nav"
                className="absolute inset-y-0 left-0 z-30 flex w-60 flex-col border-r border-border bg-surface"
              >
                {sidebar}
              </aside>
            </>
          ) : null}
          <main className="flex-1 px-4 py-6 sm:px-6">{children}</main>
        </div>
      </div>
    </div>
  );
}

function PrimaryNav({
  items,
  pathname,
  onNavigate,
}: {
  items: NavItem[];
  pathname: string;
  onNavigate: () => void;
}) {
  return (
    <nav aria-label="Primary" className="flex flex-col gap-1 p-3">
      {items.map((item) => {
        const current = isCurrentPath(item.href, pathname);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={current ? 'page' : undefined}
            onClick={onNavigate}
            className={cn(
              'flex items-center gap-3 rounded-lg px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
              current
                ? 'bg-surface-muted font-medium text-foreground'
                : 'text-muted hover:bg-surface-muted hover:text-foreground',
            )}
          >
            <NavIcon name={item.icon} />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
