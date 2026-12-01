import { Priority, TicketStatus } from '../generated/prisma/client.js';

export type TicketClock = {
  status: TicketStatus;
  priority: Priority;
  createdAt: Date;
  resolvedAt: Date | null;
};

export type AdminSummary = {
  byStatus: Record<TicketStatus, number>;
  byPriority: Record<Priority, number>;
  averageResolutionMs: number | null;
};

export function summarize(tickets: readonly TicketClock[]): AdminSummary {
  const byStatus: Record<TicketStatus, number> = {
    OPEN: 0,
    ASSIGNED: 0,
    IN_PROGRESS: 0,
    RESOLVED: 0,
    CLOSED: 0,
    REJECTED: 0,
  };
  const byPriority: Record<Priority, number> = {
    LOW: 0,
    MEDIUM: 0,
    HIGH: 0,
    URGENT: 0,
  };
  let totalMs = 0;
  let resolvedCount = 0;

  for (const ticket of tickets) {
    byStatus[ticket.status] += 1;
    byPriority[ticket.priority] += 1;
    if (ticket.resolvedAt !== null) {
      totalMs += ticket.resolvedAt.getTime() - ticket.createdAt.getTime();
      resolvedCount += 1;
    }
  }

  return {
    byStatus,
    byPriority,
    averageResolutionMs:
      resolvedCount === 0 ? null : Math.round(totalMs / resolvedCount),
  };
}
