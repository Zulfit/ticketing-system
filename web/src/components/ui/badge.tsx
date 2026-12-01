import type { ReactNode } from 'react';
import type { Priority, TicketStatus } from '@/lib/api';
import { priorityLabel, statusLabel } from '@/lib/labels';
import { cn } from './cn';

const toneClass = {
  open: 'bg-status-open-surface text-status-open',
  assigned: 'bg-status-assigned-surface text-status-assigned',
  'in-progress': 'bg-status-in-progress-surface text-status-in-progress',
  resolved: 'bg-status-resolved-surface text-status-resolved',
  closed: 'bg-status-closed-surface text-status-closed',
  rejected: 'bg-status-rejected-surface text-status-rejected',
  low: 'bg-priority-low-surface text-priority-low',
  medium: 'bg-priority-medium-surface text-priority-medium',
  high: 'bg-priority-high-surface text-priority-high',
  urgent: 'bg-priority-urgent-surface text-priority-urgent',
  neutral: 'bg-surface-muted text-foreground',
} as const;

export type BadgeTone = keyof typeof toneClass;

const statusTone: Record<TicketStatus, BadgeTone> = {
  OPEN: 'open',
  ASSIGNED: 'assigned',
  IN_PROGRESS: 'in-progress',
  RESOLVED: 'resolved',
  CLOSED: 'closed',
  REJECTED: 'rejected',
};

const priorityTone: Record<Priority, BadgeTone> = {
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
  URGENT: 'urgent',
};

export function Badge({
  tone = 'neutral',
  children,
}: {
  tone?: BadgeTone;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium',
        toneClass[tone],
      )}
    >
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: TicketStatus }) {
  return <Badge tone={statusTone[status]}>{statusLabel(status)}</Badge>;
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  return <Badge tone={priorityTone[priority]}>{priorityLabel(priority)}</Badge>;
}
