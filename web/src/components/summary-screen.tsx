'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  AdminSummary,
  ApiError,
  api,
  clearToken,
  CurrentUser,
  getToken,
  Priority,
  TicketStatus,
} from '@/lib/api';

const statuses: TicketStatus[] = [
  'OPEN',
  'ASSIGNED',
  'IN_PROGRESS',
  'RESOLVED',
  'CLOSED',
  'REJECTED',
];

const priorities: Priority[] = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];

const statusLabels: Record<TicketStatus, string> = {
  OPEN: 'Open',
  ASSIGNED: 'Assigned',
  IN_PROGRESS: 'In progress',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
  REJECTED: 'Rejected',
};

const priorityLabels: Record<Priority, string> = {
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  URGENT: 'Urgent',
};

function resolutionText(averageResolutionMs: number | null) {
  if (averageResolutionMs === null) return 'No ticket has been resolved';
  const minutesTotal = Math.max(0, Math.round(averageResolutionMs / 60_000));
  const hours = Math.floor(minutesTotal / 60);
  const minutes = minutesTotal % 60;
  const parts: string[] = [];
  if (hours > 0) parts.push(hours === 1 ? '1 hour' : `${hours} hours`);
  if (minutes > 0 || hours === 0) {
    parts.push(minutes === 1 ? '1 minute' : `${minutes} minutes`);
  }
  return parts.join(' ');
}

export function SummaryScreen() {
  const router = useRouter();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [summary, setSummary] = useState<AdminSummary | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!getToken()) {
      router.replace('/');
      return;
    }

    let ignore = false;
    api<CurrentUser>('/auth/me')
      .then(async (current) => {
        if (ignore) return;
        setUser(current);
        if (current.role !== 'ADMIN') {
          setReady(true);
          return;
        }
        const loaded = await api<AdminSummary>('/dashboard/summary');
        if (ignore) return;
        setSummary(loaded);
        setReady(true);
      })
      .catch((caught) => {
        if (ignore) return;
        if (caught instanceof ApiError && caught.status === 401) {
          clearToken();
          router.replace('/');
          return;
        }
        setError(
          caught instanceof Error ? caught.message : 'Could not load the summary',
        );
        setReady(true);
      });

    return () => {
      ignore = true;
    };
  }, [router]);

  if (!ready) {
    return <p className="text-sm text-zinc-600 dark:text-zinc-400">Loading…</p>;
  }

  return (
    <section className="flex w-full max-w-md flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Summary</h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          <Link href="/" className="font-medium text-foreground">
            Back
          </Link>
        </p>
      </div>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}

      {user && user.role !== 'ADMIN' ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Only an admin can see the summary.
        </p>
      ) : null}

      {summary ? (
        <>
          <div className="flex flex-col gap-2">
            <h2 className="text-sm font-medium">Status</h2>
            <ul className="flex flex-col gap-1">
              {statuses.map((status) => (
                <li key={status} className="flex justify-between text-sm">
                  <span>{statusLabels[status]}</span>
                  <span>{summary.byStatus[status]}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-col gap-2">
            <h2 className="text-sm font-medium">Priority</h2>
            <ul className="flex flex-col gap-1">
              {priorities.map((priority) => (
                <li key={priority} className="flex justify-between text-sm">
                  <span>{priorityLabels[priority]}</span>
                  <span>{summary.byPriority[priority]}</span>
                </li>
              ))}
            </ul>
          </div>
          <p className="text-sm">
            Average time to resolution: {resolutionText(summary.averageResolutionMs)}
          </p>
        </>
      ) : null}
    </section>
  );
}
