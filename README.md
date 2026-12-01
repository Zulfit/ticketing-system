# Maintenance Ticketing System

Zulfitri Hakeem

Staff report a maintenance problem. The ticket is routed to one department. An admin assigns one technician from that department, and that technician works the ticket until the creator or an admin closes it. A person has one role.

- **Reporter.** Files tickets and follows the tickets they created. Registration always creates a reporter. A reporter has no department.
- **Technician.** Belongs to one department and sees only the tickets assigned to them. Other technicians in that department do not see the ticket.
- **Admin.** Sees every ticket, adds and renames departments, and assigns technicians. An admin has no department and is never an assignee.

The rules live in the API. The web app sends the JWT and shows the actions the API allows.

## Screenshots

Captured from a local run of the seed accounts. The seed creates the three departments and the three users. The tickets below were filed with the reporter account.

A reporter's list. Riley Reporter sees the two tickets they filed, with status, priority, and department filters, and a title search.

<img alt="Reporter Riley's ticket list, showing an open pantry ticket and an in-progress aircond ticket, with search and filters" src="docs/screenshots/reporter-list.png" width="520">

The aircond ticket after it was assigned and started. The page shows the assignee's photo, the comment thread, and the status history.

<img alt="Ticket detail for the Meeting Room 3 aircond, in progress, with a photo of the outdoor unit, two comments, and history from open to assigned to in progress" src="docs/screenshots/ticket-detail.png" width="520">

An admin on an open Facilities ticket, choosing the technician in that department.

<img alt="Admin assign screen for an open pantry ticket, with Taylor Technician selected and the Assign button" src="docs/screenshots/admin-assign.png" width="520">

Departments, signed in as the admin. Electrical, Facilities, and IT come from the seed. An admin can add a department and rename one.

<img alt="Departments screen with an add form and rename rows for Electrical, Facilities, and IT" src="docs/screenshots/departments.png" width="520">

## Tech stack

| | |
|---|---|
| API | NestJS 12, Prisma 7, PostgreSQL 16 |
| Web | Next.js 16, React 19, Tailwind CSS 4 |
| Auth | JWT in the `Authorization` header, kept in `localStorage`. The token lasts 7 days. Passwords are hashed with bcrypt. Register and login are the only public routes. |
| Photos | Files on disk under `api/uploads`, which git ignores. The browser loads each image with the JWT. JPEG, PNG, GIF, or WebP, up to 5 MB. |

The API base path is `/api`.

## Ticket status

Implemented transitions, from `api/src/tickets/ticket-status.ts` and the assign route:

```mermaid
stateDiagram-v2
  state "In progress" as InProgress

  [*] --> Open: Reporter files the ticket
  Open --> Assigned: Admin assigns a technician in the department
  Open --> Rejected: Admin rejects it
  Rejected --> Open: Creator or an admin sends it back
  Assigned --> InProgress: Assignee starts the work
  Assigned --> Assigned: Admin gives it to another technician in the department
  InProgress --> Resolved: Assignee marks the work done
  InProgress --> Assigned: Admin gives it to another technician in the department
  Resolved --> Closed: Creator or an admin accepts it
  Resolved --> InProgress: Creator or an admin reopens it
  Resolved --> Assigned: Admin gives it to another technician and clears the resolution
```

The first assignment is from open, and the assignee must be a technician in the ticket's department. From assigned, in progress, or resolved, an admin can give the ticket to a different technician in that same department. The ticket becomes assigned, and a recorded resolution is cleared. A closed or rejected ticket cannot be given to someone else this way. The assignee is the only person who can start the work or mark it resolved. Marking it resolved records the resolution time. The creator or an admin can close a resolved ticket, or reopen it back to in progress with the same assignee. Reopening clears that recorded resolution. An admin can reject an open ticket that is not valid work. The creator or an admin can send that rejected ticket back to open. Sending it back is not a reopen. Each change writes a history row: previous status, new status, who did it, when, and an optional note. Giving the ticket to someone else records the previous assignee and the new assignee in that note. Any other change is refused. Closed has no later transition.

A new ticket starts at medium priority. The reporter does not choose the priority. The list can filter by it.

## Local setup

You need Node.js and Docker.

```bash
cp .env.example .env
cp api/.env.example api/.env
cp web/.env.example web/.env.local

docker compose up -d

cd api
npm install
npx prisma generate
npx prisma migrate deploy
npx prisma db seed
npm run start:dev
```

In a second terminal:

