import type { UniversityFacts } from "@/data/universities";

/** "5.6M", "190k", "850". */
export function formatPop(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(n);
}

const KIND = { urban: "Urban", suburban: "Suburban", town: "Town", rural: "Rural" } as const;

/** "Urban · Atlanta metro (5.6M)", "Town of 30k · 33 km from the Binghamton (186k) metro". */
export function settingLabel(s: NonNullable<UniversityFacts["setting"]>) {
  const head = s.kind === "town" && s.townPop ? `Town of ${formatPop(s.townPop)}` : KIND[s.kind];
  if (!s.metro) return head;
  const m = `${s.metro.name} (${formatPop(s.metro.pop)})`;
  return s.metro.km === 0
    ? `${head} · ${s.metro.name} metro (${formatPop(s.metro.pop)})`
    : `${head} · ${s.metro.km} km from the ${m} metro`;
}

/** "Allatoona" → "Lake Allatoona"; names that already say what they are stay. */
export function lakeName(l: NonNullable<UniversityFacts["lake"]>) {
  if (!l.name) return `a ${l.areaKm2} km² lake`;
  return /\b(lake|lac|lago|loch|lough|reservoir|water|pond|lagoon|embalse|albufera|barragem|pantano|bassin)\b|see$|meer$|sjön?$|järvi$|vatn(et)?$|jezioro|tó$/i.test(l.name)
    ? l.name
    : `Lake ${l.name}`;
}

export const km = (n: number) => (n <= 1 ? "under 1 km" : `${n.toLocaleString("en")} km`);

/** Teaching languages other than English and Spanish, or null when there are none. */
export function languageFlag(f: UniversityFacts | null) {
  if (!f || f.languages.every((l) => l === "English" || l === "Spanish")) return null;
  return f.languages.join(" & ");
}

type Tone = "ok" | "mixed" | "warn";
const TONE: Record<Tone, string> = {
  ok: "bg-[var(--basis-visa)]/15",
  mixed: "bg-[var(--star)]/15",
  warn: "bg-red-500/15",
};

/**
 * The short language note for a school taught mainly in something other than
 * English or Spanish: what its own doctoral pages say about doing her PhD in English.
 */
export function languageNote(f: UniversityFacts | null): { text: string; tone: Tone } | null {
  const lang = languageFlag(f);
  if (!f || !lang) return null;
  switch (f.phdLanguage?.verdict) {
    case "english":
      return { text: `PhD in English · courses mainly in ${lang}`, tone: "ok" };
    case "depends":
      return { text: `PhD in English in some departments · courses mainly in ${lang}`, tone: "mixed" };
    case "local":
      return { text: `PhD mainly in ${lang}`, tone: "warn" };
    default:
      return { text: `Courses mainly in ${lang} · PhD language unconfirmed`, tone: "mixed" };
  }
}

/** The language note as a small chip, for the map's hover and the list rows. */
export function LanguageBadge({ facts, className = "" }: { facts: UniversityFacts | null; className?: string }) {
  const note = languageNote(facts);
  if (!note) return null;
  return (
    <div className={`rounded px-1.5 py-0.5 text-xs font-medium ${TONE[note.tone]} ${className}`}>{note.text}</div>
  );
}

const YES = { yes: "Yes", no: "No", depends: "Depends on the department", partly: "Partly", unknown: "Not stated" } as const;

/** The full language finding: verdict, summary, programs and sources. */
function LanguageBox({ facts }: { facts: UniversityFacts }) {
  const note = languageNote(facts);
  const p = facts.phdLanguage;
  if (!note) return null;
  return (
    <div className={`space-y-2 rounded-lg px-3 py-2.5 ${TONE[note.tone]}`}>
      <div className="font-medium">{note.text}</div>
      {p && p.verdict !== "unconfirmed" ? (
        <>
          <p>{p.summary}</p>
          <dl className="space-y-0.5 text-xs">
            <div className="flex gap-2">
              <dt className="w-32 shrink-0 text-muted">Thesis in English</dt>
              <dd>{YES[p.thesisInEnglish]}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-32 shrink-0 text-muted">Courses in English</dt>
              <dd>{YES[p.coursesInEnglish]}</dd>
            </div>
          </dl>
          {p.programs.length > 0 && (
            <ul className="space-y-0.5 text-xs">
              {p.programs.map((g) => (
                <li key={g.url + g.name}>
                  <a href={g.url} target="_blank" rel="noreferrer" className="text-[var(--basis-eu)] underline-offset-2 hover:underline">
                    {g.name}
                  </a>
                  <span className="text-muted"> · {g.language}</span>
                </li>
              ))}
            </ul>
          )}
          {p.sources.length > 0 && (
            <p className="text-[11px] text-muted">
              Sources:{" "}
              {p.sources.map((u, i) => (
                <span key={u}>
                  {i > 0 && ", "}
                  <a href={u} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
                    {host(u)}
                  </a>
                </span>
              ))}
              {p.confidence !== "high" && ` · ${p.confidence} confidence`}
            </p>
          )}
        </>
      ) : (
        <p className="text-xs text-muted">
          {p?.summary ?? "Not checked yet."}
          {facts.englishPhdCommon && " English-taught PhDs are common in this country."}
        </p>
      )}
    </div>
  );
}

