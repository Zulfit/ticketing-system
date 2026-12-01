import { execSync } from 'node:child_process';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Priority, TicketStatus } from '../src/generated/prisma/client.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

const emptySummary = {
  byStatus: {
    OPEN: 0,
    ASSIGNED: 0,
    IN_PROGRESS: 0,
    RESOLVED: 0,
    CLOSED: 0,
    REJECTED: 0,
  },
  byPriority: {
    LOW: 0,
    MEDIUM: 0,
    HIGH: 0,
    URGENT: 0,
  },
  averageResolutionMs: null,
};

const januaryFirst = new Date('2026-01-01T00:00:00.000Z');
const thirtyMinutesLater = new Date('2026-01-01T00:30:00.000Z');
const threeHoursThirty = new Date('2026-01-01T03:30:00.000Z');
const januarySecond = new Date('2026-01-02T00:00:00.000Z');
const januaryThird = new Date('2026-01-03T00:00:00.000Z');
const januaryFourth = new Date('2026-01-04T00:00:00.000Z');

async function resetDatabase(prisma: PrismaService) {
  await prisma.statusHistory.deleteMany();
  await prisma.attachment.deleteMany();
  await prisma.comment.deleteMany();
  await prisma.ticket.deleteMany();
  await prisma.user.deleteMany();
  await prisma.department.deleteMany();
}

