import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { neon } from "@neondatabase/serverless";
import { EMPTY_CHOICE, type ChoiceMap, type ChoicePatch } from "./choices";

/**
 * Where her choices live: Neon Postgres (DATABASE_URL, from the Vercel
 * integration). In local development without DATABASE_URL, a JSON file
 * under .data/ stands in so the UI can be worked on offline.
 */
type Store = {
  getAll(): Promise<ChoiceMap>;
  update(id: string, patch: ChoicePatch): Promise<void>;
};

type Row = { university_id: string; favorite: boolean; ruled_out: string | null; notes: string };

let schemaReady: Promise<unknown> | null = null;

function neonStore(url: string): Store {
  const sql = neon(url);
  // Create the table on first use (idempotent), once per server instance.
  // Mirrors db/schema.sql, which `npm run db:migrate` applies by hand.
  const ready = () =>
    (schemaReady ??= sql`
      create table if not exists school_choices (
        university_id text primary key,
        favorite      boolean     not null default false,
        ruled_out     text,
        ruled_out_at  timestamptz,
        notes         text        not null default '',
        updated_at    timestamptz not null default now()
      )
    `.catch((e) => {
      schemaReady = null;
      throw e;
    }));
  return {
    async getAll() {
      await ready();
      const rows = (await sql`
        select university_id, favorite, ruled_out, notes from school_choices
      `) as Row[];
      return Object.fromEntries(
        rows.map((r) => [r.university_id, { favorite: r.favorite, ruledOut: r.ruled_out, notes: r.notes }]),
      );
    },
    async update(id, p) {
      await ready();
      const fav = p.favorite ?? null;
      const setRuledOut = "ruledOut" in p;
      const ruledOut = p.ruledOut ?? null;
      const notes = p.notes ?? null;
      await sql`
        insert into school_choices (university_id, favorite, ruled_out, ruled_out_at, notes)
        values (
          ${id},
          coalesce(${fav}::boolean, false),
          ${ruledOut}::text,
          case when ${ruledOut}::text is null then null else now() end,
          coalesce(${notes}::text, '')
        )
        on conflict (university_id) do update set
          favorite = coalesce(${fav}::boolean, school_choices.favorite),
          ruled_out = case when ${setRuledOut}::boolean then ${ruledOut}::text else school_choices.ruled_out end,
          ruled_out_at = case
            when not ${setRuledOut}::boolean then school_choices.ruled_out_at
            when ${ruledOut}::text is null then null
            else now() end,
          notes = coalesce(${notes}::text, school_choices.notes),
          updated_at = now()
      `;
    },
  };
}

function fileStore(): Store {
  const dir = `${process.cwd()}/.data`;
  const file = `${dir}/choices.json`;
  const read = async (): Promise<ChoiceMap> => {
    try {
      return JSON.parse(await readFile(file, "utf8"));
    } catch {
      return {};
    }
  };
  // Writes run one at a time and land atomically, so overlapping saves can't corrupt the file.
  let queue: Promise<unknown> = Promise.resolve();
  return {
    getAll: read,
    update(id, p) {
      const run = queue.then(async () => {
        const all = await read();
        all[id] = { ...EMPTY_CHOICE, ...all[id], ...p };
        await mkdir(dir, { recursive: true });
        await writeFile(`${file}.tmp`, JSON.stringify(all, null, 2));
        await rename(`${file}.tmp`, file);
      });
      queue = run.catch(() => {});
      return run;
    },
  };
}

let store: Store | null = null;

export function choicesStore(): Store {
  if (store) return store;
  const url = process.env.DATABASE_URL;
  if (url) return (store = neonStore(url));
  if (process.env.NODE_ENV !== "production") return (store = fileStore());
  throw new Error("DATABASE_URL is not set");
}
