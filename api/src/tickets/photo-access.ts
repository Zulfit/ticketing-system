import { Role, TicketStatus } from '../generated/prisma/client.js';

const addable = new Set<TicketStatus>([
  TicketStatus.ASSIGNED,
  TicketStatus.IN_PROGRESS,
  TicketStatus.RESOLVED,
]);

export function canAdd(
  ticket: { status: TicketStatus; assigneeId: number | null },
  actor: { userId: number },
): boolean {
  return actor.userId === ticket.assigneeId && addable.has(ticket.status);
}

export function canRemove(actor: { role: Role }): boolean {
  return actor.role === Role.ADMIN;
}
