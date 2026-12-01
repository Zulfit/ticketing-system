import { Priority, Role, TicketStatus } from '../generated/prisma/client.js';

export type CorrectionTicket = {
  status: TicketStatus;
  creatorId: number;
};

export type CorrectionActor = {
  userId: number;
  role: Role;
};

export type CorrectionPatch = {
  title?: string;
  description?: string;
  location?: string;
  departmentId?: number;
  priority?: Priority;
};

export type CorrectionDecision =
  | { kind: 'apply'; patch: CorrectionPatch }
  | { kind: 'not-open' }
  | { kind: 'empty' }
  | { kind: 'forbidden' };

export type EditableFields = {
  title: boolean;
  description: boolean;
  location: boolean;
  department: boolean;
  priority: boolean;
};

type FieldName = keyof CorrectionPatch;
type FieldRule = 'creator' | 'admin' | 'creator-or-admin';

const fieldRule: Record<FieldName, FieldRule> = {
  title: 'creator',
  description: 'creator',
  location: 'creator',
  departmentId: 'creator-or-admin',
  priority: 'admin',
};

const fieldNames: readonly FieldName[] = [
  'title',
  'description',
  'location',
  'departmentId',
  'priority',
];

function isCreator(ticket: CorrectionTicket, actor: CorrectionActor) {
  return actor.userId === ticket.creatorId;
}

function isAdmin(actor: CorrectionActor) {
  return actor.role === Role.ADMIN;
}

function allows(
  rule: FieldRule,
  ticket: CorrectionTicket,
  actor: CorrectionActor,
) {
  if (ticket.status !== TicketStatus.OPEN) return false;
  switch (rule) {
    case 'creator':
      return isCreator(ticket, actor);
    case 'admin':
      return isAdmin(actor);
    case 'creator-or-admin':
      return isAdmin(actor) || isCreator(ticket, actor);
    default: {
      const unreachable: never = rule;
      return unreachable;
    }
  }
}

function presentPatch(patch: CorrectionPatch): CorrectionPatch {
  const present: CorrectionPatch = {};
  if (patch.title !== undefined) present.title = patch.title;
  if (patch.description !== undefined) present.description = patch.description;
  if (patch.location !== undefined) present.location = patch.location;
  if (patch.departmentId !== undefined) present.departmentId = patch.departmentId;
  if (patch.priority !== undefined) present.priority = patch.priority;
  return present;
}

export function decideCorrection(
  ticket: CorrectionTicket,
  actor: CorrectionActor,
  patch: CorrectionPatch,
): CorrectionDecision {
  const present = presentPatch(patch);
  const names = fieldNames.filter((name) => present[name] !== undefined);
  if (names.length === 0) return { kind: 'empty' };
  if (ticket.status !== TicketStatus.OPEN) return { kind: 'not-open' };
  const refused = names.some((name) => !allows(fieldRule[name], ticket, actor));
  if (refused) return { kind: 'forbidden' };
  return { kind: 'apply', patch: present };
}

export function editableFields(
  ticket: CorrectionTicket,
  actor: CorrectionActor,
): EditableFields {
  return {
    title: allows(fieldRule.title, ticket, actor),
    description: allows(fieldRule.description, ticket, actor),
    location: allows(fieldRule.location, ticket, actor),
    department: allows(fieldRule.departmentId, ticket, actor),
    priority: allows(fieldRule.priority, ticket, actor),
  };
}
