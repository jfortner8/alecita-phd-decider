-- Her per-school decisions. One row per school she has touched.
create table if not exists school_choices (
  university_id text primary key,
  favorite      boolean     not null default false,
  ruled_out     text,
  ruled_out_at  timestamptz,
  notes         text        not null default '',
  updated_at    timestamptz not null default now()
);