export function host(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** "Public · 29,677 students". */
export function schoolLine(f: UniversityFacts | null) {
  if (!f) return null;
  const parts = [];
  if (f.control) parts.push(f.control === "public" ? "Public" : "Private");
  if (f.students) parts.push(`${f.students.toLocaleString("en")} students`);
  return parts.length ? parts.join(" · ") : null;
}

/** The map's hover summary: "Public · 29,677 students", "Urban · Atlanta metro". */
export function briefLines(f: UniversityFacts | null) {
  if (!f) return [];
  const lines: string[] = [];
  const school = schoolLine(f);
  if (school) lines.push(school);
  const s = f.setting;
  if (s) {
    const head = s.kind === "town" && s.townPop ? `Town of ${formatPop(s.townPop)}` : KIND[s.kind];
    lines.push(s.metro?.km === 0 ? `${head} · ${s.metro.name} metro` : head);
  }
  return lines;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <dt className="w-28 shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 text-[11px] font-semibold tracking-wide text-muted uppercase">{title}</h3>
      {children}
    </section>
  );
}

const WARM = "#e8793a";
const COLD = "#5b8fd6";

/** A year as one bar: warm days, days in between, cold days. */
function YearBar({ warm, cold }: { warm: number; cold: number }) {
  // A day can be both (hot afternoon, near-freezing night) in a few dry places.
  const total = Math.max(365, warm + cold);
  const mild = total - warm - cold;
  const pct = (n: number) => `${(n / total) * 100}%`;
  return (
    <div className="mb-2">
      <div className="flex h-2.5 overflow-hidden rounded-full bg-[var(--line)]" aria-hidden>
        <div style={{ width: pct(warm), background: WARM }} />
        <div style={{ width: pct(mild) }} />
        <div style={{ width: pct(cold), background: COLD }} />
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 tabular-nums">
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full" style={{ background: WARM }} />
          {warm} warm days <span className="text-muted">(high 25°C+)</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full" style={{ background: COLD }} />
          {cold} cold days <span className="text-muted">(low under 5°C)</span>
        </span>
      </div>
    </div>
  );
}

/** Website, school, place, water, weather and language, for the map's school window and the list. */
export function SchoolFacts({ website, facts }: { website: string | null; facts: UniversityFacts | null }) {
  const c = facts?.climate;
  const school = website || facts?.control || facts?.students;
  return (
    <div className="space-y-4 text-sm">
      {facts && <LanguageBox facts={facts} />}
      {school && (
        <Section title="School">
          <dl className="space-y-1 tabular-nums">
            {website && (
              <Row label="Website">
                <a
                  href={website}
                  target="_blank"
                  rel="noreferrer"
                  className="break-all text-[var(--basis-eu)] underline-offset-2 hover:underline"
                >
                  {host(website)}
                </a>
              </Row>
            )}
            {facts?.control && <Row label="Type">{facts.control === "public" ? "Public" : "Private"}</Row>}
            {facts?.students && (
              <Row label="Students">
                {facts.students.toLocaleString("en")}
                {facts.studentsYear && <span className="text-muted"> ({facts.studentsYear})</span>}
              </Row>
            )}
          </dl>
        </Section>
      )}
      {facts && (
        <Section title="Place">
          <dl className="space-y-1 tabular-nums">
            {facts.setting && <Row label="Setting">{settingLabel(facts.setting)}</Row>}
            <Row label="Coast">{km(facts.coastKm)}</Row>
            <Row label="Nearest lake">
              {facts.lake ? (
                <>
                  {lakeName(facts.lake)}, {km(facts.lake.km)}
                  {facts.lake.name && (
                    <span className="text-muted"> · {facts.lake.areaKm2.toLocaleString("en")} km²</span>
                  )}
                </>
              ) : (
                <span className="text-muted">none within 250 km</span>
              )}
            </Row>
          </dl>
        </Section>
      )}
      {c && (
        <Section title="Weather">
          <YearBar warm={c.warmDays} cold={c.coldDays} />
          <dl className="space-y-1 tabular-nums">
            <Row label="Hottest month">avg high {c.hotMonthHigh}°C</Row>
            <Row label="Coldest month">avg low {c.coldMonthLow}°C</Row>
            {c.coldestNight !== null && <Row label="Coldest night">about {c.coldestNight}°C in a typical year</Row>}
            {c.rainMm !== null && (
              <Row label="Rain">
                {c.rainMm.toLocaleString("en")} mm a year
                {c.rainyDays !== null && <span className="text-muted"> · {c.rainyDays} rainy days</span>}
              </Row>
            )}
          </dl>
          <p className="mt-1.5 text-xs text-muted">
            Temperatures from the {c.station} station, {km(c.stationKm)} away
          </p>
        </Section>
      )}
    </div>
  );
}
