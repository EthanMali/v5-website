import path from "node:path";
import { createApp } from "./app.js";
import { openDb } from "./db.js";

const root = path.resolve(import.meta.dirname, "..");
const url = process.env.DATABASE_URL;
if (!url && (process.env.NODE_ENV === "production" || process.env.RAILWAY_ENVIRONMENT_ID)) {
  console.error("DATABASE_URL is not set. Point it at the Railway Postgres service.");
  process.exit(1);
}
const db = await openDb({ url, dataDir: path.join(root, ".data") });
const app = createApp({ db, adminPassword: process.env.ADMIN_PASSWORD, dist: path.join(root, "dist") });
const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, () => console.log(`Listening on ${port}`));
if ((process.env.ADMIN_PASSWORD ?? "").length < 12) console.warn("ADMIN_PASSWORD is missing or under 12 characters: admin is locked.");
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => server.close(async () => { await db.close(); process.exit(0); }));
}
