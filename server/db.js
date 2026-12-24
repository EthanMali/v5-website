// Postgres in production. Without DATABASE_URL, local runs use an embedded
// Postgres (PGlite) so nothing has to be installed.
const SCHEMA = `
create table if not exists projects (
  id bigint generated always as identity primary key,
  title text not null, category text not null, summary text not null,
  details text not null default '', before_image text, after_image text,
  created_at timestamptz not null default now());
create table if not exists experiences (
  id bigint generated always as identity primary key,
  role text not null, company text not null, location text not null,
  start_date text not null, end_date text not null, summary text not null,
  skills text not null default '', created_at timestamptz not null default now());
create table if not exists hands_on_entries (
  id bigint generated always as identity primary key,
  title text not null, category text not null, work_date text not null,
  location text not null, summary text not null, details text not null default '',
  tools text not null default '', image text, published boolean not null default true,
  sort_order int not null default 0, created_at timestamptz not null default now());
create table if not exists images (
  id text primary key, type text not null, bytes bytea not null,
  created_at timestamptz not null default now());
-- Stored uncompressed, so one part of a video can be read without loading all of it.
alter table images alter column bytes set storage external;
create table if not exists gallery (
  id bigint generated always as identity primary key,
  url text not null, type text not null, caption text not null default '',
  created_at timestamptz not null default now());
create table if not exists sessions (
  token_hash text primary key, password_hash text not null, expires_at timestamptz not null);
create table if not exists schedule_settings (
  id int primary key default 1 check (id = 1),
  timezone text not null default 'America/Los_Angeles',
  hours jsonb not null default '{"1":[["09:00","17:00"]],"2":[["09:00","17:00"]],"3":[["09:00","17:00"]],"4":[["09:00","17:00"]],"5":[["09:00","17:00"]],"6":[],"7":[]}',
  days_off jsonb not null default '[]',
  buffer_minutes int not null default 15,
  notice_hours int not null default 12);
insert into schedule_settings (id) values (1) on conflict do nothing;
create table if not exists schedule_links (
  id bigint generated always as identity primary key,
  token text not null unique, title text not null, guest_name text not null,
  guest_email text not null default '', duration int not null,
  mode text not null check (mode in ('zoom','in_person','phone')),
  location text not null default '', message text not null default '',
  hours jsonb, days_ahead int not null, revoked boolean not null default false,
  created_at timestamptz not null default now());
create table if not exists bookings (
  id bigint generated always as identity primary key,
  link_id bigint not null references schedule_links(id) on delete cascade,
  start_at timestamptz not null, end_at timestamptz not null,
  guest_name text not null, guest_email text not null, guest_phone text not null default '',
  note text not null default '', cancelled_by text,
  created_at timestamptz not null default now(),
  constraint no_double_booking exclude using gist (tstzrange(start_at, end_at) with &&) where (cancelled_by is null));
alter table bookings add column if not exists guest_timezone text not null default '';
create table if not exists client_emails (
  id bigint generated always as identity primary key,
  key text not null unique, to_name text not null default '', to_email text not null,
  subject text not null, message text not null,
  status text not null default 'sending' check (status in ('sending','sent','failed')),
  created_at timestamptz not null default now());
create table if not exists client_files (
  id text primary key, email_id bigint references client_emails(id) on delete cascade,
  name text not null, type text not null, size int not null, bytes bytea not null,
  created_at timestamptz not null default now());
create table if not exists client_projects (
  id bigint generated always as identity primary key,
  token text not null unique, title text not null, client_name text not null,
  client_email text not null default '', summary text not null default '',
  status text not null default 'planning' check (status in ('planning','in_progress','review','done')),
  active boolean not null default true, created_at timestamptz not null default now());
create table if not exists project_updates (
  id bigint generated always as identity primary key,
  project_id bigint not null references client_projects(id) on delete cascade,
  message text not null default '', created_at timestamptz not null default now());
alter table client_files add column if not exists update_id bigint references project_updates(id) on delete cascade;
alter table client_files add column if not exists sign_token text unique;
alter table client_files add column if not exists signer_name text;
alter table client_files add column if not exists signer_email text;
alter table client_files add column if not exists signer_ip text;
alter table client_files add column if not exists signed_at timestamptz;
alter table client_files add column if not exists signed_bytes bytea;
create unique index if not exists one_booking_per_link on bookings (link_id) where cancelled_by is null;
`;

export async function openDb({ url, dataDir } = {}) {
  let db;
  if (url) {
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({ connectionString: url, max: 8 });
    pool.on("error", (e) => console.error("Idle database connection failed:", e.message));
    db = {
      query: async (text, params) => (await pool.query(text, params)).rows,
      exec: (text) => pool.query(text),
      async tx(fn) {
        const client = await pool.connect();
        try {
          await client.query("begin");
          const result = await fn(async (text, params) => (await client.query(text, params)).rows);
          await client.query("commit");
          return result;
        } catch (e) {
          await client.query("rollback").catch(() => {});
          throw e;
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
    };
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const lite = new PGlite(dataDir);
    db = {
      query: async (text, params) => (await lite.query(text, params)).rows,
      exec: (text) => lite.exec(text),
      tx: (fn) => lite.transaction((t) => fn(async (text, params) => (await t.query(text, params)).rows)),
      close: () => lite.close(),
    };
  }
  await db.exec(SCHEMA);
  return db;
}
