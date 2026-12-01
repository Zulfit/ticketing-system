import { execSync } from 'node:child_process';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { hash } from 'bcryptjs';
import request from 'supertest';
import { Role, TicketStatus } from '../src/generated/prisma/client.js';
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

describe('Tickets', () => {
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

  it('lets a reporter create an open ticket at medium priority with no assignee', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));

    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'reporter@example.com', password: 'password' })
      .expect(200);
    const token = login.body.access_token as string;

    const departments = await request(app.getHttpServer())
      .get('/api/departments')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const facilities = departments.body.find(
      (department: { name: string }) => department.name === 'Facilities',
    );

    const me = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const created = await request(app.getHttpServer())
      .post('/api/tickets')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Leaking tap',
        description: 'Drips all night',
        location: 'Block A kitchen',
        departmentId: facilities.id,
      })
      .expect(201);

    expect(created.body).toEqual({
      id: expect.any(Number),
      title: 'Leaking tap',
      description: 'Drips all night',
      location: 'Block A kitchen',
      priority: 'MEDIUM',
      status: 'OPEN',
      assignee: null,
      resolvedAt: null,
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
      nextAction: [],
      editable: {
        title: true,
        description: true,
        location: true,
        department: true,
        priority: false,
      },
      department: { id: facilities.id, name: 'Facilities' },
      creator: { id: me.body.id, name: 'Riley Reporter' },
      history: [
        {
          id: expect.any(Number),
          fromStatus: null,
          toStatus: 'OPEN',
          note: null,
          createdAt: expect.any(String),
          changedBy: { id: me.body.id, name: 'Riley Reporter' },
        },
      ],
    });
    expect(Number.isNaN(Date.parse(created.body.history[0].createdAt))).toBe(
      false,
    );
    expect(Number.isNaN(Date.parse(created.body.createdAt))).toBe(false);
    expect(Number.isNaN(Date.parse(created.body.updatedAt))).toBe(false);
  });

  it('keeps medium priority when the reporter tries to set one', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));

    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'reporter@example.com', password: 'password' })
      .expect(200);
    const token = login.body.access_token as string;

    const departments = await request(app.getHttpServer())
      .get('/api/departments')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const facilities = departments.body.find(
      (department: { name: string }) => department.name === 'Facilities',
    );

    const created = await request(app.getHttpServer())
      .post('/api/tickets')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Leaking tap',
        description: 'Drips all night',
        location: 'Block A kitchen',
        departmentId: facilities.id,
        priority: 'URGENT',
      })
      .expect(201);

    expect(created.body.priority).toBe('MEDIUM');
  });

  it('refuses a person who is not signed in', async () => {
    await request(app.getHttpServer())
      .post('/api/tickets')
      .send({
        title: 'Leaking tap',
        description: 'Drips all night',
        location: 'Block A kitchen',
        departmentId: 1,
      })
      .expect(401);
  });

  it('refuses an admin or a technician who files a ticket', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));

    const reporter = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'reporter@example.com', password: 'password' })
      .expect(200);
    const departments = await request(app.getHttpServer())
      .get('/api/departments')
      .set('Authorization', `Bearer ${reporter.body.access_token}`)
      .expect(200);
    const facilities = departments.body.find(
      (department: { name: string }) => department.name === 'Facilities',
    );

    for (const email of ['admin@example.com', 'technician@example.com']) {
      const login = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email, password: 'password' })
        .expect(200);

      await request(app.getHttpServer())
        .post('/api/tickets')
        .set('Authorization', `Bearer ${login.body.access_token}`)
        .send({
          title: 'Leaking tap',
          description: 'Drips all night',
          location: 'Block A kitchen',
          departmentId: facilities.id,
        })
        .expect(403);
    }
  });

  it('reports a missing department', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));

    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'reporter@example.com', password: 'password' })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/tickets')
      .set('Authorization', `Bearer ${login.body.access_token}`)
      .send({
        title: 'Leaking tap',
        description: 'Drips all night',
        location: 'Block A kitchen',
        departmentId: 999999,
      })
      .expect(404);
  });

  it('lets the creator and an admin see the ticket, including who opened it', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));

    const reporter = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'reporter@example.com', password: 'password' })
      .expect(200);
    const reporterToken = reporter.body.access_token as string;

    const me = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${reporterToken}`)
      .expect(200);

    const departments = await request(app.getHttpServer())
      .get('/api/departments')
      .set('Authorization', `Bearer ${reporterToken}`)
      .expect(200);
    const facilities = departments.body.find(
      (department: { name: string }) => department.name === 'Facilities',
    );

    const created = await request(app.getHttpServer())
      .post('/api/tickets')
      .set('Authorization', `Bearer ${reporterToken}`)
      .send({
        title: 'Leaking tap',
        description: 'Drips all night',
        location: 'Block A kitchen',
        departmentId: facilities.id,
      })
      .expect(201);

    const admin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'admin@example.com', password: 'password' })
      .expect(200);

    const creatorSeen = await request(app.getHttpServer())
      .get(`/api/tickets/${created.body.id}`)
      .set('Authorization', `Bearer ${reporterToken}`)
      .expect(200);
    expect(creatorSeen.body).toEqual(created.body);

    const adminSeen = await request(app.getHttpServer())
      .get(`/api/tickets/${created.body.id}`)
      .set('Authorization', `Bearer ${admin.body.access_token}`)
      .expect(200);
    expect(adminSeen.body).toEqual({
      ...created.body,
      editable: {
        title: false,
        description: false,
        location: false,
        department: true,
        priority: true,
      },
      nextAction: [{ action: 'reject', status: 'REJECTED' }],
    });

    for (const seen of [creatorSeen, adminSeen]) {
      expect(seen.body.history).toEqual([
        {
          id: expect.any(Number),
          fromStatus: null,
          toStatus: 'OPEN',
          note: null,
          createdAt: created.body.history[0].createdAt,
          changedBy: { id: me.body.id, name: 'Riley Reporter' },
        },
      ]);
    }
  });

  it('hides the ticket from another reporter and from a technician who is not the assignee', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));

    const reporter = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'reporter@example.com', password: 'password' })
      .expect(200);
    const reporterToken = reporter.body.access_token as string;

    const departments = await request(app.getHttpServer())
      .get('/api/departments')
      .set('Authorization', `Bearer ${reporterToken}`)
      .expect(200);
    const facilities = departments.body.find(
      (department: { name: string }) => department.name === 'Facilities',
    );

    const created = await request(app.getHttpServer())
      .post('/api/tickets')
      .set('Authorization', `Bearer ${reporterToken}`)
      .send({
        title: 'Leaking tap',
        description: 'Drips all night',
        location: 'Block A kitchen',
        departmentId: facilities.id,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'Other Reporter',
        email: 'other.reporter@example.com',
        password: 'password',
      })
      .expect(201);

    const other = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'other.reporter@example.com', password: 'password' })
      .expect(200);

    const technician = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'technician@example.com', password: 'password' })
      .expect(200);

    for (const token of [
      other.body.access_token as string,
      technician.body.access_token as string,
    ]) {
      await request(app.getHttpServer())
        .get(`/api/tickets/${created.body.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(404);
    }

    const stillThere = await request(app.getHttpServer())
      .get(`/api/tickets/${created.body.id}`)
      .set('Authorization', `Bearer ${reporterToken}`)
      .expect(200);
    expect(stillThere.body.id).toBe(created.body.id);
  });

  it('lets an admin assign a technician in the ticket department', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));

    const reporter = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'reporter@example.com', password: 'password' })
      .expect(200);
    const reporterToken = reporter.body.access_token as string;

    const creator = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${reporterToken}`)
      .expect(200);

    const departments = await request(app.getHttpServer())
      .get('/api/departments')
      .set('Authorization', `Bearer ${reporterToken}`)
      .expect(200);
    const facilities = departments.body.find(
      (department: { name: string }) => department.name === 'Facilities',
    );

    const created = await request(app.getHttpServer())
      .post('/api/tickets')
      .set('Authorization', `Bearer ${reporterToken}`)
      .send({
        title: 'Leaking tap',
        description: 'Drips all night',
        location: 'Block A kitchen',
        departmentId: facilities.id,
      })
      .expect(201);

    const technician = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'technician@example.com', password: 'password' })
      .expect(200);
    const technicianToken = technician.body.access_token as string;
    const assignee = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${technicianToken}`)
      .expect(200);

    const admin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'admin@example.com', password: 'password' })
      .expect(200);
    const adminToken = admin.body.access_token as string;
    const assigner = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const assigned = await request(app.getHttpServer())
      .patch(`/api/tickets/${created.body.id}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ assigneeId: assignee.body.id })
      .expect(200);

    expect(assigned.body).toMatchObject({
      id: created.body.id,
      status: 'ASSIGNED',
      assignee: { id: assignee.body.id, name: 'Taylor Technician' },
      creator: { id: creator.body.id, name: 'Riley Reporter' },
    });
    expect(assigned.body.history).toEqual([
      created.body.history[0],
      {
        id: expect.any(Number),
        fromStatus: 'OPEN',
        toStatus: 'ASSIGNED',
        note: null,
        createdAt: expect.any(String),
        changedBy: { id: assigner.body.id, name: 'Avery Admin' },
      },
    ]);

    const seenByCreator = await request(app.getHttpServer())
      .get(`/api/tickets/${created.body.id}`)
      .set('Authorization', `Bearer ${reporterToken}`)
      .expect(200);
    expect(assigned.body.nextAction).toEqual([
      { action: 'reassign', status: 'ASSIGNED' },
      { action: 'move', status: 'ASSIGNED' },
    ]);
    expect(seenByCreator.body).toEqual({
      ...assigned.body,
      nextAction: [],
    });

    const seenByAssignee = await request(app.getHttpServer())
      .get(`/api/tickets/${created.body.id}`)
      .set('Authorization', `Bearer ${technicianToken}`)
      .expect(200);
    expect(seenByAssignee.body).toEqual({
      ...assigned.body,
      nextAction: [{ action: 'start', status: 'IN_PROGRESS' }],
    });
  });

  it('lists an assigned ticket for that technician and leaves other tickets off the list', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));

    const reporter = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'reporter@example.com', password: 'password' })
      .expect(200);
    const reporterToken = reporter.body.access_token as string;

    const departments = await request(app.getHttpServer())
      .get('/api/departments')
      .set('Authorization', `Bearer ${reporterToken}`)
      .expect(200);
    const facilities = departments.body.find(
      (department: { name: string }) => department.name === 'Facilities',
    );

    const created = await request(app.getHttpServer())
      .post('/api/tickets')
      .set('Authorization', `Bearer ${reporterToken}`)
      .send({
        title: 'Leaking tap',
        description: 'Drips all night',
        location: 'Block A kitchen',
        departmentId: facilities.id,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/tickets')
      .set('Authorization', `Bearer ${reporterToken}`)
      .send({
        title: 'Broken light',
        description: 'Stays dark',
        location: 'Block A hall',
        departmentId: facilities.id,
      })
      .expect(201);

    const technician = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'technician@example.com', password: 'password' })
      .expect(200);
    const technicianToken = technician.body.access_token as string;
    const assignee = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${technicianToken}`)
      .expect(200);

    const admin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'admin@example.com', password: 'password' })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${created.body.id}/assign`)
      .set('Authorization', `Bearer ${admin.body.access_token}`)
      .send({ assigneeId: assignee.body.id })
      .expect(200);

    const listed = await request(app.getHttpServer())
      .get('/api/tickets')
      .set('Authorization', `Bearer ${technicianToken}`)
      .expect(200);

    expect(listed.body.tickets).toEqual([
      expect.objectContaining({
        id: created.body.id,
        title: 'Leaking tap',
        status: 'ASSIGNED',
        assignee: { id: assignee.body.id, name: 'Taylor Technician' },
      }),
    ]);
    expect(listed.body.total).toBe(1);
  });

  it('lists the first ten tickets, newest first, with the total of every visible ticket', async () => {
    const { reporter, ids } = await elevenTickets(app);

    const listed = await request(app.getHttpServer())
      .get('/api/tickets')
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);

    expect(
      listed.body.tickets.map((ticket: { id: number }) => ticket.id),
    ).toEqual(ids.slice(1).reverse());
    expect(listed.body.total).toBe(11);
  });

  it('lists the oldest of eleven tickets on the second page of ten', async () => {
    const { reporter, ids } = await elevenTickets(app);

    const listed = await request(app.getHttpServer())
      .get('/api/tickets?page=2&limit=10')
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);

    expect(
      listed.body.tickets.map((ticket: { id: number }) => ticket.id),
    ).toEqual([ids[0]]);
    expect(listed.body.total).toBe(11);
  });

  it('lists the newer of two tickets first', async () => {
    const { reporter, facilities, ticket: older } = await filedTicket(app);
    const newer = await fileTicket(app, reporter.token, facilities.id);

    const listed = await request(app.getHttpServer())
      .get('/api/tickets')
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);

    expect(
      listed.body.tickets.map((ticket: { id: number }) => ticket.id),
    ).toEqual([newer.body.id, older.id]);
    expect(listed.body.tickets[0]).toEqual(newer.body);
  });

  it('refuses page zero', async () => {
    const { reporter } = await filedTicket(app);

    await request(app.getHttpServer())
      .get('/api/tickets?page=0')
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(400);
  });

  it('lists only their own tickets for a reporter and every ticket for an admin', async () => {
    const { reporter, admin, facilities, ticket } = await filedTicket(app);
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'Other Reporter',
        email: 'other.reporter@example.com',
        password: 'password',
      })
      .expect(201);
    const other = await signIn(app, 'other.reporter@example.com');
    const theirs = await fileTicket(app, other.token, facilities.id);

    expect(await listIds(app, reporter.token)).toEqual({
      ids: [ticket.id],
      total: 1,
    });
    expect(await listIds(app, other.token)).toEqual({
      ids: [theirs.body.id],
      total: 1,
    });
    expect(await listIds(app, admin.token)).toEqual({
      ids: [theirs.body.id, ticket.id],
      total: 2,
    });
  });

  it('keeps an unassigned ticket off the list of a technician who filters to its department', async () => {
    const { reporter, technician, admin, facilities, ticket } =
      await filedTicket(app);
    await fileTicket(app, reporter.token, facilities.id);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);

    expect(
      await listIds(app, technician.token, `?departmentId=${facilities.id}`),
    ).toEqual({ ids: [ticket.id], total: 1 });
  });

  it('drops a ticket that fails the status, priority, or department filter', async () => {
    const { reporter, technician, admin, facilities, ticket } =
      await filedTicket(app);
    const itDepartment = (
      await request(app.getHttpServer())
        .get('/api/departments')
        .set('Authorization', `Bearer ${admin.token}`)
        .expect(200)
    ).body.find((department: { name: string }) => department.name === 'IT');
    const assigned = await fileTicket(app, reporter.token, facilities.id);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${assigned.body.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);
    const urgent = await fileTicket(app, reporter.token, facilities.id);
    await app.get(PrismaService).ticket.update({
      where: { id: urgent.body.id },
      data: { priority: 'URGENT' },
    });
    const inIt = await fileTicket(app, reporter.token, itDepartment.id);

    expect(await listIds(app, admin.token, '?status=OPEN')).toEqual({
      ids: [inIt.body.id, urgent.body.id, ticket.id],
      total: 3,
    });
    expect(await listIds(app, admin.token, '?priority=MEDIUM')).toEqual({
      ids: [inIt.body.id, assigned.body.id, ticket.id],
      total: 3,
    });
    expect(
      await listIds(app, admin.token, `?departmentId=${facilities.id}`),
    ).toEqual({
      ids: [urgent.body.id, assigned.body.id, ticket.id],
      total: 3,
    });
  });

  it('searches titles without matching a description', async () => {
    const { reporter, facilities, ticket } = await filedTicket(app);
    await fileTicket(app, reporter.token, facilities.id, {
      title: 'Broken light',
      description: 'A leak behind the fitting',
    });

    expect(await listIds(app, reporter.token, '?search=leak')).toEqual({
      ids: [ticket.id],
      total: 1,
    });
  });

  it('refuses an unknown status', async () => {
    const { reporter } = await filedTicket(app);

    await request(app.getHttpServer())
      .get('/api/tickets?status=LOST')
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(400);
  });

  it('treats an empty search as no search', async () => {
    const { reporter, facilities } = await filedTicket(app);
    await fileTicket(app, reporter.token, facilities.id, {
      title: 'Broken light',
    });

    const unfiltered = await listIds(app, reporter.token);
    expect(unfiltered.total).toBe(2);
    expect(await listIds(app, reporter.token, '?search=')).toEqual(unfiltered);
    expect(await listIds(app, reporter.token, '?search=%20%20')).toEqual(
      unfiltered,
    );
  });

  it('refuses a technician from another department', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));
    const prisma = app.get(PrismaService);

    const reporter = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'reporter@example.com', password: 'password' })
      .expect(200);
    const reporterToken = reporter.body.access_token as string;

    const departments = await request(app.getHttpServer())
      .get('/api/departments')
      .set('Authorization', `Bearer ${reporterToken}`)
      .expect(200);
    const facilities = departments.body.find(
      (department: { name: string }) => department.name === 'Facilities',
    );
    const itDepartment = departments.body.find(
      (department: { name: string }) => department.name === 'IT',
    );

    const created = await request(app.getHttpServer())
      .post('/api/tickets')
      .set('Authorization', `Bearer ${reporterToken}`)
      .send({
        title: 'Leaking tap',
        description: 'Drips all night',
        location: 'Block A kitchen',
        departmentId: facilities.id,
      })
      .expect(201);

    const outsider = await prisma.user.create({
      data: {
        name: 'Ian IT',
        email: 'ian.it@example.com',
        password: 'password',
        role: Role.TECHNICIAN,
        departmentId: itDepartment.id,
      },
    });

    const admin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'admin@example.com', password: 'password' })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${created.body.id}/assign`)
      .set('Authorization', `Bearer ${admin.body.access_token}`)
      .send({ assigneeId: outsider.id })
      .expect(400);

    const unchanged = await request(app.getHttpServer())
      .get(`/api/tickets/${created.body.id}`)
      .set('Authorization', `Bearer ${reporterToken}`)
      .expect(200);
    expect(unchanged.body.status).toBe('OPEN');
    expect(unchanged.body.assignee).toBeNull();
  });

  it('refuses an admin as the assignee', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));
    const prisma = app.get(PrismaService);

    const reporter = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'reporter@example.com', password: 'password' })
      .expect(200);
    const reporterToken = reporter.body.access_token as string;

    const departments = await request(app.getHttpServer())
      .get('/api/departments')
      .set('Authorization', `Bearer ${reporterToken}`)
      .expect(200);
    const facilities = departments.body.find(
      (department: { name: string }) => department.name === 'Facilities',
    );

    const created = await request(app.getHttpServer())
      .post('/api/tickets')
      .set('Authorization', `Bearer ${reporterToken}`)
      .send({
        title: 'Leaking tap',
        description: 'Drips all night',
        location: 'Block A kitchen',
        departmentId: facilities.id,
      })
      .expect(201);

    const admin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'admin@example.com', password: 'password' })
      .expect(200);
    const adminUser = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${admin.body.access_token}`)
      .expect(200);

    await prisma.user.update({
      where: { id: adminUser.body.id },
      data: { departmentId: facilities.id },
    });

    await request(app.getHttpServer())
      .patch(`/api/tickets/${created.body.id}/assign`)
      .set('Authorization', `Bearer ${admin.body.access_token}`)
      .send({ assigneeId: adminUser.body.id })
      .expect(400);

    const unchanged = await request(app.getHttpServer())
      .get(`/api/tickets/${created.body.id}`)
      .set('Authorization', `Bearer ${reporterToken}`)
      .expect(200);
    expect(unchanged.body.status).toBe('OPEN');
    expect(unchanged.body.assignee).toBeNull();
  });

  it('refuses a reporter or a technician who assigns the ticket', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));

    const reporter = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'reporter@example.com', password: 'password' })
      .expect(200);
    const reporterToken = reporter.body.access_token as string;

    const departments = await request(app.getHttpServer())
      .get('/api/departments')
      .set('Authorization', `Bearer ${reporterToken}`)
      .expect(200);
    const facilities = departments.body.find(
      (department: { name: string }) => department.name === 'Facilities',
    );

    const created = await request(app.getHttpServer())
      .post('/api/tickets')
      .set('Authorization', `Bearer ${reporterToken}`)
      .send({
        title: 'Leaking tap',
        description: 'Drips all night',
        location: 'Block A kitchen',
        departmentId: facilities.id,
      })
      .expect(201);

    const technician = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'technician@example.com', password: 'password' })
      .expect(200);
    const technicianUser = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${technician.body.access_token}`)
      .expect(200);

    for (const token of [
      reporterToken,
      technician.body.access_token as string,
    ]) {
      await request(app.getHttpServer())
        .patch(`/api/tickets/${created.body.id}/assign`)
        .set('Authorization', `Bearer ${token}`)
        .send({ assigneeId: technicianUser.body.id })
        .expect(403);
    }

    const unchanged = await request(app.getHttpServer())
      .get(`/api/tickets/${created.body.id}`)
      .set('Authorization', `Bearer ${reporterToken}`)
      .expect(200);
    expect(unchanged.body.status).toBe('OPEN');
    expect(unchanged.body.assignee).toBeNull();
  });

  it('lets an admin give an assigned ticket to another technician in the same department', async () => {
    const { reporter, technician, admin, facilities, ticket } =
      await filedTicket(app);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);
    const sam = await departmentTechnician(app, facilities.id, {
      name: 'Sam Facilities',
      email: 'sam.facilities@example.com',
    });

    const held = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(held.body.nextAction).toEqual([
      { action: 'reassign', status: 'ASSIGNED' },
      { action: 'move', status: 'ASSIGNED' },
    ]);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'ASSIGNED' })
      .expect(400);

    const given = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: sam.user.id })
      .expect(200);

    expect(given.body.status).toBe('ASSIGNED');
    expect(given.body.resolvedAt).toBeNull();
    expect(given.body.assignee).toEqual({
      id: sam.user.id,
      name: 'Sam Facilities',
    });
    expect(given.body.nextAction).toEqual([
      { action: 'reassign', status: 'ASSIGNED' },
      { action: 'move', status: 'ASSIGNED' },
    ]);
    expect(given.body.history.at(-1)).toEqual({
      id: expect.any(Number),
      fromStatus: 'ASSIGNED',
      toStatus: 'ASSIGNED',
      note: 'Taylor Technician to Sam Facilities',
      createdAt: expect.any(String),
      changedBy: { id: admin.user.id, name: 'Avery Admin' },
    });

    await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(404);
    const seenByAssignee = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${sam.token}`)
      .expect(200);
    expect(seenByAssignee.body.assignee).toEqual(given.body.assignee);
    expect(seenByAssignee.body.nextAction).toEqual([
      { action: 'start', status: 'IN_PROGRESS' },
    ]);
    const seenByCreator = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(seenByCreator.body).toEqual({
      ...given.body,
      nextAction: [],
    });
  });

  it('lets an admin give an in-progress ticket to another technician and make it assigned', async () => {
    const { technician, admin, facilities, ticket } = await filedTicket(app);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'IN_PROGRESS' })
      .expect(200);
    const sam = await departmentTechnician(app, facilities.id, {
      name: 'Sam Facilities',
      email: 'sam.facilities@example.com',
    });

    const working = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(working.body.status).toBe('IN_PROGRESS');
    expect(working.body.nextAction).toEqual([
      { action: 'reassign', status: 'ASSIGNED' },
      { action: 'move', status: 'ASSIGNED' },
    ]);

    const given = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: sam.user.id })
      .expect(200);

    expect(given.body.status).toBe('ASSIGNED');
    expect(given.body.resolvedAt).toBeNull();
    expect(given.body.assignee).toEqual({
      id: sam.user.id,
      name: 'Sam Facilities',
    });
    expect(given.body.history.at(-1)).toEqual({
      id: expect.any(Number),
      fromStatus: 'IN_PROGRESS',
      toStatus: 'ASSIGNED',
      note: 'Taylor Technician to Sam Facilities',
      createdAt: expect.any(String),
      changedBy: { id: admin.user.id, name: 'Avery Admin' },
    });
    expect(given.body.history).toHaveLength(working.body.history.length + 1);
  });

  it('lets an admin give a resolved ticket to another technician and clear the resolution', async () => {
    const { reporter, technician, admin, facilities, ticket } =
      await filedTicket(app);
    await assignAndResolve(app, ticket.id, {
      adminToken: admin.token,
      technicianToken: technician.token,
      assigneeId: technician.user.id,
    });
    const sam = await departmentTechnician(app, facilities.id, {
      name: 'Sam Facilities',
      email: 'sam.facilities@example.com',
    });

    const resolved = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(resolved.body.resolvedAt).toEqual(expect.any(String));
    expect(resolved.body.nextAction).toEqual([
      { action: 'close', status: 'CLOSED' },
      { action: 'reopen', status: 'IN_PROGRESS' },
      { action: 'reassign', status: 'ASSIGNED' },
      { action: 'move', status: 'ASSIGNED' },
    ]);

    const given = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: sam.user.id })
      .expect(200);

    expect(given.body.status).toBe('ASSIGNED');
    expect(given.body.resolvedAt).toBeNull();
    expect(given.body.assignee).toEqual({
      id: sam.user.id,
      name: 'Sam Facilities',
    });
    expect(given.body.history.at(-1)).toEqual({
      id: expect.any(Number),
      fromStatus: 'RESOLVED',
      toStatus: 'ASSIGNED',
      note: 'Taylor Technician to Sam Facilities',
      createdAt: expect.any(String),
      changedBy: { id: admin.user.id, name: 'Avery Admin' },
    });
    const seenByCreator = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(seenByCreator.body.resolvedAt).toBeNull();
    expect(seenByCreator.body.status).toBe('ASSIGNED');
    expect(seenByCreator.body.nextAction).toEqual([]);
  });

  it('refuses a technician from another department when giving the ticket to someone else', async () => {
    const { reporter, technician, admin, ticket } = await filedTicket(app);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);
    const departments = await request(app.getHttpServer())
      .get('/api/departments')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    const itDepartment = departments.body.find(
      (department: { name: string }) => department.name === 'IT',
    );
    const outsider = await departmentTechnician(app, itDepartment.id, {
      name: 'Ian IT',
      email: 'ian.it@example.com',
    });

    const before = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    const refused = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: outsider.user.id })
      .expect(400);
    expect(refused.body.message).toBe(
      "Assignee must be a technician in the ticket's department",
    );

    const unchanged = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(unchanged.body).toEqual(before.body);
  });

  it('refuses to give the ticket to the technician who already has it', async () => {
    const { reporter, technician, admin, ticket } = await filedTicket(app);
    await assignAndResolve(app, ticket.id, {
      adminToken: admin.token,
      technicianToken: technician.token,
      assigneeId: technician.user.id,
    });

    const before = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    const refused = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(400);
    expect(refused.body.message).toBe(
      'Choose a different technician in the same department',
    );

    const unchanged = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(unchanged.body).toEqual(before.body);
    expect(unchanged.body.resolvedAt).toEqual(expect.any(String));
  });

  it('refuses to give a closed or rejected ticket to another technician', async () => {
    const { reporter, technician, admin, facilities, ticket } =
      await filedTicket(app);
    const rejected = await fileTicket(app, reporter.token, facilities.id, {
      title: 'Rejected tap',
    });
    const sam = await departmentTechnician(app, facilities.id, {
      name: 'Sam Facilities',
      email: 'sam.facilities@example.com',
    });

    await assignAndResolve(app, ticket.id, {
      adminToken: admin.token,
      technicianToken: technician.token,
      assigneeId: technician.user.id,
    });
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'CLOSED' })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${rejected.body.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);
    await app.get(PrismaService).ticket.update({
      where: { id: rejected.body.id },
      data: { status: TicketStatus.REJECTED },
    });

    const closedBefore = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    const rejectedBefore = await request(app.getHttpServer())
      .get(`/api/tickets/${rejected.body.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(closedBefore.body.nextAction).toEqual([]);
    expect(rejectedBefore.body.nextAction).toEqual([
      { action: 'return', status: 'OPEN' },
    ]);

    for (const id of [ticket.id, rejected.body.id]) {
      const refused = await request(app.getHttpServer())
        .patch(`/api/tickets/${id}/assign`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ assigneeId: sam.user.id })
        .expect(400);
      expect(refused.body.message).toBe(
        'A closed or rejected ticket cannot be given to someone else',
      );
    }

    const closedAfter = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    const rejectedAfter = await request(app.getHttpServer())
      .get(`/api/tickets/${rejected.body.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(closedAfter.body).toEqual(closedBefore.body);
    expect(rejectedAfter.body).toEqual(rejectedBefore.body);
    expect(closedAfter.body.status).toBe('CLOSED');
    expect(closedAfter.body.resolvedAt).toEqual(expect.any(String));
    expect(rejectedAfter.body.status).toBe('REJECTED');
    expect(rejectedAfter.body.assignee).toEqual({
      id: technician.user.id,
      name: 'Taylor Technician',
    });
  });

  it('refuses a reporter or the assignee who gives the ticket to someone else', async () => {
    const { reporter, technician, admin, facilities, ticket } =
      await filedTicket(app);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);
    const sam = await departmentTechnician(app, facilities.id, {
      name: 'Sam Facilities',
      email: 'sam.facilities@example.com',
    });

    for (const token of [reporter.token, technician.token]) {
      await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/assign`)
        .set('Authorization', `Bearer ${token}`)
        .send({ assigneeId: sam.user.id })
        .expect(403);
    }

    const unchanged = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(unchanged.body.status).toBe('ASSIGNED');
    expect(unchanged.body.assignee).toEqual({
      id: technician.user.id,
      name: 'Taylor Technician',
    });
    expect(unchanged.body.history).toHaveLength(2);
  });

  it('lets the assignee move an assigned ticket to in progress', async () => {
    const { technician, admin, ticket } = await filedTicket(app);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);

    const started = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'IN_PROGRESS' })
      .expect(200);

    expect(started.body.status).toBe('IN_PROGRESS');
    expect(started.body.nextAction).toEqual([
      { action: 'resolve', status: 'RESOLVED' },
    ]);
    expect(started.body.history.at(-1)).toEqual({
      id: expect.any(Number),
      fromStatus: 'ASSIGNED',
      toStatus: 'IN_PROGRESS',
      note: null,
      createdAt: expect.any(String),
      changedBy: { id: technician.user.id, name: 'Taylor Technician' },
    });
    expect(
      Number.isNaN(Date.parse(started.body.history.at(-1).createdAt)),
    ).toBe(false);

    const seen = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(200);
    expect(seen.body).toEqual(started.body);
  });

  it('lets the assignee resolve an in-progress ticket and record a note', async () => {
    const { reporter, technician, admin, ticket } = await filedTicket(app);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'IN_PROGRESS' })
      .expect(200);

    const working = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(200);
    expect(working.body.resolvedAt).toBeNull();

    const beforeResolve = Date.now();
    const resolved = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'RESOLVED', note: 'Replaced the washer' })
      .expect(200);
    const afterResolve = Date.now();

    expect(resolved.body.status).toBe('RESOLVED');
    expect(resolved.body.nextAction).toEqual([]);
    const resolvedAt = Date.parse(resolved.body.resolvedAt);
    expect(Number.isNaN(resolvedAt)).toBe(false);
    expect(resolvedAt).toBeGreaterThanOrEqual(beforeResolve);
    expect(resolvedAt).toBeLessThanOrEqual(afterResolve);
    expect(resolved.body.history.at(-1)).toEqual({
      id: expect.any(Number),
      fromStatus: 'IN_PROGRESS',
      toStatus: 'RESOLVED',
      note: 'Replaced the washer',
      createdAt: expect.any(String),
      changedBy: { id: technician.user.id, name: 'Taylor Technician' },
    });

    const seenByCreator = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(seenByCreator.body.nextAction).toEqual([
      { action: 'close', status: 'CLOSED' },
      { action: 'reopen', status: 'IN_PROGRESS' },
    ]);
    expect(seenByCreator.body.resolvedAt).toBe(resolved.body.resolvedAt);
  });

  it('lets the creator close a resolved ticket', async () => {
    const { reporter, technician, admin, ticket } = await filedTicket(app);
    await assignAndResolve(app, ticket.id, {
      adminToken: admin.token,
      technicianToken: technician.token,
      assigneeId: technician.user.id,
    });

    const resolved = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);

    const closed = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ status: 'CLOSED', note: 'The tap is fine now' })
      .expect(200);

    expect(closed.body.status).toBe('CLOSED');
    expect(closed.body.nextAction).toEqual([]);
    expect(closed.body.resolvedAt).toBe(resolved.body.resolvedAt);
    expect(closed.body.history.at(-1)).toEqual({
      id: expect.any(Number),
      fromStatus: 'RESOLVED',
      toStatus: 'CLOSED',
      note: 'The tap is fine now',
      createdAt: expect.any(String),
      changedBy: { id: reporter.user.id, name: 'Riley Reporter' },
    });
  });

  it('refuses anyone except the assignee from moving the ticket to in progress or resolved', async () => {
    const { reporter, technician, admin, ticket, facilities } =
      await filedTicket(app);
    const prisma = app.get(PrismaService);
    await prisma.user.create({
      data: {
        name: 'Sam Facilities',
        email: 'sam.facilities@example.com',
        password: await hash('password', 10),
        role: Role.TECHNICIAN,
        departmentId: facilities.id,
      },
    });
    const colleague = await signIn(app, 'sam.facilities@example.com');

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);

    for (const token of [reporter.token, admin.token]) {
      await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/status`)
        .set('Authorization', `Bearer ${token}`)
        .send({ status: 'IN_PROGRESS' })
        .expect(403);
    }
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${colleague.token}`)
      .send({ status: 'IN_PROGRESS' })
      .expect(404);

    const stillAssigned = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(stillAssigned.body.status).toBe('ASSIGNED');
    expect(stillAssigned.body.history).toHaveLength(2);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'IN_PROGRESS' })
      .expect(200);

    for (const token of [reporter.token, admin.token]) {
      await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/status`)
        .set('Authorization', `Bearer ${token}`)
        .send({ status: 'RESOLVED' })
        .expect(403);
    }

    const stillWorking = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(200);
    expect(stillWorking.body.status).toBe('IN_PROGRESS');
    expect(stillWorking.body.history).toHaveLength(3);
  });

  it('lets an admin close a resolved ticket', async () => {
    const { technician, admin, ticket } = await filedTicket(app);
    await assignAndResolve(app, ticket.id, {
      adminToken: admin.token,
      technicianToken: technician.token,
      assigneeId: technician.user.id,
    });

    const closed = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'CLOSED' })
      .expect(200);

    expect(closed.body.status).toBe('CLOSED');
    expect(closed.body.history.at(-1)).toMatchObject({
      fromStatus: 'RESOLVED',
      toStatus: 'CLOSED',
      note: null,
      changedBy: { id: admin.user.id, name: 'Avery Admin' },
    });
  });

  it('refuses anyone except the creator or an admin from closing a resolved ticket', async () => {
    const { reporter, technician, admin, ticket } = await filedTicket(app);
    await assignAndResolve(app, ticket.id, {
      adminToken: admin.token,
      technicianToken: technician.token,
      assigneeId: technician.user.id,
    });

    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'Other Reporter',
        email: 'other.reporter@example.com',
        password: 'password',
      })
      .expect(201);
    const other = await signIn(app, 'other.reporter@example.com');

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'CLOSED' })
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${other.token}`)
      .send({ status: 'CLOSED' })
      .expect(404);

    const stillResolved = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(stillResolved.body.status).toBe('RESOLVED');
    expect(stillResolved.body.history).toHaveLength(4);
  });

  it('lets the creator reopen a resolved ticket and clear the resolution', async () => {
    const { reporter, technician, admin, ticket } = await filedTicket(app);
    await assignAndResolve(app, ticket.id, {
      adminToken: admin.token,
      technicianToken: technician.token,
      assigneeId: technician.user.id,
    });

    const resolved = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(resolved.body.resolvedAt).toEqual(expect.any(String));

    const reopened = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ status: 'IN_PROGRESS', note: 'The tap is dripping again' })
      .expect(200);

    expect(reopened.body.status).toBe('IN_PROGRESS');
    expect(reopened.body.resolvedAt).toBeNull();
    expect(reopened.body.assignee).toEqual({
      id: technician.user.id,
      name: 'Taylor Technician',
    });
    expect(reopened.body.nextAction).toEqual([]);
    expect(reopened.body.history.at(-1)).toEqual({
      id: expect.any(Number),
      fromStatus: 'RESOLVED',
      toStatus: 'IN_PROGRESS',
      note: 'The tap is dripping again',
      createdAt: expect.any(String),
      changedBy: { id: reporter.user.id, name: 'Riley Reporter' },
    });

    const seenByAssignee = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(200);
    expect(seenByAssignee.body.status).toBe('IN_PROGRESS');
    expect(seenByAssignee.body.resolvedAt).toBeNull();
    expect(seenByAssignee.body.assignee).toEqual(reopened.body.assignee);
    expect(seenByAssignee.body.nextAction).toEqual([
      { action: 'resolve', status: 'RESOLVED' },
    ]);

    const beforeLatest = Date.now();
    const again = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'RESOLVED', note: 'Tightened the washer' })
      .expect(200);
    const afterLatest = Date.now();

    expect(again.body.status).toBe('RESOLVED');
    const latest = Date.parse(again.body.resolvedAt);
    expect(Number.isNaN(latest)).toBe(false);
    expect(latest).toBeGreaterThanOrEqual(beforeLatest);
    expect(latest).toBeLessThanOrEqual(afterLatest);
    expect(latest).toBeGreaterThanOrEqual(Date.parse(resolved.body.resolvedAt));
    expect(again.body.assignee).toEqual(reopened.body.assignee);
    expect(again.body.history.at(-1)).toMatchObject({
      fromStatus: 'IN_PROGRESS',
      toStatus: 'RESOLVED',
      note: 'Tightened the washer',
      changedBy: { id: technician.user.id, name: 'Taylor Technician' },
    });
  });

  it('lets an admin reopen a resolved ticket', async () => {
    const { technician, admin, ticket } = await filedTicket(app);
    await assignAndResolve(app, ticket.id, {
      adminToken: admin.token,
      technicianToken: technician.token,
      assigneeId: technician.user.id,
    });

    const resolved = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(resolved.body.nextAction).toEqual([
      { action: 'close', status: 'CLOSED' },
      { action: 'reopen', status: 'IN_PROGRESS' },
      { action: 'reassign', status: 'ASSIGNED' },
      { action: 'move', status: 'ASSIGNED' },
    ]);

    const reopened = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'IN_PROGRESS' })
      .expect(200);

    expect(reopened.body.status).toBe('IN_PROGRESS');
    expect(reopened.body.resolvedAt).toBeNull();
    expect(reopened.body.assignee).toEqual({
      id: technician.user.id,
      name: 'Taylor Technician',
    });
    expect(reopened.body.history.at(-1)).toMatchObject({
      fromStatus: 'RESOLVED',
      toStatus: 'IN_PROGRESS',
      note: null,
      changedBy: { id: admin.user.id, name: 'Avery Admin' },
    });
  });

  it('refuses anyone except the creator or an admin from reopening a resolved ticket', async () => {
    const { reporter, technician, admin, ticket, facilities } =
      await filedTicket(app);
    await assignAndResolve(app, ticket.id, {
      adminToken: admin.token,
      technicianToken: technician.token,
      assigneeId: technician.user.id,
    });

    const resolved = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(200);
    expect(resolved.body.nextAction).toEqual([]);

    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'Other Reporter',
        email: 'other.reporter@example.com',
        password: 'password',
      })
      .expect(201);
    const other = await signIn(app, 'other.reporter@example.com');

    const prisma = app.get(PrismaService);
    await prisma.user.create({
      data: {
        name: 'Sam Facilities',
        email: 'sam.facilities@example.com',
        password: await hash('password', 10),
        role: Role.TECHNICIAN,
        departmentId: facilities.id,
      },
    });
    const colleague = await signIn(app, 'sam.facilities@example.com');

    const refused = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'IN_PROGRESS' })
      .expect(403);
    expect(refused.body.message).toBe(
      'Only the creator or an admin can reopen this ticket',
    );
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${other.token}`)
      .send({ status: 'IN_PROGRESS' })
      .expect(404);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${colleague.token}`)
      .send({ status: 'IN_PROGRESS' })
      .expect(404);

    const stillResolved = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(stillResolved.body.status).toBe('RESOLVED');
    expect(stillResolved.body.resolvedAt).toBe(resolved.body.resolvedAt);
    expect(stillResolved.body.assignee).toEqual({
      id: technician.user.id,
      name: 'Taylor Technician',
    });
    expect(stillResolved.body.history).toHaveLength(4);
  });

  it('refuses to reopen a closed ticket', async () => {
    const { reporter, technician, admin, ticket } = await filedTicket(app);
    await assignAndResolve(app, ticket.id, {
      adminToken: admin.token,
      technicianToken: technician.token,
      assigneeId: technician.user.id,
    });
    const closed = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ status: 'CLOSED' })
      .expect(200);

    for (const token of [reporter.token, technician.token, admin.token]) {
      await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/status`)
        .set('Authorization', `Bearer ${token}`)
        .send({ status: 'IN_PROGRESS' })
        .expect(400);
    }

    const stillClosed = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(stillClosed.body.status).toBe('CLOSED');
    expect(stillClosed.body.resolvedAt).toBe(closed.body.resolvedAt);
    expect(stillClosed.body.nextAction).toEqual([]);
    expect(stillClosed.body.history).toHaveLength(5);
  });

  it('lets an admin reject an open ticket', async () => {
    const { reporter, admin, ticket } = await filedTicket(app);

    const openForCreator = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(openForCreator.body.status).toBe('OPEN');
    expect(openForCreator.body.nextAction).toEqual([]);

    const openForAdmin = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(openForAdmin.body.nextAction).toEqual([
      { action: 'reject', status: 'REJECTED' },
    ]);

    const rejected = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'REJECTED', note: 'Not a maintenance problem' })
      .expect(200);

    expect(rejected.body.status).toBe('REJECTED');
    expect(rejected.body.assignee).toBeNull();
    expect(rejected.body.resolvedAt).toBeNull();
    expect(rejected.body.nextAction).toEqual([
      { action: 'return', status: 'OPEN' },
    ]);
    expect(rejected.body.history).toHaveLength(2);
    expect(rejected.body.history.at(-1)).toEqual({
      id: expect.any(Number),
      fromStatus: 'OPEN',
      toStatus: 'REJECTED',
      note: 'Not a maintenance problem',
      createdAt: expect.any(String),
      changedBy: { id: admin.user.id, name: 'Avery Admin' },
    });

    const seenByCreator = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(seenByCreator.body.status).toBe('REJECTED');
    expect(seenByCreator.body.nextAction).toEqual([
      { action: 'return', status: 'OPEN' },
    ]);
    expect(seenByCreator.body.history).toEqual(rejected.body.history);
  });

  it('refuses a reporter from rejecting a ticket', async () => {
    const { reporter, technician, ticket } = await filedTicket(app);

    const refused = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ status: 'REJECTED' })
      .expect(403);
    expect(refused.body.message).toBe('Only an admin can reject this ticket');

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'REJECTED' })
      .expect(404);

    const stillOpen = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(stillOpen.body.status).toBe('OPEN');
    expect(stillOpen.body.nextAction).toEqual([]);
    expect(stillOpen.body.history).toHaveLength(1);
  });

  it('refuses to reject a ticket that is not open', async () => {
    const { reporter, technician, admin, facilities, ticket } =
      await filedTicket(app);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);

    for (const token of [reporter.token, admin.token, technician.token]) {
      await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/status`)
        .set('Authorization', `Bearer ${token}`)
        .send({ status: 'REJECTED' })
        .expect(400);
    }

    const assigned = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(assigned.body.status).toBe('ASSIGNED');
    expect(assigned.body.history).toHaveLength(2);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'IN_PROGRESS' })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'REJECTED' })
      .expect(400);

    const working = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(200);
    expect(working.body.status).toBe('IN_PROGRESS');
    expect(working.body.history).toHaveLength(3);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'RESOLVED' })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'REJECTED' })
      .expect(400);

    const resolved = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(resolved.body.status).toBe('RESOLVED');
    expect(resolved.body.history).toHaveLength(4);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ status: 'CLOSED' })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'REJECTED' })
      .expect(400);

    const closed = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(closed.body.status).toBe('CLOSED');
    expect(closed.body.history).toHaveLength(5);

    const second = await fileTicket(app, reporter.token, facilities.id);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${second.body.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'REJECTED' })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${second.body.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'REJECTED' })
      .expect(400);

    const rejected = await request(app.getHttpServer())
      .get(`/api/tickets/${second.body.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(rejected.body.status).toBe('REJECTED');
    expect(rejected.body.history).toHaveLength(2);
  });

  it('lets the creator send a rejected ticket back to open', async () => {
    const { reporter, admin, ticket } = await filedTicket(app);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'REJECTED' })
      .expect(200);

    const returned = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ status: 'OPEN', note: 'This is a real leak' })
      .expect(200);

    expect(returned.body.status).toBe('OPEN');
    expect(returned.body.assignee).toBeNull();
    expect(returned.body.resolvedAt).toBeNull();
    expect(returned.body.nextAction).toEqual([]);
    expect(returned.body.history.at(-1)).toEqual({
      id: expect.any(Number),
      fromStatus: 'REJECTED',
      toStatus: 'OPEN',
      note: 'This is a real leak',
      createdAt: expect.any(String),
      changedBy: { id: reporter.user.id, name: 'Riley Reporter' },
    });

    const seenByAdmin = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(seenByAdmin.body.status).toBe('OPEN');
    expect(seenByAdmin.body.nextAction).toEqual([
      { action: 'reject', status: 'REJECTED' },
    ]);
    expect(seenByAdmin.body.history).toEqual(returned.body.history);
  });

  it('lets an admin send a rejected ticket back to open', async () => {
    const { reporter, admin, ticket } = await filedTicket(app);

    const rejected = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'REJECTED' })
      .expect(200);
    expect(rejected.body.nextAction).toEqual([
      { action: 'return', status: 'OPEN' },
    ]);

    const returned = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'OPEN' })
      .expect(200);

    expect(returned.body.status).toBe('OPEN');
    expect(returned.body.nextAction).toEqual([
      { action: 'reject', status: 'REJECTED' },
    ]);
    expect(returned.body.history.at(-1)).toMatchObject({
      fromStatus: 'REJECTED',
      toStatus: 'OPEN',
      note: null,
      changedBy: { id: admin.user.id, name: 'Avery Admin' },
    });

    const seenByCreator = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(seenByCreator.body.status).toBe('OPEN');
    expect(seenByCreator.body.nextAction).toEqual([]);
  });

  it('refuses to return a closed ticket to open', async () => {
    const { reporter, technician, admin, ticket } = await filedTicket(app);
    await assignAndResolve(app, ticket.id, {
      adminToken: admin.token,
      technicianToken: technician.token,
      assigneeId: technician.user.id,
    });
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ status: 'CLOSED' })
      .expect(200);

    for (const token of [reporter.token, admin.token]) {
      await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/status`)
        .set('Authorization', `Bearer ${token}`)
        .send({ status: 'OPEN' })
        .expect(400);
    }

    const stillClosed = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(stillClosed.body.status).toBe('CLOSED');
    expect(stillClosed.body.nextAction).toEqual([]);
    expect(stillClosed.body.history).toHaveLength(5);
  });

  it('does not send a rejected ticket to in progress', async () => {
    const { reporter, admin, ticket } = await filedTicket(app);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'REJECTED' })
      .expect(200);

    for (const token of [reporter.token, admin.token]) {
      await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/status`)
        .set('Authorization', `Bearer ${token}`)
        .send({ status: 'IN_PROGRESS' })
        .expect(400);
    }

    const stillRejected = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(stillRejected.body.status).toBe('REJECTED');
    expect(stillRejected.body.resolvedAt).toBeNull();
    expect(stillRejected.body.history).toHaveLength(2);
  });

  it('keeps comments and photos when a resolved ticket is reopened', async () => {
    const { reporter, technician, admin, ticket } = await filedTicket(app);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'IN_PROGRESS' })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ body: 'Still dripping' })
      .expect(201);
    const photo = await postPhoto(app, ticket.id, technician.token, {
      bytes: Buffer.from('leak-photo'),
      name: 'leak.jpg',
      type: 'image/jpeg',
    }).expect(201);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'RESOLVED' })
      .expect(200);

    const blocked = await request(app.getHttpServer())
      .post(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ body: 'Too late' })
      .expect(400);
    expect(blocked.body.message).toBe('This ticket accepts no new comment');

    const resolvedPhotos = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(200);
    expect(resolvedPhotos.body.canAdd).toBe(true);
    expect(
      resolvedPhotos.body.photos.map((item: { id: number }) => item.id),
    ).toEqual([photo.body.id]);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ status: 'IN_PROGRESS' })
      .expect(200);

    const added = await request(app.getHttpServer())
      .post(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ body: 'Look again' })
      .expect(201);

    const thread = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(200);
    expect(thread.body.canComment).toBe(true);
    expect(
      thread.body.comments.map((comment: { body: string }) => comment.body),
    ).toEqual(['Still dripping', added.body.body]);

    const creatorPhotos = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(creatorPhotos.body.canAdd).toBe(false);

    const assigneePhotos = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(200);
    expect(assigneePhotos.body.canAdd).toBe(true);
    expect(
      assigneePhotos.body.photos.map((item: { id: number }) => item.id),
    ).toEqual([photo.body.id]);

    const another = await postPhoto(app, ticket.id, technician.token, {
      bytes: Buffer.from('second-photo'),
      name: 'again.png',
      type: 'image/png',
    }).expect(201);
    const after = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(200);
    expect(after.body.photos.map((item: { id: number }) => item.id)).toEqual([
      photo.body.id,
      another.body.id,
    ]);
  });

  it('refuses a status change that is not the next step', async () => {
    const { reporter, technician, admin, ticket } = await filedTicket(app);

    for (const status of ['IN_PROGRESS', 'RESOLVED', 'CLOSED', 'ASSIGNED']) {
      await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/status`)
        .set('Authorization', `Bearer ${reporter.token}`)
        .send({ status })
        .expect(400);
    }

    const stillOpen = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(stillOpen.body.status).toBe('OPEN');
    expect(stillOpen.body.history).toHaveLength(1);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);

    for (const status of ['RESOLVED', 'CLOSED', 'OPEN']) {
      await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/status`)
        .set('Authorization', `Bearer ${technician.token}`)
        .send({ status })
        .expect(400);
    }

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'IN_PROGRESS' })
      .expect(200);

    for (const status of ['IN_PROGRESS', 'CLOSED', 'ASSIGNED', 'OPEN']) {
      await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/status`)
        .set('Authorization', `Bearer ${technician.token}`)
        .send({ status })
        .expect(400);
    }

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'RESOLVED' })
      .expect(200);

    for (const status of ['ASSIGNED', 'OPEN', 'REJECTED']) {
      await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/status`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ status })
        .expect(400);
    }

    const stillResolved = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(stillResolved.body.status).toBe('RESOLVED');
    expect(stillResolved.body.history).toHaveLength(4);
  });

  it('refuses any status change after the ticket is closed', async () => {
    const { reporter, technician, admin, ticket } = await filedTicket(app);
    await assignAndResolve(app, ticket.id, {
      adminToken: admin.token,
      technicianToken: technician.token,
      assigneeId: technician.user.id,
    });
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ status: 'CLOSED' })
      .expect(200);

    for (const token of [reporter.token, technician.token, admin.token]) {
      for (const status of [
        'OPEN',
        'ASSIGNED',
        'IN_PROGRESS',
        'RESOLVED',
        'CLOSED',
      ]) {
        await request(app.getHttpServer())
          .patch(`/api/tickets/${ticket.id}/status`)
          .set('Authorization', `Bearer ${token}`)
          .send({ status })
          .expect(400);
      }
    }

    const closed = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(closed.body.status).toBe('CLOSED');
    expect(closed.body.history).toHaveLength(5);
  });

  it('lets the creator, the assignee, and an admin read the status history', async () => {
    const { reporter, technician, admin, ticket } = await filedTicket(app);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'IN_PROGRESS', note: 'On the way' })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'RESOLVED', note: 'Replaced the washer' })
      .expect(200);
    const closed = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ status: 'CLOSED' })
      .expect(200);

    for (const token of [reporter.token, technician.token, admin.token]) {
      const seen = await request(app.getHttpServer())
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(seen.body.history).toEqual(closed.body.history);
    }

    expect(
      closed.body.history.map((entry: { toStatus: string }) => entry.toStatus),
    ).toEqual(['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']);
  });

  it('hides the status history from a person who cannot see the ticket', async () => {
    const { technician, admin, ticket } = await filedTicket(app);
    await assignAndResolve(app, ticket.id, {
      adminToken: admin.token,
      technicianToken: technician.token,
      assigneeId: technician.user.id,
    });

    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'Other Reporter',
        email: 'other.reporter@example.com',
        password: 'password',
      })
      .expect(201);
    const other = await signIn(app, 'other.reporter@example.com');

    const itDepartment = (
      await request(app.getHttpServer())
        .get('/api/departments')
        .set('Authorization', `Bearer ${admin.token}`)
        .expect(200)
    ).body.find((department: { name: string }) => department.name === 'IT');
    await app.get(PrismaService).user.create({
      data: {
        name: 'Ian IT',
        email: 'ian.it@example.com',
        password: await hash('password', 10),
        role: Role.TECHNICIAN,
        departmentId: itDepartment.id,
      },
    });
    const ian = await signIn(app, 'ian.it@example.com');

    for (const token of [other.token, ian.token]) {
      await request(app.getHttpServer())
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(404);
    }

    const stillThere = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(200);
    expect(stillThere.body.history).toHaveLength(4);
  });

  it('does not apply a status change after the ticket has already moved on', async () => {
    const { reporter, technician, admin, ticket } = await filedTicket(app);
    await assignAndResolve(app, ticket.id, {
      adminToken: admin.token,
      technicianToken: technician.token,
      assigneeId: technician.user.id,
    });

    const [first, second] = await overlapStatusReads(app, () =>
      Promise.all([
        request(app.getHttpServer())
          .patch(`/api/tickets/${ticket.id}/status`)
          .set('Authorization', `Bearer ${reporter.token}`)
          .send({ status: 'CLOSED' }),
        request(app.getHttpServer())
          .patch(`/api/tickets/${ticket.id}/status`)
          .set('Authorization', `Bearer ${reporter.token}`)
          .send({ status: 'CLOSED' }),
      ]),
    );

    expect([first.status, second.status].sort()).toEqual([200, 400]);

    const closed = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(closed.body.status).toBe('CLOSED');
    expect(
      closed.body.history.filter(
        (entry: { toStatus: string }) => entry.toStatus === 'CLOSED',
      ),
    ).toHaveLength(1);
  });

  it('reports a missing ticket as not found', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));

    const admin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'admin@example.com', password: 'password' })
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/tickets/999999')
      .set('Authorization', `Bearer ${admin.body.access_token}`)
      .expect(404);

    await request(app.getHttpServer())
      .patch('/api/tickets/999999/status')
      .set('Authorization', `Bearer ${admin.body.access_token}`)
      .send({ status: 'IN_PROGRESS' })
      .expect(404);
  });

  it('returns an empty comment thread for the creator of an open ticket', async () => {
    const { reporter, ticket } = await filedTicket(app);

    const thread = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);

    expect(thread.body).toEqual({ comments: [], canComment: true });
  });

  it('hides the comment thread from a technician who is not the assignee', async () => {
    const { technician, ticket } = await filedTicket(app);

    const hidden = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(404);

    expect(hidden.body.message).toBe('Ticket not found');
  });

  it('hides the comment thread from a reporter who did not create the ticket', async () => {
    const { ticket } = await filedTicket(app);

    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'Other Reporter',
        email: 'other.reporter@example.com',
        password: 'password',
      })
      .expect(201);
    const other = await signIn(app, 'other.reporter@example.com');

    const hidden = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${other.token}`)
      .expect(404);

    expect(hidden.body.message).toBe('Ticket not found');
  });

  it('returns the thread with canComment false after the ticket is resolved', async () => {
    const { reporter, technician, admin, ticket } = await filedTicket(app);
    await assignAndResolve(app, ticket.id, {
      adminToken: admin.token,
      technicianToken: technician.token,
      assigneeId: technician.user.id,
    });

    const thread = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);

    expect(thread.body).toEqual({ comments: [], canComment: false });
  });

  it('refuses a comment thread request with no token', async () => {
    const { ticket } = await filedTicket(app);

    await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/comments`)
      .expect(401);
  });

  it('lets the creator, the assignee, and an admin comment while the ticket is open, assigned, or in progress', async () => {
    const { reporter, technician, admin, facilities, ticket } =
      await filedTicket(app);
    const posted: { id: number }[] = [];

    const first = await request(app.getHttpServer())
      .post(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ body: 'Still dripping' })
      .expect(201);
    expect(first.body).toEqual({
      id: expect.any(Number),
      body: 'Still dripping',
      createdAt: expect.any(String),
      author: { id: reporter.user.id, name: 'Riley Reporter' },
    });
    expect(Number.isNaN(Date.parse(first.body.createdAt))).toBe(false);
    posted.push(first.body);

    const second = await request(app.getHttpServer())
      .post(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ body: 'Still dripping tonight' })
      .expect(201);
    posted.push(second.body);

    const adminOnOpen = await request(app.getHttpServer())
      .post(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ body: 'I will send someone' })
      .expect(201);
    expect(adminOnOpen.body.author).toEqual({
      id: admin.user.id,
      name: 'Avery Admin',
    });
    posted.push(adminOnOpen.body);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);

    const assigned = await request(app.getHttpServer())
      .post(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ body: 'On my way' })
      .expect(201);
    expect(assigned.body.author).toEqual({
      id: technician.user.id,
      name: 'Taylor Technician',
    });
    posted.push(assigned.body);

    const creatorOnAssigned = await request(app.getHttpServer())
      .post(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ body: 'The drip is worse' })
      .expect(201);
    posted.push(creatorOnAssigned.body);

    const adminOnAssigned = await request(app.getHttpServer())
      .post(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ body: 'Keep me posted' })
      .expect(201);
    posted.push(adminOnAssigned.body);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'IN_PROGRESS' })
      .expect(200);

    const creatorWorking = await request(app.getHttpServer())
      .post(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ body: 'Any update' })
      .expect(201);
    posted.push(creatorWorking.body);

    const assigneeWorking = await request(app.getHttpServer())
      .post(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ body: 'Replacing the washer' })
      .expect(201);
    posted.push(assigneeWorking.body);

    const adminWorking = await request(app.getHttpServer())
      .post(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ body: 'Thanks' })
      .expect(201);
    posted.push(adminWorking.body);

    const other = await fileTicket(app, reporter.token, facilities.id, {
      title: 'Broken light',
    });
    const elsewhere = await request(app.getHttpServer())
      .post(`/api/tickets/${other.body.id}/comments`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ body: 'This one stays dark' })
      .expect(201);

    const thread = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);

    expect(thread.body.canComment).toBe(true);
    expect(thread.body.comments).toEqual(posted);
    expect(thread.body.comments[1].id).toBe(second.body.id);
    for (const comment of thread.body.comments) {
      expect(comment.author.name).toEqual(expect.any(String));
      expect(Number.isNaN(Date.parse(comment.createdAt))).toBe(false);
    }
    expect(
      thread.body.comments.map((comment: { id: number }) => comment.id),
    ).not.toContain(elsewhere.body.id);
  });

  it('hides comment creation from a technician who is not the assignee', async () => {
    const { technician, ticket } = await filedTicket(app);

    const hidden = await request(app.getHttpServer())
      .post(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ body: 'I can see this' })
      .expect(404);

    expect(hidden.body.message).toBe('Ticket not found');
  });

  it('refuses a comment once the ticket is resolved, closed, or rejected', async () => {
    const { reporter, technician, admin, facilities, ticket } =
      await filedTicket(app);
    await assignAndResolve(app, ticket.id, {
      adminToken: admin.token,
      technicianToken: technician.token,
      assigneeId: technician.user.id,
    });

    const resolved = await request(app.getHttpServer())
      .post(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ body: 'Too late' })
      .expect(400);
    expect(resolved.body.message).toBe('This ticket accepts no new comment');

    const resolvedThread = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(resolvedThread.body).toEqual({
      comments: [],
      canComment: false,
    });

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ status: 'CLOSED' })
      .expect(200);

    const closed = await request(app.getHttpServer())
      .post(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ body: 'Too late' })
      .expect(400);
    expect(closed.body.message).toBe('This ticket accepts no new comment');

    const closedThread = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(closedThread.body).toEqual({
      comments: [],
      canComment: false,
    });

    const rejectedTicket = await fileTicket(
      app,
      reporter.token,
      facilities.id,
      { title: 'Broken light' },
    );
    await app.get(PrismaService).ticket.update({
      where: { id: rejectedTicket.body.id },
      data: { status: TicketStatus.REJECTED },
    });

    const rejected = await request(app.getHttpServer())
      .post(`/api/tickets/${rejectedTicket.body.id}/comments`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ body: 'Too late' })
      .expect(400);
    expect(rejected.body.message).toBe('This ticket accepts no new comment');

    const rejectedThread = await request(app.getHttpServer())
      .get(`/api/tickets/${rejectedTicket.body.id}/comments`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(rejectedThread.body).toEqual({
      comments: [],
      canComment: false,
    });
  });

  it('refuses a comment that is only whitespace', async () => {
    const { reporter, ticket } = await filedTicket(app);

    const before = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ body: '   ' })
      .expect(400);

    const after = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/comments`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);

    expect(after.body).toEqual(before.body);
  });

  it('refuses a comment with no token', async () => {
    const { ticket } = await filedTicket(app);

    await request(app.getHttpServer())
      .post(`/api/tickets/${ticket.id}/comments`)
      .send({ body: 'Still dripping' })
      .expect(401);
  });

  it('returns an empty photo list for the assignee of an assigned ticket', async () => {
    const { reporter, technician, admin, ticket } = await filedTicket(app);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);

    const assigneeList = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(200);
    expect(assigneeList.body).toEqual({
      photos: [],
      canAdd: true,
      canRemove: false,
    });

    const creatorList = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(creatorList.body).toEqual({
      photos: [],
      canAdd: false,
      canRemove: false,
    });

    const adminList = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(adminList.body).toEqual({
      photos: [],
      canAdd: false,
      canRemove: true,
    });
  });

  it('reports add and remove from the ticket status', async () => {
    const { reporter, technician, admin, facilities, ticket } =
      await filedTicket(app);

    const openList = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(openList.body).toEqual({
      photos: [],
      canAdd: false,
      canRemove: false,
    });

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'IN_PROGRESS' })
      .expect(200);

    const inProgress = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(200);
    expect(inProgress.body.canAdd).toBe(true);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${technician.token}`)
      .send({ status: 'RESOLVED' })
      .expect(200);

    const resolved = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(200);
    expect(resolved.body.canAdd).toBe(true);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ status: 'CLOSED' })
      .expect(200);

    const closed = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(200);
    expect(closed.body).toEqual({
      photos: [],
      canAdd: false,
      canRemove: false,
    });

    const closedAdmin = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(closedAdmin.body.canRemove).toBe(true);

    const rejectedTicket = await fileTicket(
      app,
      reporter.token,
      facilities.id,
      {
        title: 'Broken light',
      },
    );
    await app.get(PrismaService).ticket.update({
      where: { id: rejectedTicket.body.id },
      data: { status: TicketStatus.REJECTED },
    });

    const rejected = await request(app.getHttpServer())
      .get(`/api/tickets/${rejectedTicket.body.id}/photos`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(rejected.body).toEqual({
      photos: [],
      canAdd: false,
      canRemove: false,
    });
  });

  it('hides photos from someone who cannot see the ticket', async () => {
    const { technician, ticket } = await filedTicket(app);

    const hiddenTechnician = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(404);
    expect(hiddenTechnician.body.message).toBe('Ticket not found');

    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'Other Reporter',
        email: 'other.reporter@example.com',
        password: 'password',
      })
      .expect(201);
    const other = await signIn(app, 'other.reporter@example.com');

    const hiddenReporter = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .set('Authorization', `Bearer ${other.token}`)
      .expect(404);
    expect(hiddenReporter.body.message).toBe('Ticket not found');
  });

  it('refuses a photo list request with no token', async () => {
    const { ticket } = await filedTicket(app);

    await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .expect(401);
  });

  it('lets the assignee add a photo and read the same bytes back', async () => {
    const { technician, admin, facilities, reporter, ticket } =
      await filedTicket(app);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);

    const firstBytes = Buffer.from('leak-photo');
    const first = await postPhoto(app, ticket.id, technician.token, {
      bytes: firstBytes,
      name: 'leak.jpg',
      type: 'image/jpeg',
    }).expect(201);
    expect(first.body).toEqual({
      id: expect.any(Number),
      fileName: 'leak.jpg',
      createdAt: expect.any(String),
    });
    expect(Number.isNaN(Date.parse(first.body.createdAt))).toBe(false);

    const read = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos/${first.body.id}`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(200);
    expect(read.headers['content-type']).toMatch(/image\/jpeg/);
    expect(Buffer.compare(read.body, firstBytes)).toBe(0);

    const second = await postPhoto(app, ticket.id, technician.token, {
      bytes: Buffer.from('second-photo'),
      name: 'after.png',
      type: 'image/png',
    }).expect(201);

    const otherTicket = await fileTicket(app, reporter.token, facilities.id, {
      title: 'Broken light',
    });
    await request(app.getHttpServer())
      .patch(`/api/tickets/${otherTicket.body.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);
    const elsewhere = await postPhoto(
      app,
      otherTicket.body.id,
      technician.token,
      {
        bytes: Buffer.from('other-photo'),
        name: 'other.gif',
        type: 'image/gif',
      },
    ).expect(201);

    const listed = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(200);
    expect(listed.body.photos.map((photo: { id: number }) => photo.id)).toEqual(
      [first.body.id, second.body.id],
    );
    expect(
      listed.body.photos.map((photo: { id: number }) => photo.id),
    ).not.toContain(elsewhere.body.id);
  });

  it('lets the current assignee add a photo when their role is no longer technician', async () => {
    const { technician, admin, ticket } = await filedTicket(app);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);

    await app.get(PrismaService).user.update({
      where: { id: technician.user.id },
      data: { role: Role.REPORTER },
    });
    const assignee = await signIn(app, 'technician@example.com');

    const created = await postPhoto(app, ticket.id, assignee.token, {
      bytes: Buffer.from('still-the-assignee'),
      name: 'still.jpg',
      type: 'image/jpeg',
    }).expect(201);
    expect(created.body.fileName).toBe('still.jpg');

    const listed = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .set('Authorization', `Bearer ${assignee.token}`)
      .expect(200);
    expect(listed.body.canAdd).toBe(true);
    expect(listed.body.canRemove).toBe(false);
    expect(listed.body.photos).toEqual([
      {
        id: created.body.id,
        fileName: 'still.jpg',
        createdAt: created.body.createdAt,
      },
    ]);
  });

  it('refuses a photo from the creator, a non-image, and a file over 5 MB', async () => {
    const { reporter, technician, admin, ticket } = await filedTicket(app);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);

    const before = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);

    const creator = await postPhoto(app, ticket.id, reporter.token, {
      bytes: Buffer.from('nope'),
      name: 'leak.jpg',
      type: 'image/jpeg',
    }).expect(400);
    expect(creator.body.message).toBe('This ticket accepts no photo');

    const text = await postPhoto(app, ticket.id, technician.token, {
      bytes: Buffer.from('notes'),
      name: 'notes.txt',
      type: 'text/plain',
    }).expect(400);
    expect(text.body.message).toBe('Only an image can be added');

    const oversized = await postPhoto(app, ticket.id, technician.token, {
      bytes: Buffer.alloc(5 * 1024 * 1024 + 1),
      name: 'big.jpg',
      type: 'image/jpeg',
    }).expect(400);
    expect(oversized.body.message).toBe('A photo over 5 MB is refused');

    const exact = await postPhoto(app, ticket.id, technician.token, {
      bytes: Buffer.alloc(5 * 1024 * 1024),
      name: 'exact.jpg',
      type: 'image/jpeg',
    }).expect(201);
    expect(exact.body.fileName).toBe('exact.jpg');

    const after = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(after.body.photos).toEqual([
      {
        id: exact.body.id,
        fileName: 'exact.jpg',
        createdAt: exact.body.createdAt,
      },
    ]);
    expect(before.body.photos).toEqual([]);
  });

  it('accepts no new photo on an open, rejected, or closed ticket', async () => {
    const { reporter, technician, admin, facilities, ticket } =
      await filedTicket(app);

    const hidden = await postPhoto(app, ticket.id, technician.token, {
      bytes: Buffer.from('hidden'),
      name: 'hidden.jpg',
      type: 'image/jpeg',
    }).expect(404);
    expect(hidden.body.message).toBe('Ticket not found');

    const open = await postPhoto(app, ticket.id, reporter.token, {
      bytes: Buffer.from('open'),
      name: 'open.jpg',
      type: 'image/jpeg',
    }).expect(400);
    expect(open.body.message).toBe('This ticket accepts no photo');

    const rejectedTicket = await fileTicket(
      app,
      reporter.token,
      facilities.id,
      {
        title: 'Broken light',
      },
    );
    await app.get(PrismaService).ticket.update({
      where: { id: rejectedTicket.body.id },
      data: { status: TicketStatus.REJECTED },
    });
    const rejected = await postPhoto(
      app,
      rejectedTicket.body.id,
      reporter.token,
      {
        bytes: Buffer.from('rejected'),
        name: 'rejected.jpg',
        type: 'image/jpeg',
      },
    ).expect(400);
    expect(rejected.body.message).toBe('This ticket accepts no photo');

    await assignAndResolve(app, ticket.id, {
      adminToken: admin.token,
      technicianToken: technician.token,
      assigneeId: technician.user.id,
    });
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ status: 'CLOSED' })
      .expect(200);
    const closed = await postPhoto(app, ticket.id, technician.token, {
      bytes: Buffer.from('closed'),
      name: 'closed.jpg',
      type: 'image/jpeg',
    }).expect(400);
    expect(closed.body.message).toBe('This ticket accepts no photo');
  });

  it('hides photo upload and bytes from someone who cannot see the ticket', async () => {
    const { technician, admin, ticket } = await filedTicket(app);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);
    const created = await postPhoto(app, ticket.id, technician.token, {
      bytes: Buffer.from('leak-photo'),
      name: 'leak.jpg',
      type: 'image/jpeg',
    }).expect(201);

    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'Other Reporter',
        email: 'other.reporter@example.com',
        password: 'password',
      })
      .expect(201);
    const other = await signIn(app, 'other.reporter@example.com');

    const hiddenUpload = await postPhoto(app, ticket.id, other.token, {
      bytes: Buffer.from('hidden'),
      name: 'hidden.jpg',
      type: 'image/jpeg',
    }).expect(404);
    expect(hiddenUpload.body.message).toBe('Ticket not found');

    const hiddenBytes = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos/${created.body.id}`)
      .set('Authorization', `Bearer ${other.token}`)
      .expect(404);
    expect(hiddenBytes.body.message).toBe('Ticket not found');

    const missing = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos/999999`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(404);
    expect(missing.body.message).toBe('Ticket not found');
  });

  it('refuses a photo upload and a photo read with no token', async () => {
    const { technician, admin, ticket } = await filedTicket(app);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);
    const created = await postPhoto(app, ticket.id, technician.token, {
      bytes: Buffer.from('leak-photo'),
      name: 'leak.jpg',
      type: 'image/jpeg',
    }).expect(201);

    await request(app.getHttpServer())
      .post(`/api/tickets/${ticket.id}/photos`)
      .expect(401);
    await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos/${created.body.id}`)
      .expect(401);
  });

  it('lets an admin remove a photo after the ticket is closed', async () => {
    const { reporter, technician, admin, ticket } = await filedTicket(app);
    await assignAndResolve(app, ticket.id, {
      adminToken: admin.token,
      technicianToken: technician.token,
      assigneeId: technician.user.id,
    });
    const created = await postPhoto(app, ticket.id, technician.token, {
      bytes: Buffer.from('done'),
      name: 'done.jpg',
      type: 'image/jpeg',
    }).expect(201);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/status`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ status: 'CLOSED' })
      .expect(200);

    const assignee = await request(app.getHttpServer())
      .delete(`/api/tickets/${ticket.id}/photos/${created.body.id}`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(403);
    expect(assignee.body.message).toBe('Only an admin can remove a photo');

    const creator = await request(app.getHttpServer())
      .delete(`/api/tickets/${ticket.id}/photos/${created.body.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(403);
    expect(creator.body.message).toBe('Only an admin can remove a photo');

    const stillThere = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(stillThere.body.photos).toEqual([
      {
        id: created.body.id,
        fileName: 'done.jpg',
        createdAt: created.body.createdAt,
      },
    ]);
    expect(stillThere.body.canRemove).toBe(true);

    await request(app.getHttpServer())
      .delete(`/api/tickets/${ticket.id}/photos/${created.body.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(204);

    const after = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(after.body.photos).toEqual([]);

    await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos/${created.body.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(404);
  });

  it('hides photo removal from someone who cannot see the ticket', async () => {
    const { technician, admin, ticket } = await filedTicket(app);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);
    const created = await postPhoto(app, ticket.id, technician.token, {
      bytes: Buffer.from('leak-photo'),
      name: 'leak.jpg',
      type: 'image/jpeg',
    }).expect(201);

    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'Other Reporter',
        email: 'other.reporter@example.com',
        password: 'password',
      })
      .expect(201);
    const other = await signIn(app, 'other.reporter@example.com');

    const hidden = await request(app.getHttpServer())
      .delete(`/api/tickets/${ticket.id}/photos/${created.body.id}`)
      .set('Authorization', `Bearer ${other.token}`)
      .expect(404);
    expect(hidden.body.message).toBe('Ticket not found');

    await request(app.getHttpServer())
      .delete(`/api/tickets/${ticket.id}/photos/${created.body.id}`)
      .expect(401);

    const listed = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}/photos`)
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(200);
    expect(listed.body.photos).toHaveLength(1);
  });

  it('lets the creator correct an open ticket and keeps the priority', async () => {
    const { reporter, ticket } = await filedTicket(app);
    const departments = await request(app.getHttpServer())
      .get('/api/departments')
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    const electrical = departments.body.find(
      (department: { name: string }) => department.name === 'Electrical',
    );

    const corrected = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({
        title: 'Burst pipe',
        description: 'Water across the floor',
        location: 'Block B',
        departmentId: electrical.id,
      })
      .expect(200);

    expect(corrected.body).toMatchObject({
      title: 'Burst pipe',
      description: 'Water across the floor',
      location: 'Block B',
      priority: 'MEDIUM',
      status: 'OPEN',
      department: { id: electrical.id, name: 'Electrical' },
      editable: {
        title: true,
        description: true,
        location: true,
        department: true,
        priority: false,
      },
    });

    const seen = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(seen.body).toEqual(corrected.body);
  });

  it('refuses a creator who sends a priority, and writes nothing', async () => {
    const { reporter, ticket } = await filedTicket(app);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ title: 'Burst pipe', priority: 'HIGH' })
      .expect(403);

    const seen = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(seen.body.title).toBe('Leaking tap');
    expect(seen.body.priority).toBe('MEDIUM');
  });

  it('hides a correction from another reporter', async () => {
    const { ticket } = await filedTicket(app);
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'Other Reporter',
        email: 'other.reporter@example.com',
        password: 'password',
      })
      .expect(201);
    const other = await signIn(app, 'other.reporter@example.com');

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${other.token}`)
      .send({ title: 'Burst pipe' })
      .expect(404);
  });

  it('lets an admin set the priority and the department while the ticket is open', async () => {
    const { admin, facilities, ticket } = await filedTicket(app);
    const departments = await request(app.getHttpServer())
      .get('/api/departments')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    const electrical = departments.body.find(
      (department: { name: string }) => department.name === 'Electrical',
    );

    const prioritized = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ priority: 'URGENT' })
      .expect(200);
    expect(prioritized.body).toMatchObject({
      priority: 'URGENT',
      department: { id: facilities.id, name: 'Facilities' },
      editable: {
        title: false,
        description: false,
        location: false,
        department: true,
        priority: true,
      },
    });

    const moved = await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ departmentId: electrical.id })
      .expect(200);
    expect(moved.body).toMatchObject({
      priority: 'URGENT',
      department: { id: electrical.id, name: 'Electrical' },
    });
  });

  it('refuses an admin edit of the title', async () => {
    const { admin, ticket } = await filedTicket(app);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Burst pipe' })
      .expect(403);

    const seen = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(seen.body.title).toBe('Leaking tap');
  });

  it('refuses a correction once the ticket has an assignee', async () => {
    const { reporter, technician, admin, ticket } = await filedTicket(app);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ title: 'Burst pipe' })
      .expect(400);
    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ priority: 'HIGH' })
      .expect(400);

    const seen = await request(app.getHttpServer())
      .get(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(seen.body.title).toBe('Leaking tap');
    expect(seen.body.priority).toBe('MEDIUM');
    expect(seen.body.status).toBe('ASSIGNED');
  });

  it('refuses an empty correction', async () => {
    const { reporter, ticket } = await filedTicket(app);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({})
      .expect(400);
  });

  describe('Move a ticket to another department', () => {
    it('lets an admin move an assigned ticket to a technician in the new department', async () => {
      const { reporter, technician, admin, facilities, ticket } =
        await filedTicket(app);
      const itDepartment = await departmentNamed(app, admin.token, 'IT');
      const ian = await makeTechnician(app, {
        name: 'Ian IT',
        email: 'ian.it@example.com',
        departmentId: itDepartment.id,
      });

      await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/assign`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ assigneeId: technician.user.id })
        .expect(200);

      const before = await request(app.getHttpServer())
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .expect(200);
      expect(before.body.nextAction).toEqual([
        { action: 'reassign', status: 'ASSIGNED' },
        { action: 'move', status: 'ASSIGNED' },
      ]);

      const moved = await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/move`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ departmentId: itDepartment.id, assigneeId: ian.id })
        .expect(200);

      expect(moved.body).toMatchObject({
        status: 'ASSIGNED',
        assignee: { id: ian.id, name: 'Ian IT' },
        department: { id: itDepartment.id, name: 'IT' },
        resolvedAt: null,
        nextAction: [
          { action: 'reassign', status: 'ASSIGNED' },
          { action: 'move', status: 'ASSIGNED' },
        ],
      });
      expect(moved.body.history).toEqual([
        ...before.body.history,
        {
          id: expect.any(Number),
          fromStatus: 'ASSIGNED',
          toStatus: 'ASSIGNED',
          note: null,
          createdAt: expect.any(String),
          changedBy: { id: admin.user.id, name: 'Avery Admin' },
        },
      ]);

      await request(app.getHttpServer())
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${technician.token}`)
        .expect(404);

      const ianSession = await signIn(app, 'ian.it@example.com');
      const seenByNewAssignee = await request(app.getHttpServer())
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${ianSession.token}`)
        .expect(200);
      expect(seenByNewAssignee.body).toMatchObject({
        status: 'ASSIGNED',
        assignee: { id: ian.id, name: 'Ian IT' },
        department: { id: itDepartment.id, name: 'IT' },
        nextAction: [{ action: 'start', status: 'IN_PROGRESS' }],
      });

      const seenByCreator = await request(app.getHttpServer())
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${reporter.token}`)
        .expect(200);
      expect(seenByCreator.body).toMatchObject({
        status: 'ASSIGNED',
        department: { id: itDepartment.id, name: 'IT' },
        assignee: { id: ian.id, name: 'Ian IT' },
        nextAction: [],
      });
      expect(seenByCreator.body.department.id).not.toBe(facilities.id);
    });

    it('lets an admin move an in-progress ticket, which becomes assigned', async () => {
      const { technician, admin, ticket } = await filedTicket(app);
      const itDepartment = await departmentNamed(app, admin.token, 'IT');
      const ian = await makeTechnician(app, {
        name: 'Ian IT',
        email: 'ian.it@example.com',
        departmentId: itDepartment.id,
      });

      await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/assign`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ assigneeId: technician.user.id })
        .expect(200);
      await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/status`)
        .set('Authorization', `Bearer ${technician.token}`)
        .send({ status: 'IN_PROGRESS' })
        .expect(200);

      const working = await request(app.getHttpServer())
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .expect(200);
      expect(working.body.nextAction).toEqual([
        { action: 'reassign', status: 'ASSIGNED' },
        { action: 'move', status: 'ASSIGNED' },
      ]);
      expect(working.body.resolvedAt).toBeNull();

      const moved = await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/move`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ departmentId: itDepartment.id, assigneeId: ian.id })
        .expect(200);

      expect(moved.body).toMatchObject({
        status: 'ASSIGNED',
        resolvedAt: null,
        assignee: { id: ian.id, name: 'Ian IT' },
        department: { id: itDepartment.id, name: 'IT' },
      });
      expect(moved.body.history.at(-1)).toEqual({
        id: expect.any(Number),
        fromStatus: 'IN_PROGRESS',
        toStatus: 'ASSIGNED',
        note: null,
        createdAt: expect.any(String),
        changedBy: { id: admin.user.id, name: 'Avery Admin' },
      });
    });

    it('lets an admin move a resolved ticket and clears the recorded resolution', async () => {
      const { reporter, technician, admin, ticket } = await filedTicket(app);
      const itDepartment = await departmentNamed(app, admin.token, 'IT');
      const ian = await makeTechnician(app, {
        name: 'Ian IT',
        email: 'ian.it@example.com',
        departmentId: itDepartment.id,
      });
      await assignAndResolve(app, ticket.id, {
        adminToken: admin.token,
        technicianToken: technician.token,
        assigneeId: technician.user.id,
      });

      const resolved = await request(app.getHttpServer())
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .expect(200);
      expect(resolved.body.resolvedAt).toEqual(expect.any(String));
      expect(resolved.body.nextAction).toEqual([
        { action: 'close', status: 'CLOSED' },
        { action: 'reopen', status: 'IN_PROGRESS' },
        { action: 'reassign', status: 'ASSIGNED' },
        { action: 'move', status: 'ASSIGNED' },
      ]);

      const seenByCreator = await request(app.getHttpServer())
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${reporter.token}`)
        .expect(200);
      expect(seenByCreator.body.nextAction).toEqual([
        { action: 'close', status: 'CLOSED' },
        { action: 'reopen', status: 'IN_PROGRESS' },
      ]);

      const moved = await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/move`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ departmentId: itDepartment.id, assigneeId: ian.id })
        .expect(200);

      expect(moved.body.status).toBe('ASSIGNED');
      expect(moved.body.resolvedAt).toBeNull();
      expect(moved.body.assignee).toEqual({ id: ian.id, name: 'Ian IT' });
      expect(moved.body.department).toEqual({
        id: itDepartment.id,
        name: 'IT',
      });
      expect(moved.body.history.at(-1)).toEqual({
        id: expect.any(Number),
        fromStatus: 'RESOLVED',
        toStatus: 'ASSIGNED',
        note: null,
        createdAt: expect.any(String),
        changedBy: { id: admin.user.id, name: 'Avery Admin' },
      });
    });

    it('refuses to move a ticket into the department it is already in', async () => {
      const { technician, admin, facilities, ticket } = await filedTicket(app);
      const colleague = await makeTechnician(app, {
        name: 'Sam Facilities',
        email: 'sam.facilities@example.com',
        departmentId: facilities.id,
      });

      await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/assign`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ assigneeId: technician.user.id })
        .expect(200);

      const before = await request(app.getHttpServer())
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .expect(200);

      for (const assigneeId of [technician.user.id, colleague.id]) {
        await request(app.getHttpServer())
          .patch(`/api/tickets/${ticket.id}/move`)
          .set('Authorization', `Bearer ${admin.token}`)
          .send({ departmentId: facilities.id, assigneeId })
          .expect(400);
      }

      const after = await request(app.getHttpServer())
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .expect(200);
      expect(after.body).toEqual(before.body);
    });

    it('refuses a technician who is not in the new department', async () => {
      const { technician, admin, facilities, ticket } = await filedTicket(app);
      const itDepartment = await departmentNamed(app, admin.token, 'IT');
      const electrical = await departmentNamed(app, admin.token, 'Electrical');
      const sam = await makeTechnician(app, {
        name: 'Sam Electrical',
        email: 'sam.electrical@example.com',
        departmentId: electrical.id,
      });

      await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/assign`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ assigneeId: technician.user.id })
        .expect(200);

      const before = await request(app.getHttpServer())
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .expect(200);

      for (const assigneeId of [technician.user.id, sam.id]) {
        await request(app.getHttpServer())
          .patch(`/api/tickets/${ticket.id}/move`)
          .set('Authorization', `Bearer ${admin.token}`)
          .send({ departmentId: itDepartment.id, assigneeId })
          .expect(400);
      }

      const after = await request(app.getHttpServer())
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .expect(200);
      expect(after.body).toEqual(before.body);
      expect(after.body.department).toEqual({
        id: facilities.id,
        name: 'Facilities',
      });
      expect(after.body.assignee).toEqual({
        id: technician.user.id,
        name: 'Taylor Technician',
      });
    });

    it('refuses to move a closed ticket', async () => {
      const { reporter, technician, admin, ticket } = await filedTicket(app);
      const itDepartment = await departmentNamed(app, admin.token, 'IT');
      const ian = await makeTechnician(app, {
        name: 'Ian IT',
        email: 'ian.it@example.com',
        departmentId: itDepartment.id,
      });
      await assignAndResolve(app, ticket.id, {
        adminToken: admin.token,
        technicianToken: technician.token,
        assigneeId: technician.user.id,
      });
      await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/status`)
        .set('Authorization', `Bearer ${reporter.token}`)
        .send({ status: 'CLOSED' })
        .expect(200);

      const before = await request(app.getHttpServer())
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .expect(200);
      expect(before.body.status).toBe('CLOSED');
      expect(before.body.nextAction).toEqual([]);

      await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/move`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ departmentId: itDepartment.id, assigneeId: ian.id })
        .expect(400);

      const after = await request(app.getHttpServer())
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .expect(200);
      expect(after.body).toEqual(before.body);
    });

    it('refuses to move a rejected ticket', async () => {
      const { admin, ticket } = await filedTicket(app);
      const itDepartment = await departmentNamed(app, admin.token, 'IT');
      const ian = await makeTechnician(app, {
        name: 'Ian IT',
        email: 'ian.it@example.com',
        departmentId: itDepartment.id,
      });
      await app.get(PrismaService).ticket.update({
        where: { id: ticket.id },
        data: { status: TicketStatus.REJECTED },
      });

      const before = await request(app.getHttpServer())
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .expect(200);
      expect(before.body.status).toBe('REJECTED');
      expect(before.body.nextAction).toEqual([
        { action: 'return', status: 'OPEN' },
      ]);

      await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/move`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ departmentId: itDepartment.id, assigneeId: ian.id })
        .expect(400);

      const after = await request(app.getHttpServer())
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .expect(200);
      expect(after.body).toEqual(before.body);
    });

    it('changes the department of an open ticket without a new assignee', async () => {
      const { admin, ticket } = await filedTicket(app);
      const electrical = await departmentNamed(app, admin.token, 'Electrical');
      const sam = await makeTechnician(app, {
        name: 'Sam Electrical',
        email: 'sam.electrical@example.com',
        departmentId: electrical.id,
      });

      const corrected = await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ departmentId: electrical.id })
        .expect(200);
      expect(corrected.body).toMatchObject({
        status: 'OPEN',
        assignee: null,
        department: { id: electrical.id, name: 'Electrical' },
        nextAction: [{ action: 'reject', status: 'REJECTED' }],
      });

      await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/move`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ departmentId: electrical.id, assigneeId: sam.id })
        .expect(400);

      const after = await request(app.getHttpServer())
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .expect(200);
      expect(after.body).toEqual(corrected.body);
    });

    it('refuses a reporter or a technician who moves the ticket', async () => {
      const { reporter, technician, admin, ticket } = await filedTicket(app);
      const itDepartment = await departmentNamed(app, admin.token, 'IT');
      const ian = await makeTechnician(app, {
        name: 'Ian IT',
        email: 'ian.it@example.com',
        departmentId: itDepartment.id,
      });
      await request(app.getHttpServer())
        .patch(`/api/tickets/${ticket.id}/assign`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ assigneeId: technician.user.id })
        .expect(200);

      const before = await request(app.getHttpServer())
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${reporter.token}`)
        .expect(200);

      for (const token of [reporter.token, technician.token]) {
        await request(app.getHttpServer())
          .patch(`/api/tickets/${ticket.id}/move`)
          .set('Authorization', `Bearer ${token}`)
          .send({ departmentId: itDepartment.id, assigneeId: ian.id })
          .expect(403);
      }

      const after = await request(app.getHttpServer())
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${reporter.token}`)
        .expect(200);
      expect(after.body).toEqual(before.body);
    });
  });

  it('counts only the tickets each role can see', async () => {
    const { reporter, technician, admin, ticket } = await filedTicket(app);
    const none = {
      OPEN: 0,
      ASSIGNED: 0,
      IN_PROGRESS: 0,
      RESOLVED: 0,
      CLOSED: 0,
      REJECTED: 0,
    };

    const reporterCounts = await request(app.getHttpServer())
      .get('/api/tickets/counts')
      .set('Authorization', `Bearer ${reporter.token}`)
      .expect(200);
    expect(reporterCounts.body).toEqual({ ...none, OPEN: 1 });

    const hidden = await request(app.getHttpServer())
      .get('/api/tickets/counts')
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(200);
    expect(hidden.body).toEqual(none);

    await request(app.getHttpServer())
      .patch(`/api/tickets/${ticket.id}/assign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ assigneeId: technician.user.id })
      .expect(200);

    const assigned = await request(app.getHttpServer())
      .get('/api/tickets/counts')
      .set('Authorization', `Bearer ${technician.token}`)
      .expect(200);
    expect(assigned.body).toEqual({ ...none, ASSIGNED: 1 });

    const adminCounts = await request(app.getHttpServer())
      .get('/api/tickets/counts')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(adminCounts.body).toEqual({ ...none, ASSIGNED: 1 });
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

