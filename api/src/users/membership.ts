import { Role } from '../generated/prisma/client.js';

export type Membership =
  | { role: typeof Role.REPORTER }
  | { role: typeof Role.ADMIN }
  | { role: typeof Role.TECHNICIAN; departmentId: number };

export type MembershipPatch = {
  role?: Role;
  departmentId?: number | null;
};

export type MembershipRefusal =
  | 'empty'
  | 'technician-needs-department'
  | 'department-only-for-technician'
  | 'admin-would-stay-assignee';

export type MembershipDecision =
  | { kind: 'apply'; membership: Membership }
  | { kind: 'refuse'; reason: MembershipRefusal };

const refusalMessage: Record<MembershipRefusal, string> = {
  empty: 'Choose a role or a department',
  'technician-needs-department': 'A technician must have a department',
  'department-only-for-technician': 'Only a technician has a department',
  'admin-would-stay-assignee':
    'Reassign their tickets before making them an admin',
};

export function membershipRefusalMessage(reason: MembershipRefusal) {
  return refusalMessage[reason];
}

export function decideMembership(
  current: { role: Role; departmentId: number | null },
  patch: MembershipPatch,
  holdsLiveTicket: boolean,
): MembershipDecision {
  if (patch.role === undefined && patch.departmentId === undefined) {
    return { kind: 'refuse', reason: 'empty' };
  }

  const role = patch.role ?? current.role;

  if (role === Role.TECHNICIAN) {
    const departmentId =
      patch.departmentId === undefined
        ? current.role === Role.TECHNICIAN
          ? current.departmentId
          : null
        : patch.departmentId;
    if (departmentId === null) {
      return { kind: 'refuse', reason: 'technician-needs-department' };
    }
    return {
      kind: 'apply',
      membership: { role: Role.TECHNICIAN, departmentId },
    };
  }

  if (
    patch.role === undefined &&
    patch.departmentId !== undefined &&
    patch.departmentId !== null
  ) {
    return { kind: 'refuse', reason: 'department-only-for-technician' };
  }

  if (role === Role.ADMIN && holdsLiveTicket) {
    return { kind: 'refuse', reason: 'admin-would-stay-assignee' };
  }

  if (role === Role.ADMIN) {
    return { kind: 'apply', membership: { role: Role.ADMIN } };
  }

  return { kind: 'apply', membership: { role: Role.REPORTER } };
}
