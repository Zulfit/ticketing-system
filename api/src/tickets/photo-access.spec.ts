import { Role, TicketStatus } from '../generated/prisma/client.js';
import { canAdd, canRemove } from './photo-access.js';

const assignee = { userId: 2, role: Role.TECHNICIAN };
const creator = { userId: 1 };
const admin = { userId: 3, role: Role.ADMIN };
const otherAdmin = { userId: 9, role: Role.ADMIN };

const addable = [
  TicketStatus.ASSIGNED,
  TicketStatus.IN_PROGRESS,
  TicketStatus.RESOLVED,
] as const;

const blocked = [
  TicketStatus.OPEN,
  TicketStatus.CLOSED,
  TicketStatus.REJECTED,
] as const;

describe('canAdd', () => {
  it('is true only for the current assignee while the ticket is assigned, in progress, or resolved', () => {
    for (const status of addable) {
      expect(canAdd({ status, assigneeId: assignee.userId }, assignee)).toBe(
        true,
      );
    }
  });

  it('is false when the ticket is open, closed, or rejected', () => {
    for (const status of blocked) {
      expect(canAdd({ status, assigneeId: assignee.userId }, assignee)).toBe(
        false,
      );
    }
  });

  it('is false for the creator and for an admin who is not the assignee', () => {
    const ticket = {
      status: TicketStatus.ASSIGNED,
      assigneeId: assignee.userId,
    };
    expect(canAdd(ticket, creator)).toBe(false);
    expect(canAdd(ticket, otherAdmin)).toBe(false);
    expect(
      canAdd({ status: TicketStatus.ASSIGNED, assigneeId: null }, admin),
    ).toBe(false);
  });
});

describe('canRemove', () => {
  it('is true only for an admin', () => {
    expect(canRemove(admin)).toBe(true);
    expect(canRemove(assignee)).toBe(false);
    expect(canRemove({ role: Role.REPORTER })).toBe(false);
  });
});