async function makeTechnician(
  app: INestApplication,
  input: { name: string; email: string; departmentId: number },
) {
  return app.get(PrismaService).user.create({
    data: {
      name: input.name,
      email: input.email,
      password: await hash('password', 10),
      role: Role.TECHNICIAN,
      departmentId: input.departmentId,
    },
  });
}

async function facilitiesDepartment(app: INestApplication, token: string) {
  const departments = await request(app.getHttpServer())
    .get('/api/departments')
    .set('Authorization', `Bearer ${token}`)
    .expect(200);
  return departments.body.find(
    (department: { name: string }) => department.name === 'Facilities',
  ) as { id: number; name: string };
}

async function filedTicket(app: INestApplication) {
  const { seed } = await import('../prisma/seed.js');
  await seed(app.get(PrismaService));
  const reporter = await signIn(app, 'reporter@example.com');
  const facilities = await facilitiesDepartment(app, reporter.token);
  const created = await fileTicket(app, reporter.token, facilities.id);
  const technician = await signIn(app, 'technician@example.com');
  const admin = await signIn(app, 'admin@example.com');
  return {
    reporter,
    technician,
    admin,
    facilities,
    ticket: created.body as { id: number },
  };
}

async function elevenTickets(app: INestApplication) {
  const { seed } = await import('../prisma/seed.js');
  await seed(app.get(PrismaService));
  const reporter = await signIn(app, 'reporter@example.com');
  const facilities = await facilitiesDepartment(app, reporter.token);
  const ids: number[] = [];
  for (let i = 0; i < 11; i += 1) {
    const created = await fileTicket(app, reporter.token, facilities.id);
    ids.push(created.body.id);
  }
  return { reporter, ids };
}

