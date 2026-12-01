import { execSync } from 'node:child_process';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Role } from '../src/generated/prisma/client.js';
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

describe('Departments', () => {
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

  it('lets an admin add a department with a unique name', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));

    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'admin@example.com', password: 'password' })
      .expect(200);

    const created = await request(app.getHttpServer())
      .post('/api/departments')
      .set('Authorization', `Bearer ${login.body.access_token}`)
      .send({ name: 'Plumbing' })
      .expect(201);

    expect(created.body).toEqual({
      id: expect.any(Number),
      name: 'Plumbing',
    });

    const listed = await request(app.getHttpServer())
      .get('/api/departments')
      .set('Authorization', `Bearer ${login.body.access_token}`)
      .expect(200);

    expect(listed.body).toContainEqual({
      id: created.body.id,
      name: 'Plumbing',
    });
  });

  it('lets an admin rename a department', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));

    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'admin@example.com', password: 'password' })
      .expect(200);
    const token = login.body.access_token as string;

    const created = await request(app.getHttpServer())
      .post('/api/departments')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Plumbing' })
      .expect(201);

    const renamed = await request(app.getHttpServer())
      .patch(`/api/departments/${created.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Grounds' })
      .expect(200);

    expect(renamed.body).toEqual({
      id: created.body.id,
      name: 'Grounds',
    });

    const listed = await request(app.getHttpServer())
      .get('/api/departments')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(listed.body).toContainEqual({
      id: created.body.id,
      name: 'Grounds',
    });
    expect(listed.body).not.toContainEqual({
      id: created.body.id,
      name: 'Plumbing',
    });
  });

  it('refuses a second department with the same name', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));

    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'admin@example.com', password: 'password' })
      .expect(200);
    const token = login.body.access_token as string;

    await request(app.getHttpServer())
      .post('/api/departments')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Plumbing' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/departments')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Plumbing' })
      .expect(409);

    const listed = await request(app.getHttpServer())
      .get('/api/departments')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const plumbing = listed.body.filter(
      (department: { name: string }) => department.name === 'Plumbing',
    );
    expect(plumbing).toHaveLength(1);
  });

  it('refuses a rename that would share another department name', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));

    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'admin@example.com', password: 'password' })
      .expect(200);
    const token = login.body.access_token as string;

    const created = await request(app.getHttpServer())
      .post('/api/departments')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Plumbing' })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/departments/${created.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Facilities' })
      .expect(409);

    const listed = await request(app.getHttpServer())
      .get('/api/departments')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(listed.body).toContainEqual({
      id: created.body.id,
      name: 'Plumbing',
    });
  });

  it('lets any signed-in user see the departments', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));

    for (const email of [
      'admin@example.com',
      'reporter@example.com',
      'technician@example.com',
    ]) {
      const login = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email, password: 'password' })
        .expect(200);

      const listed = await request(app.getHttpServer())
        .get('/api/departments')
        .set('Authorization', `Bearer ${login.body.access_token}`)
        .expect(200);

      const names = listed.body
        .map((department: { name: string }) => department.name)
        .sort();
      expect(names).toEqual(['Electrical', 'Facilities', 'IT']);
    }
  });

  it('refuses a reporter or a technician who adds or renames a department', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));

    const admin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'admin@example.com', password: 'password' })
      .expect(200);
    const adminToken = admin.body.access_token as string;

    const before = await request(app.getHttpServer())
      .get('/api/departments')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const facilities = before.body.find(
      (department: { name: string }) => department.name === 'Facilities',
    );

    for (const email of ['reporter@example.com', 'technician@example.com']) {
      const login = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email, password: 'password' })
        .expect(200);
      const token = login.body.access_token as string;

      await request(app.getHttpServer())
        .post('/api/departments')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Plumbing' })
        .expect(403);

      await request(app.getHttpServer())
        .patch(`/api/departments/${facilities.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Grounds' })
        .expect(403);
    }

    const after = await request(app.getHttpServer())
      .get('/api/departments')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const names = after.body
      .map((department: { name: string }) => department.name)
      .sort();
    expect(names).toEqual(['Electrical', 'Facilities', 'IT']);
  });

  it('reports a missing department when an admin renames one that does not exist', async () => {
    const { seed } = await import('../prisma/seed.js');
    await seed(app.get(PrismaService));

    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'admin@example.com', password: 'password' })
      .expect(200);

    await request(app.getHttpServer())
      .patch('/api/departments/999999')
      .set('Authorization', `Bearer ${login.body.access_token}`)
      .send({ name: 'Grounds' })
      .expect(404);
  });

  describe('deleting a department', () => {
    it('refuses a reporter or a technician who deletes a department', async () => {
      const token = await signInAsAdmin(app);
      const before = await listDepartments(app, token);
      const facilities = departmentNamed(before, 'Facilities');
      const technicians = await listUsers(app, token, 'role=TECHNICIAN');

      for (const email of ['reporter@example.com', 'technician@example.com']) {
        const login = await request(app.getHttpServer())
          .post('/api/auth/login')
          .send({ email, password: 'password' })
          .expect(200);

        await request(app.getHttpServer())
          .delete(`/api/departments/${facilities.id}`)
          .set('Authorization', `Bearer ${login.body.access_token}`)
          .send({ technicians: [] })
          .expect(403);
      }

      expect(await listDepartments(app, token)).toEqual(before);
      expect(await listUsers(app, token, 'role=TECHNICIAN')).toEqual(
        technicians,
      );
    });

    it('refuses to delete a department while a ticket points at it', async () => {
      const token = await signInAsAdmin(app);
      const listed = await listDepartments(app, token);
      const facilities = departmentNamed(listed, 'Facilities');
      const itDepartment = departmentNamed(listed, 'IT');
      const technicians = await listUsers(
        app,
        token,
        `role=TECHNICIAN&departmentId=${facilities.id}`,
      );

      const reporter = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'reporter@example.com', password: 'password' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/tickets')
        .set('Authorization', `Bearer ${reporter.body.access_token}`)
        .send({
          title: 'Leaking tap',
          description: 'Drips all night',
          location: 'Block A kitchen',
          departmentId: facilities.id,
        })
        .expect(201);

      const refused = await request(app.getHttpServer())
        .delete(`/api/departments/${facilities.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          technicians: [
            {
              userId: technicians[0].id,
              role: 'TECHNICIAN',
              departmentId: itDepartment.id,
            },
          ],
        })
        .expect(409);

      expect(refused.body.message).toBe(
        'A ticket still points at this department',
      );
      expect(await listDepartments(app, token)).toEqual(listed);
      expect(
        await listUsers(
          app,
          token,
          `role=TECHNICIAN&departmentId=${facilities.id}`,
        ),
      ).toEqual(technicians);
    });

    it('places each technician in another department or gives them another role', async () => {
      const token = await signInAsAdmin(app);
      const listed = await listDepartments(app, token);
      const facilities = departmentNamed(listed, 'Facilities');
      const itDepartment = departmentNamed(listed, 'IT');
      const [taylor] = await listUsers(
        app,
        token,
        `role=TECHNICIAN&departmentId=${facilities.id}`,
      );
      const jordan = await technicianIn(app, facilities.id, {
        name: 'Jordan Pipes',
        email: 'jordan@example.com',
      });
      const sam = await technicianIn(app, facilities.id, {
        name: 'Sam Wires',
        email: 'sam@example.com',
      });

      const reporter = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'reporter@example.com', password: 'password' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/tickets')
        .set('Authorization', `Bearer ${reporter.body.access_token}`)
        .send({
          title: 'Dark screen',
          description: 'Monitor stays off',
          location: 'Room 2',
          departmentId: itDepartment.id,
        })
        .expect(201);

      await request(app.getHttpServer())
        .delete(`/api/departments/${facilities.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          technicians: [
            {
              userId: taylor.id,
              role: 'TECHNICIAN',
              departmentId: itDepartment.id,
            },
            { userId: jordan.id, role: 'REPORTER' },
            { userId: sam.id, role: 'ADMIN' },
          ],
        })
        .expect(204);

      expect(
        (await listDepartments(app, token)).map((department) => department.name),
      ).toEqual(['Electrical', 'IT']);

      const people = await listUsers(app, token);
      expect(people).toContainEqual({
        id: taylor.id,
        name: 'Taylor Technician',
        email: 'technician@example.com',
        role: 'TECHNICIAN',
        department: { id: itDepartment.id, name: 'IT' },
      });
      expect(people).toContainEqual({
        id: jordan.id,
        name: 'Jordan Pipes',
        email: 'jordan@example.com',
        role: 'REPORTER',
        department: null,
      });
      expect(people).toContainEqual({
        id: sam.id,
        name: 'Sam Wires',
        email: 'sam@example.com',
        role: 'ADMIN',
        department: null,
      });

      const technicians = await listUsers(app, token, 'role=TECHNICIAN');
      expect(technicians.every((person) => person.department !== null)).toBe(
        true,
      );
      expect(technicians).toContainEqual({
        id: taylor.id,
        name: 'Taylor Technician',
        email: 'technician@example.com',
        role: 'TECHNICIAN',
        department: { id: itDepartment.id, name: 'IT' },
      });
    });

    it('leaves every technician in place when one would have no department', async () => {
      const token = await signInAsAdmin(app);
      const listed = await listDepartments(app, token);
      const facilities = departmentNamed(listed, 'Facilities');
      const itDepartment = departmentNamed(listed, 'IT');
      const [taylor] = await listUsers(
        app,
        token,
        `role=TECHNICIAN&departmentId=${facilities.id}`,
      );
      await technicianIn(app, facilities.id, {
        name: 'Jordan Pipes',
        email: 'jordan@example.com',
      });
      const before = await listUsers(
        app,
        token,
        `role=TECHNICIAN&departmentId=${facilities.id}`,
      );
      const jordan = before.find((person) => person.email === 'jordan@example.com');
      if (!jordan) throw new Error('Jordan was not created');

      const refused = await request(app.getHttpServer())
        .delete(`/api/departments/${facilities.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          technicians: [
            {
              userId: taylor.id,
              role: 'TECHNICIAN',
              departmentId: itDepartment.id,
            },
            { userId: jordan.id, role: 'TECHNICIAN' },
          ],
        })
        .expect(400);

      expect(refused.body.message).toBe('A technician must have a department');
      expect(await listDepartments(app, token)).toEqual(listed);
      expect(
        await listUsers(
          app,
          token,
          `role=TECHNICIAN&departmentId=${facilities.id}`,
        ),
      ).toEqual(before);
    });

    it('leaves every technician in place when one is not placed', async () => {
      const token = await signInAsAdmin(app);
      const listed = await listDepartments(app, token);
      const facilities = departmentNamed(listed, 'Facilities');
      const itDepartment = departmentNamed(listed, 'IT');
      const [taylor] = await listUsers(
        app,
        token,
        `role=TECHNICIAN&departmentId=${facilities.id}`,
      );
      await technicianIn(app, facilities.id, {
        name: 'Jordan Pipes',
        email: 'jordan@example.com',
      });
      const before = await listUsers(
        app,
        token,
        `role=TECHNICIAN&departmentId=${facilities.id}`,
      );

      const refused = await request(app.getHttpServer())
        .delete(`/api/departments/${facilities.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          technicians: [
            {
              userId: taylor.id,
              role: 'TECHNICIAN',
              departmentId: itDepartment.id,
            },
          ],
        })
        .expect(400);

      expect(refused.body.message).toBe(
        'Place each technician in another department or give them another role',
      );
      expect(await listDepartments(app, token)).toEqual(listed);
      expect(
        await listUsers(
          app,
          token,
          `role=TECHNICIAN&departmentId=${facilities.id}`,
        ),
      ).toEqual(before);
    });

    it('refuses to place a technician in the department being deleted', async () => {
      const token = await signInAsAdmin(app);
      const listed = await listDepartments(app, token);
      const facilities = departmentNamed(listed, 'Facilities');
      const [taylor] = await listUsers(
        app,
        token,
        `role=TECHNICIAN&departmentId=${facilities.id}`,
      );

      const refused = await request(app.getHttpServer())
        .delete(`/api/departments/${facilities.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          technicians: [
            {
              userId: taylor.id,
              role: 'TECHNICIAN',
              departmentId: facilities.id,
            },
          ],
        })
        .expect(400);

      expect(refused.body.message).toBe(
        'Place each technician in another department or give them another role',
      );
      expect(await listDepartments(app, token)).toEqual(listed);
      expect(
        await listUsers(
          app,
          token,
          `role=TECHNICIAN&departmentId=${facilities.id}`,
        ),
      ).toEqual([taylor]);
    });

    it('deletes a department that no ticket and no technician points at', async () => {
      const token = await signInAsAdmin(app);
      const listed = await listDepartments(app, token);
      const electrical = departmentNamed(listed, 'Electrical');

      await request(app.getHttpServer())
        .delete(`/api/departments/${electrical.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ technicians: [] })
        .expect(204);

      expect(
        (await listDepartments(app, token)).map((department) => department.name),
      ).toEqual(['Facilities', 'IT']);
    });

    it('reports a missing department when an admin deletes one that does not exist', async () => {
      const token = await signInAsAdmin(app);

      const missing = await request(app.getHttpServer())
        .delete('/api/departments/999999')
        .set('Authorization', `Bearer ${token}`)
        .send({ technicians: [] })
        .expect(404);

      expect(missing.body.message).toBe('Department not found');
    });
  });
});

