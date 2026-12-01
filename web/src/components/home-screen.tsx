'use client';

import { useEffect, useState } from 'react';
import { AppShell } from '@/components/app-shell';
import { SessionScreen } from '@/components/session-screen';
import { SignInForm } from '@/components/sign-in-form';
import { ApiError, api, clearToken, CurrentUser, getToken } from '@/lib/api';

function isUnauthorized(caught: unknown) {
  return caught instanceof ApiError && caught.status === 401;
}

export function HomeScreen() {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!getToken()) {
      // The server has no localStorage, so the signed-out screen waits until
      // after hydration. Setting ready here is the client half of that.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setReady(true);
      return;
    }

    let ignore = false;
    api<CurrentUser>('/auth/me')
      .then((current) => {
        if (!ignore) setUser(current);
      })
      .catch((caught) => {
        if (ignore) return;
        if (isUnauthorized(caught)) clearToken();
        setUser(null);
      })
      .finally(() => {
        if (!ignore) setReady(true);
      });

    return () => {
      ignore = true;
    };
  }, []);

  function leave() {
    clearToken();
    setUser(null);
  }

  if (!ready) {
    return <p className="p-6 text-sm text-muted">Loading…</p>;
  }

  if (!user) {
    return (
      <main className="flex flex-1 items-center justify-center px-6 py-16">
        <SignInForm
          onSignedIn={async () => {
            try {
              setUser(await api<CurrentUser>('/auth/me'));
            } catch (caught) {
              if (isUnauthorized(caught)) clearToken();
              setUser(null);
              throw caught;
            }
          }}
        />
      </main>
    );
  }

  return (
    <AppShell user={user} onSignOut={leave}>
      <SessionScreen role={user.role} onUnauthorized={leave} />
    </AppShell>
  );
}
