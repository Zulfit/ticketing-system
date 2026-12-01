'use client';

import Link from 'next/link';
import { useState } from 'react';
import { PriorityBadge, StatusBadge } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { Priority, Role, TicketStatus } from '@/lib/api';
import { updatedLabel } from '@/lib/updated-label';

export type ListedTicket = {
  id: number;
  title: string;
  status: TicketStatus;
  priority: Priority;
  department: { id: number; name: string };
  creator: { id: number; name: string };
  assignee: { id: number; name: string } | null;
  updatedAt: string;
};

export function TicketList({
  tickets,
  view,
  role,
  filtered = false,
  now,
}: {
  tickets: ListedTicket[];
  view: 'cards' | 'table';
  role: Role;
  filtered?: boolean;
  now?: number;
}) {
  const [renderedAt] = useState(() => Date.now());
  const clock = now ?? renderedAt;
  if (tickets.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed border-border px-4 py-6">
        <p>{filtered ? 'This filter is empty.' : 'No tickets in this view.'}</p>
        {!filtered && role === 'REPORTER' ? (
          <ButtonLink href="/tickets/new">File a ticket</ButtonLink>
        ) : null}
      </div>
    );
  }

  if (view === 'table') {
    return (
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[48rem] border-collapse text-left text-sm">
          <thead className="bg-surface-muted text-muted">
            <tr>
              {['Ticket', 'Title', 'Status', 'Priority', 'Department', 'Creator', 'Assignee', 'Updated'].map(
                (heading) => (
                  <th key={heading} scope="col" className="px-3 py-2 font-medium">
                    {heading}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {tickets.map((ticket) => (
              <tr key={ticket.id} className="border-t border-border bg-surface">
                <td className="px-3 py-3">#{ticket.id}</td>
                <td className="px-3 py-3">
                  <Link href={`/tickets/${ticket.id}`} className="font-medium">
                    {ticket.title}
                  </Link>
                </td>
                <td className="px-3 py-3">
                  <StatusBadge status={ticket.status} />
                </td>
                <td className="px-3 py-3">
                  <PriorityBadge priority={ticket.priority} />
                </td>
                <td className="px-3 py-3">{ticket.department.name}</td>
                <td className="px-3 py-3">{ticket.creator.name}</td>
                <td className="px-3 py-3">{ticket.assignee?.name ?? 'No assignee'}</td>
                <td className="px-3 py-3 text-muted">{updatedLabel(ticket.updatedAt, clock)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <ul className="flex flex-col gap-3">
      {tickets.map((ticket) => (
        <li key={ticket.id}>
          <Card className="flex flex-col gap-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex flex-col gap-1">
                <p className="text-xs text-muted">#{ticket.id}</p>
                <Link href={`/tickets/${ticket.id}`} className="font-medium">
                  {ticket.title}
                </Link>
              </div>
              <div className="flex flex-wrap gap-2">
                <StatusBadge status={ticket.status} />
                <PriorityBadge priority={ticket.priority} />
              </div>
            </div>
            <dl className="grid gap-2 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-muted">Department</dt>
                <dd>{ticket.department.name}</dd>
              </div>
              <div>
                <dt className="text-muted">Creator</dt>
                <dd>{ticket.creator.name}</dd>
              </div>
              <div>
                <dt className="text-muted">Assignee</dt>
                <dd>{ticket.assignee?.name ?? 'No assignee'}</dd>
              </div>
            </dl>
            <p className="text-sm text-muted">{updatedLabel(ticket.updatedAt, clock)}</p>
          </Card>
        </li>
      ))}
    </ul>
  );
}