type ListedDepartment = { id: number; name: string };

type ListedUser = {
  id: number;
  name: string;
  email: string;
  role: string;
  department: { id: number; name: string } | null;
};

async function signInAsAdmin(app: INestApplication) {
  const { seed } = await import('../prisma/seed.js');
  await seed(app.get(PrismaService));
  const login = await request(app.getHttpServer())
    .post('/api/auth/login')
    .send({ email: 'admin@example.com', password: 'password' })
    .expect(200);
  return login.body.access_token as string;
}

async function listDepartments(app: INestApplication, token: string) {
  const listed = await request(app.getHttpServer())
    .get('/api/departments')
    .set('Authorization', `Bearer ${token}`)
    .expect(200);
  return listed.body as ListedDepartment[];
}

function departmentNamed(departments: ListedDepartment[], name: string) {
  const found = departments.find((department) => department.name === name);
  if (!found) throw new Error(`No ${name} department`);
  return found;
}

async function listUsers(app: INestApplication, token: string, query = '') {
  const listed = await request(app.getHttpServer())
    .get(query ? `/api/users?${query}` : '/api/users')
    .set('Authorization', `Bearer ${token}`)
    .expect(200);
  return listed.body as ListedUser[];
}

function technicianIn(
  app: INestApplication,
  departmentId: number,
  person: { name: string; email: string },
) {
  return app.get(PrismaService).user.create({
    data: {
      name: person.name,
      email: person.email,
      password: 'password',
      role: Role.TECHNICIAN,
      departmentId,
    },
  });
}
