import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Role, TicketStatus } from '../generated/prisma/client.js';

export type TicketActor = {
  userId: number;
  role: Role;
};

export type TicketTransition = {
  status: TicketStatus;
  assigneeId: number | null;
  creatorId: number;
};

export type NextAction = {
  action:
    | 'start'
    | 'resolve'
    | 'close'
    | 'reopen'
    | 'reject'
    | 'return'
    | 'reassign'
    | 'move';
  status: TicketStatus;
};

export type Reassignment = {
  status: TicketStatus;
  assigneeId: number;
  resolvedAt: null;
};

export type StatusChange = {
  status: TicketStatus;
  resolvedAt?: Date | null;
};

type Step = {
  to: TicketStatus;
  action: NextAction['action'];
  refusal: string;
  resolvedAt?: 'set' | 'clear';
  allowed: (ticket: TicketTransition, actor: TicketActor) => boolean;
};

const assigneeOnly = (ticket: TicketTransition, actor: TicketActor) =>
  ticket.assigneeId === actor.userId;

const creatorOrAdmin = (ticket: TicketTransition, actor: TicketActor) =>
  actor.role === Role.ADMIN || ticket.creatorId === actor.userId;

const adminOnly = (_ticket: TicketTransition, actor: TicketActor) =>
  actor.role === Role.ADMIN;

const moveToDepartment: Step = {
  to: TicketStatus.ASSIGNED,
  action: 'move',
  refusal: 'Only an admin can move this ticket',
  resolvedAt: 'clear',
  allowed: adminOnly,
};

const moves: Partial<Record<TicketStatus, Step>> = {
  [TicketStatus.ASSIGNED]: moveToDepartment,
  [TicketStatus.IN_PROGRESS]: moveToDepartment,
  [TicketStatus.RESOLVED]: moveToDepartment,
};

const giveable = new Set<TicketStatus>([
  TicketStatus.ASSIGNED,
  TicketStatus.IN_PROGRESS,
  TicketStatus.RESOLVED,
]);

const steps: Partial<Record<TicketStatus, readonly Step[]>> = {
  [TicketStatus.OPEN]: [
    {
      to: TicketStatus.REJECTED,
      action: 'reject',
      refusal: 'Only an admin can reject this ticket',
      allowed: adminOnly,
    },
  ],
  [TicketStatus.ASSIGNED]: [
    {
      to: TicketStatus.IN_PROGRESS,
      action: 'start',
      refusal: 'Only the assignee can move this ticket',
      allowed: assigneeOnly,
    },
  ],
  [TicketStatus.IN_PROGRESS]: [
    {
      to: TicketStatus.RESOLVED,
      action: 'resolve',
      refusal: 'Only the assignee can move this ticket',
      resolvedAt: 'set',
      allowed: assigneeOnly,
    },
  ],
  [TicketStatus.RESOLVED]: [
    {
      to: TicketStatus.CLOSED,
      action: 'close',
      refusal: 'Only the creator or an admin can close this ticket',
      allowed: creatorOrAdmin,
    },
    {
      to: TicketStatus.IN_PROGRESS,
      action: 'reopen',
      refusal: 'Only the creator or an admin can reopen this ticket',
      resolvedAt: 'clear',
      allowed: creatorOrAdmin,
    },
  ],
  [TicketStatus.REJECTED]: [
    {
      to: TicketStatus.OPEN,
      action: 'return',
      refusal: 'Only the creator or an admin can send this ticket back to open',
      allowed: creatorOrAdmin,
    },
  ],
};

export function transitionToAssigned(from: TicketStatus): TicketStatus {
  if (from !== TicketStatus.OPEN) {
    throw new BadRequestException('Only an open ticket can be assigned');
  }
  return TicketStatus.ASSIGNED;
}

export function reassign(
  ticket: TicketTransition,
  actor: TicketActor,
  assigneeId: number,
): Reassignment {
  if (actor.role !== Role.ADMIN) {
    throw new ForbiddenException(
      'Only an admin can give this ticket to another technician',
    );
  }
  if (!giveable.has(ticket.status)) {
    throw new BadRequestException(
      'A closed or rejected ticket cannot be given to someone else',
    );
  }
  if (assigneeId === ticket.assigneeId) {
    throw new BadRequestException(
      'Choose a different technician in the same department',
    );
  }
  return {
    status: TicketStatus.ASSIGNED,
    assigneeId,
    resolvedAt: null,
  };
}

export function transitionStatus(
  ticket: TicketTransition,
  actor: TicketActor,
  to: TicketStatus,
): StatusChange {
  const step = (steps[ticket.status] ?? []).find((option) => option.to === to);
  if (!step) {
    throw new BadRequestException('That status change is not allowed');
  }
  if (!step.allowed(ticket, actor)) {
    throw new ForbiddenException(step.refusal);
  }
  if (step.resolvedAt === 'set') {
    return { status: to, resolvedAt: new Date() };
  }
  if (step.resolvedAt === 'clear') {
    return { status: to, resolvedAt: null };
  }
  return { status: to };
}

export function transitionMove(
  ticket: TicketTransition,
  actor: TicketActor,
): StatusChange {
  const step = moves[ticket.status];
  if (!step) {
    throw new BadRequestException('That ticket cannot be moved');
  }
  if (!step.allowed(ticket, actor)) {
    throw new ForbiddenException(step.refusal);
  }
  if (step.resolvedAt === 'clear') {
    return { status: step.to, resolvedAt: null };
  }
  return { status: step.to };
}

export function nextAction(
  ticket: TicketTransition,
  actor: TicketActor,
): NextAction[] {
  const actions = (steps[ticket.status] ?? [])
    .filter((step) => step.allowed(ticket, actor))
    .map((step) => ({ action: step.action, status: step.to }));
  if (actor.role === Role.ADMIN && giveable.has(ticket.status)) {
    actions.push({ action: 'reassign', status: TicketStatus.ASSIGNED });
  }
  const move = moves[ticket.status];
  if (move?.allowed(ticket, actor)) {
    actions.push({ action: move.action, status: move.to });
  }
  return actions;
}