async function overlapStatusReads<T>(
  app: INestApplication,
  run: () => Promise<T>,
): Promise<T> {
  const ticket = app.get(PrismaService).ticket;
  const original = ticket.findUnique.bind(ticket);
  let waiting = 0;
  let openGate: () => void = () => {};
  const bothRead = new Promise<void>((resolve) => {
    openGate = resolve;
  });
  ticket.findUnique = (async (args: unknown) => {
    const row = await original(args as never);
    const select = (args as { select?: Record<string, unknown> }).select;
    const isStatusRead = Boolean(
      select && 'status' in select && !('title' in select),
    );
    if (!isStatusRead) return row;
    waiting += 1;
    if (waiting === 2) openGate();
    else await bothRead;
    return row;
  }) as typeof ticket.findUnique;

  try {
    const result = await run();
    if (waiting !== 2) {
      throw new Error(`expected two status reads, saw ${waiting}`);
    }
    return result;
  } finally {
    ticket.findUnique = original;
  }
}

async function departmentTechnician(
  app: INestApplication,
  departmentId: number,
  person: { name: string; email: string },
) {
  await app.get(PrismaService).user.create({
    data: {
      name: person.name,
      email: person.email,
      password: await hash('password', 10),
      role: Role.TECHNICIAN,
      departmentId,
    },
  });
  return signIn(app, person.email);
}

