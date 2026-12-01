# API

NestJS API for the maintenance ticketing system. Setup, demo logins, and the status rules are in the [root README](../README.md).

From this directory, with Postgres running and `api/.env` in place:

```bash
npm install
npx prisma generate
npx prisma migrate deploy
npx prisma db seed
npm run start:dev
```

| Command | What it does |
|---|---|
| `npm run start:dev` | API on port 3001, with reload |
| `npm run build` | Generate the Prisma client and compile |
| `npm run start:prod` | Run `dist/main` |
| `npm test` | Unit tests |
| `npm run test:e2e` | API tests against the `ticketing_test` database |
| `npm run lint` | oxlint |
