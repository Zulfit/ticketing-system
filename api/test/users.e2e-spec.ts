import { execSync } from 'node:child_process';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

async function resetDatabase(prisma: PrismaService) {
  await prisma.statusHistory.deleteMany();
  await prisma.attachment.deleteMany();
  await prisma.comment.deleteMany();
  await prisma.ticket.deleteMany();
  await prisma.user.deleteMany();
  await prisma.department.deleteMany();
}

describe('Users', () => {
  let app: INestApplication;

  beforeAll(async () => {
    execSync('npx prisma migrate deploy', {
      stdio: 'inherit',
      env: process.env,
      shell: process.env.ComSpec ?? '/bin/sh',
    });

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(app.get(PrismaService));
  });

  afterAll(async () => {
    await app.close();
  });

  it('lets an admin list the technicians in one department', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));

    const admin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'admin@example.com', password: 'password' })
      .expect(200);
    const token = admin.body.access_token as string;

    const technician = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'technician@example.com', password: 'password' })
      .expect(200);
    const assignee = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${technician.body.access_token}`)
      .expect(200);

    const departments = await request(app.getHttpServer())
      .get('/api/departments')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const facilities = departments.body.find(
      (department: { name: string }) => department.name === 'Facilities',
    );

    const listed = await request(app.getHttpServer())
      .get('/api/users')
      .query({ role: 'TECHNICIAN', departmentId: facilities.id })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(listed.body).toEqual([
      {
        id: assignee.body.id,
        name: 'Taylor Technician',
        email: 'technician@example.com',
        role: 'TECHNICIAN',
        department: { id: facilities.id, name: 'Facilities' },
      },
    ]);
  });

  it('refuses a reporter or a technician who lists users', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));

    for (const email of ['reporter@example.com', 'technician@example.com']) {
      const login = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email, password: 'password' })
        .expect(200);

      await request(app.getHttpServer())
        .get('/api/users')
        .set('Authorization', `Bearer ${login.body.access_token}`)
        .expect(403);
    }
  });

  it('refuses a reporter or a technician who changes a role', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));
    const admin = await signIn(app, 'admin@example.com');

    for (const email of ['reporter@example.com', 'technician@example.com']) {
      const actor = await signIn(app, email);
      await request(app.getHttpServer())
        .patch(`/api/users/${admin.user.id}`)
        .set('Authorization', `Bearer ${actor.token}`)
        .send({ role: 'ADMIN' })
        .expect(403);
    }

    const unchanged = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(unchanged.body.role).toBe('ADMIN');
  });

  it('turns a reporter into a technician in a department', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));
    const admin = await signIn(app, 'admin@example.com');
    const reporter = await signIn(app, 'reporter@example.com');
    const facilities = await departmentNamed(app, admin.token, 'Facilities');

    const updated = await request(app.getHttpServer())
      .patch(`/api/users/${reporter.user.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'TECHNICIAN', departmentId: facilities.id })
      .expect(200);

    expect(updated.body).toEqual({
      id: reporter.user.id,
      name: 'Riley Reporter',
      email: 'reporter@example.com',
      role: 'TECHNICIAN',
      department: { id: facilities.id, name: 'Facilities' },
    });

    const me = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(me.body.role).toBe('TECHNICIAN');
    expect(me.body.department).toEqual({
      id: facilities.id,
      name: 'Facilities',
    });
  });

  it('turns a reporter into an admin and leaves them with no department', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));
    const admin = await signIn(app, 'admin@example.com');
    const reporter = await signIn(app, 'reporter@example.com');

    const updated = await request(app.getHttpServer())
      .patch(`/api/users/${reporter.user.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'ADMIN' })
      .expect(200);

    expect(updated.body).toEqual({
      id: reporter.user.id,
      name: 'Riley Reporter',
      email: 'reporter@example.com',
      role: 'ADMIN',
      department: null,
    });

    const me = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(me.body.role).toBe('ADMIN');
    expect(me.body.department).toBeNull();

    const listed = await request(app.getHttpServer())
      .get('/api/users')
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    const samePerson = listed.body.filter(
      (person: { id: number }) => person.id === reporter.user.id,
    );
    expect(samePerson).toEqual([
      {
        id: reporter.user.id,
        name: 'Riley Reporter',
        email: 'reporter@example.com',
        role: 'ADMIN',
        department: null,
      },
    ]);
  });

  it('refuses a technician with no department and leaves the reporter in place', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));
    const admin = await signIn(app, 'admin@example.com');
    const reporter = await signIn(app, 'reporter@example.com');

    const refused = await request(app.getHttpServer())
      .patch(`/api/users/${reporter.user.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'TECHNICIAN' })
      .expect(400);
    expect(refused.body.message).toBe('A technician must have a department');

    const me = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(me.body.role).toBe('REPORTER');
    expect(me.body.department).toBeNull();
  });

  it('clears the department when a technician becomes a reporter or an admin', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));
    const admin = await signIn(app, 'admin@example.com');
    const technician = await signIn(app, 'technician@example.com');

    const reporter = await request(app.getHttpServer())
      .patch(`/api/users/${technician.user.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'REPORTER' })
      .expect(200);
    expect(reporter.body.role).toBe('REPORTER');
    expect(reporter.body.department).toBeNull();

    await request(app.getHttpServer())
      .patch(`/api/users/${technician.user.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'TECHNICIAN', departmentId: reporter.body.department })
      .expect(400);

    const facilities = await departmentNamed(app, admin.token, 'Facilities');
    await request(app.getHttpServer())
      .patch(`/api/users/${technician.user.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'TECHNICIAN', departmentId: facilities.id })
      .expect(200);

    const madeAdmin = await request(app.getHttpServer())
      .patch(`/api/users/${technician.user.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'ADMIN', departmentId: facilities.id })
      .expect(200);
    expect(madeAdmin.body).toMatchObject({
      role: 'ADMIN',
      department: null,
    });
  });

  it('refuses a department on a reporter, an empty change, a missing user, and a missing department', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));
    const admin = await signIn(app, 'admin@example.com');
    const reporter = await signIn(app, 'reporter@example.com');
    const facilities = await departmentNamed(app, admin.token, 'Facilities');

    const department = await request(app.getHttpServer())
      .patch(`/api/users/${reporter.user.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ departmentId: facilities.id })
      .expect(400);
    expect(department.body.message).toBe('Only a technician has a department');

    const empty = await request(app.getHttpServer())
      .patch(`/api/users/${reporter.user.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({})
      .expect(400);
    expect(empty.body.message).toBe('Choose a role or a department');

    await request(app.getHttpServer())
      .patch('/api/users/999999')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'ADMIN' })
      .expect(404);

    const missingDepartment = await request(app.getHttpServer())
      .patch(`/api/users/${reporter.user.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'TECHNICIAN', departmentId: 999999 })
      .expect(404);
    expect(missingDepartment.body.message).toBe('Department not found');

    const me = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(me.body.role).toBe('REPORTER');
  });

  it('refuses to make a live assignee an admin, and refuses to assign a ticket to an admin', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));
    const admin = await signIn(app, 'admin@example.com');
    const reporter = await signIn(app, 'reporter@example.com');
    const technician = await signIn(app, 'technician@example.com');
    const facilities = await departmentNamed(app, admin.token, 'Facilities');
    const ticket = await fileTicket(app, reporter.token, facilities.id);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.body.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.body.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'IN_PROGRESS' })
      .expect(200);

    const refused = await request(app.getHttpServer())
      .patch(`/api/users/${technician.user.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'ADMIN' })
      .expect(400);
    expect(refused.body.message).toBe(
      'Reassign their tickets before making them an admin',
    );

    const stillTechnician = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(200);
    expect(stillTechnician.body.role).toBe('TECHNICIAN');

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.body.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'RESOLVED' })
      .expect(200);

    const stillAssignee = await request(app.getHttpServer())
      .patch(`/api/users/${technician.user.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'ADMIN' })
      .expect(400);
    expect(stillAssignee.body.message).toBe(
      'Reassign their tickets before making them an admin',
    );

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.body.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'CLOSED' })
      .expect(200);

    const madeAdmin = await request(app.getHttpServer())
      .patch(`/api/users/${technician.user.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'ADMIN' })
      .expect(200);
    expect(madeAdmin.body.department).toBeNull();

    const next = await fileTicket(app, reporter.token, facilities.id, {
      title: 'Loose socket',
    });
    const assigned = await request(app.getHttpServer())
      .patch(`/api/tickets/${next.body.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(400);
    expect(assigned.body.message).toBe(
      "Assignee must be a technician in the ticket's department",
    );
  });

  it('hides the tickets a promoted reporter created, on the same token, and an admin can still close and reopen them', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));
    const admin = await signIn(app, 'admin@example.com');
    const reporter = await signIn(app, 'reporter@example.com');
    const technician = await signIn(app, 'technician@example.com');
    const facilities = await departmentNamed(app, admin.token, 'Facilities');
    const created = await fileTicket(app, reporter.token, facilities.id);
    const ticketId = created.body.id as number;

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticketId}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'IN_PROGRESS' })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'RESOLVED' })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/users/${reporter.user.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'TECHNICIAN', departmentId: facilities.id })
      .expect(200);

    const me = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(me.body.role).toBe('TECHNICIAN');

    const listed = await request(app.getHttpServer())
      .get('/api/tickets')
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(listed.body.total).toBe(0);
    expect(listed.body.tickets).toEqual([]);

    await request(app.getHttpServer())
      .get(`/api/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(404);

    const reopened = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'IN_PROGRESS' })
      .expect(200);
    expect(reopened.body.creator.id).toBe(reporter.user.id);
    expect(reopened.body.status).toBe('IN_PROGRESS');

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'RESOLVED' })
      .expect(200);

    const closed = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'CLOSED' })
      .expect(200);
    expect(closed.body.creator.id).toBe(reporter.user.id);
    expect(closed.body.status).toBe('CLOSED');
  });

  it('drops admin access from a token as soon as that person is demoted', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));
    const admin = await signIn(app, 'admin@example.com');

    const registered = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'New Admin',
        email: 'new-admin@example.com',
        password: 'password',
      })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/users/${registered.body.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'ADMIN' })
      .expect(200);

    const promoted = await signIn(app, 'new-admin@example.com');
    await request(app.getHttpServer())
      .patch(`/api/users/${admin.user.id}`)
      .set('Authorization', `Bearer ${promoted.token}`)
      .send({ role: 'ADMIN' })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/users/${registered.body.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'REPORTER' })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/users/${admin.user.id}`)
      .set('Authorization', `Bearer ${promoted.token}`)
      .send({ role: 'REPORTER' })
      .expect(403);
  });
});

async function signIn(app: INestApplication, email: string) {
  const login = await request(app.getHttpServer())
    .post('/api/auth/login')
    .send({ email, password: 'password' })
    .expect(200);
  const token = login.body.access_token as string;
  const me = await request(app.getHttpServer())
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${token}`)
    .expect(200);
  return {
    token,
    user: me.body as { id: number; name: string },
  };
}

async function departmentNamed(
  app: INestApplication,
  token: string,
  name: string,
) {
  const departments = await request(app.getHttpServer())
    .get('/api/departments')
    .set('Authorization', `Bearer ${token}`)
    .expect(200);
  return departments.body.find(
    (department: { name: string }) => department.name === name,
  ) as { id: number; name: string };
}

function fileTicket(
  app: INestApplication,
  token: string,
  departmentId: number,
  fields: { title?: string } = {},
) {
  return request(app.getHttpServer())
    .post('/api/tickets')
    .set('Authorization', `Bearer ${token}`)
    .send({
      title: 'Leaking tap',
      description: 'Drips all night',
      location: 'Block A kitchen',
      departmentId,
      ...fields,
    })
    .expect(201);
}
