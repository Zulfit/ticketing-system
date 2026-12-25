'use client';

import Link from 'next/link';
import { StatusBadge } from '@/components/ui/badge';
import { cn } from '@/components/ui/cn';
import type { Priority, TicketStatus } from '@/lib/api';
import { priorityLabel } from '@/lib/labels';

export type ListedTicket = {
  id: number;
  title: string;
  status: TicketStatus;
  priority: Priority;
  location: string;
  department: { id: number; name: string };
  creator: { id: number; name: string };
  assignee: { id: number; name: string } | null;
};

const statusBar: Record<TicketStatus, string> = {
  OPEN: 'bg-status-open',
  ASSIGNED: 'bg-status-assigned',
  IN_PROGRESS: 'bg-status-in-progress',
  RESOLVED: 'bg-status-resolved',
  CLOSED: 'bg-status-closed',
  REJECTED: 'bg-status-rejected',
};

function calledOut(priority: Priority) {
  return priority === 'HIGH' || priority === 'URGENT';
}

export function TicketList({
  tickets,
  filtered = false,
}: {
  tickets: ListedTicket[];
  filtered?: boolean;
}) {
  if (tickets.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed border-border px-4 py-6">
        <p>{filtered ? 'This filter is empty.' : 'No tickets in this view.'}</p>
      </div>
    );
  }

  return (
    <ul className="overflow-hidden rounded-xl border border-border bg-surface">
      {tickets.map((ticket) => (
        <li key={ticket.id} className="flex border-t border-border first:border-t-0">
          <span aria-hidden="true" className={cn('w-1 shrink-0', statusBar[ticket.status])} />
          <div className="flex min-w-0 flex-1 items-start justify-between gap-3 px-4 py-4">
            <div className="flex min-w-0 flex-col gap-1">
              <Link href={`/tickets/${ticket.id}`} className="font-medium">
                {ticket.title}
              </Link>
              <p className="text-sm text-muted">
                #{ticket.id} · {ticket.location} · {ticket.department.name} ·{' '}
                {ticket.assignee?.name ?? 'Not assigned'}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <StatusBadge status={ticket.status} />
              {calledOut(ticket.priority) ? (
                <span className="text-sm font-medium text-danger">
                  {priorityLabel(ticket.priority)}
                </span>
              ) : null}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