async function assignAndResolve(
  app: INestApplication,
  ticketId: number,
  actors: { adminToken: string; technicianToken: string; assigneeId: number },
) {
  await request(app.getHttpServer())
    .patch(`/api/tickets/${ticketId}/assign`)
    .set('Authorization', `Bearer ${actors.adminToken}`)
    .send({ assigneeId: actors.assigneeId })
    .expect(200);
  await request(app.getHttpServer())
    .patch(`/api/tickets/${ticketId}/status`)
    .set('Authorization', `Bearer ${actors.technicianToken}`)
    .send({ status: 'IN_PROGRESS' })
    .expect(200);
  await request(app.getHttpServer())
    .patch(`/api/tickets/${ticketId}/status`)
    .set('Authorization', `Bearer ${actors.technicianToken}`)
    .send({ status: 'RESOLVED' })
    .expect(200);
}

function postPhoto(
  app: INestApplication,
  ticketId: number,
  token: string,
  file: { bytes: Buffer; name: string; type: string },
) {
  return request(app.getHttpServer())
    .post(`/api/tickets/${ticketId}/photos`)
    .set('Authorization', `Bearer ${token}`)
    .attach('photo', file.bytes, {
      filename: file.name,
      contentType: file.type,
    });
}

function fileTicket(
  app: INestApplication,
  token: string,
  departmentId: number,
  fields: { title?: string; description?: string } = {},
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

async function listIds(app: INestApplication, token: string, query = '') {
  const listed = await request(app.getHttpServer())
    .get(`/api/tickets${query}`)
    .set('Authorization', `Bearer ${token}`)
    .expect(200);
  return {
    ids: listed.body.tickets.map((ticket: { id: number }) => ticket.id),
    total: listed.body.total as number,
  };
}