```bash
cd web
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The API listens on port 3001. The example env files hold the local database URL and a placeholder `JWT_SECRET`.

`docker compose` runs PostgreSQL 16. The database, user, and password are `ticketing`. If port 5432 is already in use, set `POSTGRES_PORT` in the root `.env` and use that same port in `DATABASE_URL` in `api/.env`.

The first time the Postgres volume is created, `docker/postgres-init/01-test-db.sql` also creates the `ticketing_test` database used by the API end-to-end tests.

### Demo logins

Every seed user signs in with the password `password`.

| Role | Name | Email | Department |
|---|---|---|---|
| Admin | Avery Admin | admin@example.com | none |
| Reporter | Riley Reporter | reporter@example.com | none |
| Technician | Taylor Technician | technician@example.com | Facilities |

## What is built

Shipped, from the closed issues:

- Sign up and sign in. A new account is a reporter. [#1](https://github.com/Zulfit/ticketing-system/issues/1)
- List, add, and rename departments. [#2](https://github.com/Zulfit/ticketing-system/issues/2)
- A reporter files an open ticket: title, description, location, and department. It starts at medium priority with no assignee. [#3](https://github.com/Zulfit/ticketing-system/issues/3)
- Ticket list scoped by role, newest first, 10 per page, with status, priority, and department filters and a title search. [#16](https://github.com/Zulfit/ticketing-system/issues/16)
- An admin assigns a technician from the ticket's department. The ticket becomes assigned. [#4](https://github.com/Zulfit/ticketing-system/issues/4)
- The assignee moves the ticket from assigned to in progress, then to resolved. The creator or an admin closes it. History is on the ticket. [#5](https://github.com/Zulfit/ticketing-system/issues/5)
- The creator or an admin reopens a resolved ticket. It goes back to in progress with the same assignee, and the recorded resolution is cleared. A technician cannot reopen it, and a closed ticket stays closed. [#6](https://github.com/Zulfit/ticketing-system/issues/6)
- An admin rejects an open ticket. The creator or an admin can send that rejected ticket back to open. A reporter cannot reject one, and a closed ticket stays closed. [#7](https://github.com/Zulfit/ticketing-system/issues/7)
- Comments from the creator, the current assignee, or an admin while the ticket is open, assigned, or in progress. [#12](https://github.com/Zulfit/ticketing-system/issues/12)
- Photos. The current assignee adds one while the ticket is assigned, in progress, or resolved. An admin can remove one, including after the ticket is closed. [#13](https://github.com/Zulfit/ticketing-system/issues/13)
- An admin gives an assigned, in-progress, or resolved ticket to another technician in the same department. The ticket becomes assigned, and a recorded resolution is cleared. [#9](https://github.com/Zulfit/ticketing-system/issues/9)

Still open:

| Issue | Work | When |
|---|---|---|
| [#8](https://github.com/Zulfit/ticketing-system/issues/8) | Correct an open ticket, and let an admin set the priority | after the first version |
| [#10](https://github.com/Zulfit/ticketing-system/issues/10) | Change a user's role | after the first version |
| [#11](https://github.com/Zulfit/ticketing-system/issues/11) | Admin summary: counts by status and priority, and average time to resolution | labelled for the first version, still open |
| [#14](https://github.com/Zulfit/ticketing-system/issues/14) | Move a ticket to another department and name the new assignee together | after the first version |
| [#15](https://github.com/Zulfit/ticketing-system/issues/15) | Delete a department when no ticket still points at it | after the first version |

[docs/design.md](docs/design.md) also sets aside email notifications, SLA deadlines, CSV export, and real-time updates.

## Testing

From `api/`:

```bash
npm test
npm run test:e2e
```

`npm test` runs the unit tests, including comment access, photo access, and photo files. `npm run test:e2e` boots the API against the `ticketing_test` database. It rewrites the database name in `DATABASE_URL` and applies migrations with `prisma migrate deploy`. Postgres has to be up, with `ticketing_test` created. `npm run lint` runs oxlint.

From `web/`:

```bash
npm test
npm run lint
npm run build
```

`npm test` runs the Vitest component tests in jsdom. They do not need the API or Postgres. `npm run lint` runs ESLint. `npm run build` is the production build.

## How it was built

The product shape is written in [docs/design.md](docs/design.md). The words the code uses are in [GLOSSARY.md](GLOSSARY.md). That spec was split into GitHub issues, one slice at a time, with blocking links between them. Each slice was implemented on a branch and merged through a pull request.

The repeatable steps for that loop are agent skills in [`.agents/skills/`](.agents/skills/): `to-spec`, `to-tickets`, `implement`, `tdd`, and `code-review`. Issue tracker conventions are in [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md).

## Project structure

```text
api/                      NestJS API
  prisma/                 schema, migrations, seed
  src/auth/               register, login, JWT
  src/departments/
  src/tickets/            status rules, comments, photos
  src/users/              admin list used by the assign control
  test/                   end-to-end tests
web/                      Next.js app
  src/app/                sign-in, register, ticket list, ticket, departments
  src/components/
  src/lib/api.ts          fetch client, attaches the JWT
docs/design.md            spec
docs/screenshots/
GLOSSARY.md
docker-compose.yml        PostgreSQL
```

Package commands are in [api/README.md](api/README.md) and [web/README.md](web/README.md).
