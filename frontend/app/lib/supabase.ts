// Read-only access to the Pawtom index in Supabase (the `pawtom` schema, filled every minute by the indexer). Plain
// fetch against the Data API with the publishable key: the key only reads public chain data (RLS), so it is safe in
// the browser, and no client library is needed for a handful of GETs.
//
// Every reader here throws when Supabase cannot answer or the index has fallen behind; the callers then use their
// chain readers, so a Supabase outage degrades to the slower path instead of to wrong numbers.

const URL_ = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/+$/, "");
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

/** On when the project is configured; VITE_USE_SUPABASE=false turns it off without removing the keys. */
export const supabaseEnabled = !!URL_ && !!KEY && import.meta.env.VITE_USE_SUPABASE !== "false";

export const CHAIN_ID = 1301;

/**
 * The indexer picks a new block up within about a minute; Blockscout within seconds. Right after the visitor's own
 * transaction, history is read from the chain so it shows their trade at once; then the index takes over again.
 */
const OWN_WRITE_WINDOW_MS = 150_000;
let chainUntil = 0;
export function noteOwnWrite() {
  chainUntil = Date.now() + OWN_WRITE_WINDOW_MS;
}
/** Whether history should come from the index right now. */
export const readIndex = () => supabaseEnabled && Date.now() >= chainUntil;

/** The index is trusted while the indexer has written within this long (it runs every minute). */
const MAX_STALE_MS = 10 * 60_000;
/** PostgREST returns at most this many rows per request; longer reads page by keyset. */
const PAGE = 1000;

async function get<T>(path: string): Promise<T> {
  if (!supabaseEnabled) throw new Error("Supabase is not configured");
  const r = await fetch(`${URL_}/rest/v1/${path}`, {
    headers: { apikey: KEY!, "Accept-Profile": "pawtom", accept: "application/json" },
  });
  if (!r.ok) throw new Error(`Supabase ${r.status}`);
  return r.json() as Promise<T>;
}

let freshUntil = 0;
/** Throws unless the indexer has written recently. Checked at most once a minute. */
export async function assertFresh(): Promise<void> {
  if (Date.now() < freshUntil) return;
  if (!supabaseEnabled) throw new Error("Supabase is not configured");
  const r = await fetch(`${URL_}/rest/v1/rpc/indexer_status`, {
    method: "POST",
    headers: { apikey: KEY!, "Content-Profile": "pawtom", "Content-Type": "application/json" },
    body: "{}",
  });
  if (!r.ok) throw new Error(`Supabase ${r.status}`);
  const rows = (await r.json()) as { last_block: number; updated_at: string }[];
  const updated = Math.max(0, ...rows.map((s) => Date.parse(s.updated_at)));
  if (!(Date.now() - updated < MAX_STALE_MS)) throw new Error("The index is behind the chain");
  freshUntil = Date.now() + 60_000;
}

/**
 * Every row matching `filter`, newest first, paging by (block_number, log_index). 256-bit columns must be selected
 * as `col::text`: JSON numbers would lose their low digits.
 */
export async function getAll<T extends { block_number: number; log_index: number }>(
  table: string,
  select: string,
  filter: string,
  limit = Infinity,
): Promise<T[]> {
  const out: T[] = [];
  let before: T | null = null;
  while (out.length < limit) {
    const after: string = before
      ? `&or=(block_number.lt.${before.block_number},and(block_number.eq.${before.block_number},log_index.lt.${before.log_index}))`
      : "";
    const n = Math.min(PAGE, limit - out.length);
    const rows: T[] = await get<T[]>(
      `${table}?select=${select},block_number,log_index&${filter}${after}&order=block_number.desc,log_index.desc&limit=${n}`,
    );
    out.push(...rows);
    if (rows.length < n) break;
    before = rows[rows.length - 1];
  }
  return out;
}
