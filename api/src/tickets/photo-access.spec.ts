import { Role, TicketStatus } from '../generated/prisma/client.js';
import { canAdd, canRemove } from './photo-access.js';

const creator = { userId: 1, role: Role.REPORTER };
const assignee = { userId: 2, role: Role.TECHNICIAN };
const admin = { userId: 3, role: Role.ADMIN };

const addable = [
  TicketStatus.ASSIGNED,
  TicketStatus.IN_PROGRESS,
  TicketStatus.RESOLVED,
] as const;

const refused = [
  TicketStatus.OPEN,
  TicketStatus.REJECTED,
  TicketStatus.CLOSED,
] as const;

describe('canAdd', () => {
  it('is true for the assignee while the ticket is assigned, in progress, or resolved', () => {
    for (const status of addable) {
      expect(canAdd({ status, assigneeId: assignee.userId }, assignee)).toBe(
        true,
      );
    }
  });

  it('is false for the creator and an admin while the ticket is assigned, in progress, or resolved', () => {
    for (const status of addable) {
      const ticket = { status, assigneeId: assignee.userId };
      expect(canAdd(ticket, creator)).toBe(false);
      expect(canAdd(ticket, admin)).toBe(false);
    }
  });

  it('is false for the assignee when the ticket is open, rejected, or closed', () => {
    for (const status of refused) {
      expect(canAdd({ status, assigneeId: assignee.userId }, assignee)).toBe(
        false,
      );
    }
  });

  it('is false for a technician who is not the assignee', () => {
    expect(
      canAdd(
        { status: TicketStatus.ASSIGNED, assigneeId: assignee.userId },
        { userId: 4, role: Role.TECHNICIAN },
      ),
    ).toBe(false);
  });

  it('is true for the current assignee even when their role is not technician', () => {
    const ticket = {
      status: TicketStatus.ASSIGNED,
      assigneeId: assignee.userId,
    };
    const reporterAssignee: { userId: number; role: Role } = {
      userId: assignee.userId,
      role: Role.REPORTER,
    };
    const adminAssignee: { userId: number; role: Role } = {
      userId: assignee.userId,
      role: Role.ADMIN,
    };
    expect(canAdd(ticket, reporterAssignee)).toBe(true);
    expect(canAdd(ticket, adminAssignee)).toBe(true);
  });
});

describe('canRemove', () => {
  it('is true for an admin and false for the assignee and the creator', () => {
    expect(canRemove(admin)).toBe(true);
    expect(canRemove(assignee)).toBe(false);
    expect(canRemove(creator)).toBe(false);
  });
});
