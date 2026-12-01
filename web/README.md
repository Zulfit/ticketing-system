# Web

Next.js app for the maintenance ticketing system. Setup and demo logins are in the [root README](../README.md).

From this directory, with the API already running:

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The app calls `http://localhost:3001/api` unless `NEXT_PUBLIC_API_URL` is set. See `.env.example`.

| Command | What it does |
|---|---|
| `npm run dev` | Dev server on port 3000 |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm test` | Vitest component tests in jsdom. The API does not have to be running. |
