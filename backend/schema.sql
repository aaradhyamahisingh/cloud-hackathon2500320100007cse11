create table tenants(id uuid primary key default gen_random_uuid(), name text not null, invite_code text unique not null);
create table users(id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id),
  email text unique not null, password_hash text not null, role text not null check (role in ('owner','member')));
create table files(id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id),
  name text not null, unique(tenant_id, name));
create table versions(file_id uuid references files(id) on delete cascade, version_no int, size int not null,
  mime text not null, storage_key text not null, uploaded_by text not null, created_at timestamptz default now(),
  primary key(file_id, version_no));
create table shares(token text primary key, file_id uuid not null references files(id) on delete cascade, expires_at timestamptz not null);
create table activity(id bigserial primary key, tenant_id uuid not null, user_email text not null,
  action text not null, file_name text not null, at timestamptz default now());
-- blocks Supabase's public API; only our backend can read these tables
alter table tenants enable row level security;
alter table users enable row level security;
alter table files enable row level security;
alter table versions enable row level security;
alter table shares enable row level security;
alter table activity enable row level security;
