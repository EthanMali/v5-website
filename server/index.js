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
// SITE_URL is the official address, e.g. https://ethanmalimon.dev. Set it once that address loads.
const official = process.env.SITE_URL ? new URL(process.env.SITE_URL) : null;
const siteUrl = official?.origin ?? (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : "");
const app = createApp({ db, siteUrl, canonicalHost: official?.hostname, adminPassword: process.env.ADMIN_PASSWORD, dist: path.join(root, "dist") });
const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, () => console.log(`Listening on ${port}`));
if ((process.env.ADMIN_PASSWORD ?? "").length < 12) console.warn("ADMIN_PASSWORD is missing or under 12 characters: admin is locked.");
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => server.close(async () => { await db.close(); process.exit(0); }));
}
