import { Role } from '../generated/prisma/client.js';
import { decideMembership } from './membership.js';

const reporter = { role: Role.REPORTER, departmentId: null };
const admin = { role: Role.ADMIN, departmentId: null };
const technician = { role: Role.TECHNICIAN, departmentId: 4 };

describe('decideMembership', () => {
  it('refuses an empty change', () => {
    expect(decideMembership(reporter, {}, false)).toEqual({
      kind: 'refuse',
      reason: 'empty',
    });
  });

  it('refuses a technician with no department', () => {
    expect(
      decideMembership(reporter, { role: Role.TECHNICIAN }, false),
    ).toEqual({
      kind: 'refuse',
      reason: 'technician-needs-department',
    });
    expect(
      decideMembership(technician, { departmentId: null }, false),
    ).toEqual({
      kind: 'refuse',
      reason: 'technician-needs-department',
    });
  });

  it('applies a technician in the chosen department', () => {
    expect(
      decideMembership(
        reporter,
        { role: Role.TECHNICIAN, departmentId: 7 },
        false,
      ),
    ).toEqual({
      kind: 'apply',
      membership: { role: Role.TECHNICIAN, departmentId: 7 },
    });
  });

  it('moves a technician to another department and keeps the same one when the role is repeated', () => {
    expect(decideMembership(technician, { departmentId: 8 }, false)).toEqual({
      kind: 'apply',
      membership: { role: Role.TECHNICIAN, departmentId: 8 },
    });
    expect(decideMembership(technician, { role: Role.TECHNICIAN }, false)).toEqual(
      {
        kind: 'apply',
        membership: { role: Role.TECHNICIAN, departmentId: 4 },
      },
    );
  });

  it('clears the department when the role becomes reporter or admin', () => {
    expect(decideMembership(technician, { role: Role.REPORTER }, false)).toEqual(
      { kind: 'apply', membership: { role: Role.REPORTER } },
    );
    expect(
      decideMembership(
        technician,
        { role: Role.ADMIN, departmentId: 4 },
        false,
      ),
    ).toEqual({ kind: 'apply', membership: { role: Role.ADMIN } });
  });

  it('refuses a department on a reporter or an admin', () => {
    expect(decideMembership(reporter, { departmentId: 4 }, false)).toEqual({
      kind: 'refuse',
      reason: 'department-only-for-technician',
    });
    expect(decideMembership(admin, { departmentId: 4 }, false)).toEqual({
      kind: 'refuse',
      reason: 'department-only-for-technician',
    });
  });

  it('keeps a reporter when the department is cleared again', () => {
    expect(decideMembership(reporter, { departmentId: null }, false)).toEqual({
      kind: 'apply',
      membership: { role: Role.REPORTER },
    });
  });

  it('refuses to leave someone an admin while they hold a live ticket', () => {
    expect(decideMembership(technician, { role: Role.ADMIN }, true)).toEqual({
      kind: 'refuse',
      reason: 'admin-would-stay-assignee',
    });
    expect(decideMembership(admin, { role: Role.ADMIN }, true)).toEqual({
      kind: 'refuse',
      reason: 'admin-would-stay-assignee',
    });
    expect(decideMembership(admin, { role: Role.ADMIN }, false)).toEqual({
      kind: 'apply',
      membership: { role: Role.ADMIN },
    });
  });
});
