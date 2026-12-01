import { Priority, Role, TicketStatus } from '../generated/prisma/client.js';
import { decideCorrection, editableFields } from './ticket-correction.js';

const creator = { userId: 1, role: Role.REPORTER };
const assignee = { userId: 2, role: Role.TECHNICIAN };
const admin = { userId: 3, role: Role.ADMIN };
const creatorAdmin = { userId: 1, role: Role.ADMIN };

const open = { status: TicketStatus.OPEN, creatorId: creator.userId };

const none = {
  title: false,
  description: false,
  location: false,
  department: false,
  priority: false,
};

const notOpen = [
  TicketStatus.ASSIGNED,
  TicketStatus.IN_PROGRESS,
  TicketStatus.RESOLVED,
  TicketStatus.CLOSED,
  TicketStatus.REJECTED,
] as const;

describe('decideCorrection', () => {
  it('applies the creator fields and leaves priority out', () => {
    const decision = decideCorrection(open, creator, {
      title: 'Burst pipe',
      description: 'Water across the floor',
      location: 'Block B',
      departmentId: 4,
    });

    expect(decision).toEqual({
      kind: 'apply',
      patch: {
        title: 'Burst pipe',
        description: 'Water across the floor',
        location: 'Block B',
        departmentId: 4,
      },
    });
  });

  it('refuses a creator who sends priority, and applies none of the patch', () => {
    const decision = decideCorrection(open, creator, {
      title: 'Burst pipe',
      priority: Priority.HIGH,
    });

    expect(decision).toEqual({ kind: 'forbidden' });
  });

  it('applies priority and department for an admin', () => {
    const decision = decideCorrection(open, admin, {
      priority: Priority.URGENT,
      departmentId: 4,
    });

    expect(decision).toEqual({
      kind: 'apply',
      patch: { priority: Priority.URGENT, departmentId: 4 },
    });
  });

  it('refuses an admin who edits the title', () => {
    expect(decideCorrection(open, admin, { title: 'Burst pipe' })).toEqual({
      kind: 'forbidden',
    });
  });

  it('refuses a technician', () => {
    expect(decideCorrection(open, assignee, { title: 'Burst pipe' })).toEqual({
      kind: 'forbidden',
    });
  });

  it('refuses every field once the ticket is no longer open', () => {
    for (const status of notOpen) {
      const ticket = { status, creatorId: creator.userId };
      expect(decideCorrection(ticket, creator, { title: 'Burst pipe' })).toEqual({
        kind: 'not-open',
      });
      expect(decideCorrection(ticket, admin, { priority: Priority.HIGH })).toEqual({
        kind: 'not-open',
      });
    }
  });

  it('refuses an empty patch', () => {
    expect(decideCorrection(open, creator, {})).toEqual({ kind: 'empty' });
  });

  it('lets a creator who is now an admin change details and priority', () => {
    expect(
      decideCorrection(open, creatorAdmin, {
        title: 'Burst pipe',
        priority: Priority.LOW,
      }),
    ).toEqual({
      kind: 'apply',
      patch: { title: 'Burst pipe', priority: Priority.LOW },
    });
  });
});

describe('editableFields', () => {
  it('opens the creator fields and keeps priority closed', () => {
    expect(editableFields(open, creator)).toEqual({
      title: true,
      description: true,
      location: true,
      department: true,
      priority: false,
    });
  });

  it('opens department and priority for an admin', () => {
    expect(editableFields(open, admin)).toEqual({
      title: false,
      description: false,
      location: false,
      department: true,
      priority: true,
    });
  });

  it('opens every field for a creator who is now an admin', () => {
    expect(editableFields(open, creatorAdmin)).toEqual({
      title: true,
      description: true,
      location: true,
      department: true,
      priority: true,
    });
  });

  it('closes every field for a technician and for a ticket that is not open', () => {
    expect(editableFields(open, assignee)).toEqual(none);
    for (const status of notOpen) {
      const ticket = { status, creatorId: creator.userId };
      expect(editableFields(ticket, creator)).toEqual(none);
      expect(editableFields(ticket, admin)).toEqual(none);
    }
  });
});