describe('Dashboard summary', () => {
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

  it('counts nothing when the database has only the seed', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));
    const admin = await signIn(app, 'admin@example.com');

    const summary = await request(app.getHttpServer())
      .get('/api/dashboard/summary')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);

    expect(summary.body).toEqual(emptySummary);
  });

  it('refuses a reporter and a technician', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));

    for (const email of ['reporter@example.com', 'technician@example.com']) {
      const person = await signIn(app, email);
      await request(app.getHttpServer())
        .get('/api/dashboard/summary')
        .set('Authorization', `Bearer ${person.token}`)
        .expect(403);
    }
  });

  it('counts each status and priority and averages the second resolution', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));
    const reporter = await signIn(app, 'reporter@example.com');
    const technician = await signIn(app, 'technician@example.com');
    const admin = await signIn(app, 'admin@example.com');
    const facilities = await facilitiesDepartment(app, reporter.token);
    const actors = {
      adminToken: admin.token,
      technicianToken: technician.token,
      reporterToken: reporter.token,
      assigneeId: technician.user.id,
    };

    const open = await fileTicket(
      app,
      reporter.token,
      facilities.id,
      'Open tap',
    );
    const assigned = await fileTicket(
      app,
      reporter.token,
      facilities.id,
      'Assigned tap',
    );
    const working = await fileTicket(
      app,
      reporter.token,
      facilities.id,
      'Working tap',
    );
    const closed = await fileTicket(
      app,
      reporter.token,
      facilities.id,
      'Closed tap',
    );
    const rejected = await fileTicket(
      app,
      reporter.token,
      facilities.id,
      'Rejected tap',
    );
    const again = await fileTicket(
      app,
      reporter.token,
      facilities.id,
      'Resolved twice',
    );

    await assign(app, assigned, actors);
    await assign(app, working, actors);
    await setStatus(app, working, actors.technicianToken, 'IN_PROGRESS');
    await assign(app, closed, actors);
    await setStatus(app, closed, actors.technicianToken, 'IN_PROGRESS');
    await setStatus(app, closed, actors.technicianToken, 'RESOLVED');
    await setStatus(app, closed, actors.reporterToken, 'CLOSED');

    await assign(app, again, actors);
    await setStatus(app, again, actors.technicianToken, 'IN_PROGRESS');
    await setStatus(app, again, actors.technicianToken, 'RESOLVED');
    await setStatus(app, again, actors.reporterToken, 'IN_PROGRESS');

    const sentBack = await request(app.getHttpServer())
      .get(`/api/tickets/${again}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(sentBack.body.status).toBe('IN_PROGRESS');
    expect(sentBack.body.resolvedAt).toBeNull();

    await pin(app, open, {
      priority: Priority.LOW,
      createdAt: januaryFirst,
      resolvedAt: null,
    });
    await pin(app, assigned, {
      priority: Priority.MEDIUM,
      createdAt: januarySecond,
      resolvedAt: null,
    });
    await pin(app, working, {
      priority: Priority.HIGH,
      createdAt: januaryThird,
      resolvedAt: null,
    });
    await pin(app, closed, {
      priority: Priority.LOW,
      createdAt: januaryFirst,
      resolvedAt: thirtyMinutesLater,
    });
    await pin(app, rejected, {
      status: TicketStatus.REJECTED,
      priority: Priority.MEDIUM,
      createdAt: januaryFourth,
      resolvedAt: null,
    });

    const sentBackSummary = await summary(app, admin.token);
    expect(sentBackSummary).toEqual({
      byStatus: {
        OPEN: 1,
        ASSIGNED: 1,
        IN_PROGRESS: 2,
        RESOLVED: 0,
        CLOSED: 1,
        REJECTED: 1,
      },
      byPriority: {
        LOW: 2,
        MEDIUM: 3,
        HIGH: 1,
        URGENT: 0,
      },
      averageResolutionMs: 1_800_000,
    });

    await setStatus(app, again, actors.technicianToken, 'RESOLVED');
    const resolvedAgain = await request(app.getHttpServer())
      .get(`/api/tickets/${again}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(resolvedAgain.body.status).toBe('RESOLVED');
    expect(typeof resolvedAgain.body.resolvedAt).toBe('string');

    await pin(app, again, {
      priority: Priority.URGENT,
      createdAt: januaryFirst,
      resolvedAt: threeHoursThirty,
    });

    expect(await summary(app, admin.token)).toEqual({
      byStatus: {
        OPEN: 1,
        ASSIGNED: 1,
        IN_PROGRESS: 1,
        RESOLVED: 1,
        CLOSED: 1,
        REJECTED: 1,
      },
      byPriority: {
        LOW: 2,
        MEDIUM: 2,
        HIGH: 1,
        URGENT: 1,
      },
      averageResolutionMs: 7_200_000,
    });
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

async function facilitiesDepartment(app: INestApplication, token: string) {
  const departments = await request(app.getHttpServer())
    .get('/api/departments')
    .set('Authorization', `Bearer ${token}`)
    .expect(200);
  return departments.body.find(
    (department: { name: string }) => department.name === 'Facilities',
  ) as { id: number; name: string };
}

async function fileTicket(
  app: INestApplication,
  token: string,
  departmentId: number,
  title: string,
) {
  const created = await request(app.getHttpServer())
    .post('/api/tickets')
    .set('Authorization', `Bearer ${token}`)
    .send({
      title,
      description: 'Drips all night',
      location: 'Block A kitchen',
      departmentId,
    })
    .expect(201);
  return created.body.id as number;
}

async function assign(
  app: INestApplication,
  ticketId: number,
  actors: { adminToken: string; assigneeId: number },
) {
  await request(app.getHttpServer())
    .patch(`/api/tickets/${ticketId}/assign`)
    .set('Authorization', `Bearer ${actors.adminToken}`)
    .send({ assigneeId: actors.assigneeId })
    .expect(200);
}

async function setStatus(
  app: INestApplication,
  ticketId: number,
  token: string,
  status: string,
) {
  await request(app.getHttpServer())
    .patch(`/api/tickets/${ticketId}/status`)
    .set('Authorization', `Bearer ${token}`)
    .send({ status })
    .expect(200);
}

async function pin(
  app: INestApplication,
  ticketId: number,
  data: {
    status?: TicketStatus;
    priority: Priority;
    createdAt: Date;
    resolvedAt: Date | null;
  },
) {
  await app.get(PrismaService).ticket.update({
    where: { id: ticketId },
    data,
  });
}

async function summary(app: INestApplication, token: string) {
  const response = await request(app.getHttpServer())
    .get('/api/dashboard/summary')
    .set('Authorization', `Bearer ${token}`)
    .expect(200);
  return response.body as {
    byStatus: Record<string, number>;
    byPriority: Record<string, number>;
    averageResolutionMs: number | null;
  };
}
