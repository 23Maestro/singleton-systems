// Parent reel-order picker. The reel lives in the public `reel-orders` bucket under an
// unguessable token; the repo is public, so tokens never live in source.
export type ReelClip = { id: string; title: string };
export type Reel = { reel_id: string; athlete: string; timeline: ReelClip[]; bench: ReelClip[] };
export type ReelLists = { timeline: string[]; bench: string[]; trashed: string[] };
export type SharedOrder = ReelLists & { savedAt: string };

// The order page's own address. It serves nothing else (see proxy.ts).
export const ORDER_HOST = "highlight-order.vercel.app";

const TOKEN = /^[a-f0-9]{24}$/;

export function reelMediaBase(token: string) {
  return `${process.env.SUPABASE_URL?.replace(/\/$/, "")}/storage/v1/object/public/reel-orders/${token}`;
}

export async function loadReel(token: string): Promise<Reel | null> {
  if (!TOKEN.test(token) || !process.env.SUPABASE_URL) return null;
  const response = await fetch(`${reelMediaBase(token)}/reel.json`, { next: { revalidate: 60 } });
  if (!response.ok) return null;
  return response.json();
}

// One shared order per reel. Each save is a new file, orders/<savedAt>.json; the newest name
// wins. Overwriting one file read back stale copies for a while (Supabase "Standard Uploads"
// docs: upload to a new path instead of overwriting), which made moves snap back.
// The list call is a database query, so it always sees the newest file.
// ponytail: 1 small file per save, never pruned; prune old ones if a reel gets thousands.
function storage(path: string, init: RequestInit = {}) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const headers = new Headers(init.headers);
  headers.set("apikey", key);
  headers.set("Authorization", `Bearer ${key}`);
  return fetch(`${process.env.SUPABASE_URL?.replace(/\/$/, "")}/storage/v1/object/${path}`, { ...init, headers, cache: "no-store" });
}

export async function loadSharedOrder(token: string): Promise<SharedOrder | null> {
  if (!TOKEN.test(token) || !process.env.SUPABASE_URL) return null;
  const list = await storage("list/reel-orders", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prefix: `${token}/orders/`, limit: 1, sortBy: { column: "name", order: "desc" } }) });
  const [newest] = list.ok ? await list.json() : [];
  if (!newest?.name) return null;
  const file = await storage(`authenticated/reel-orders/${token}/orders/${newest.name}`);
  return file.ok ? file.json() : null;
}

export async function saveSharedOrder(token: string, lists: ReelLists, savedAt: string) {
  const response = await storage(`reel-orders/${token}/orders/${savedAt}.json`, { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...lists, savedAt }) });
  if (!response.ok) throw new Error(`shared order save ${response.status} ${await response.text()}`);
}

// Fit a saved order to the current reel: drop unknown or repeated ids, then add any clip
// Jerami added since, where reel.json puts it (end of the reel or the extras).
export function mergeOrder(reel: Reel, saved: Partial<ReelLists> | null): ReelLists {
  const known = new Set([...reel.timeline, ...reel.bench].map((clip) => clip.id));
  const seen = new Set<string>();
  const keep = (ids: unknown) => (Array.isArray(ids) ? ids : []).filter((id): id is string => typeof id === "string" && known.has(id) && !seen.has(id) && !!seen.add(id));
  const next = { timeline: keep(saved?.timeline), bench: keep(saved?.bench), trashed: keep(saved?.trashed) };
  next.timeline.push(...keep(reel.timeline.map((c) => c.id)));
  next.bench.push(...keep(reel.bench.map((c) => c.id)));
  return next;
}

// The order a parent sends must be clips from this reel, each used once.
export function checkOrder(reel: Reel, order: unknown, trashed: unknown) {
  const known = new Set([...reel.timeline, ...reel.bench].map((clip) => clip.id));
  const list = (value: unknown) => Array.isArray(value) && value.every((id) => typeof id === "string" && known.has(id)) ? value as string[] : null;
  const picked = list(order), gone = list(trashed ?? []);
  if (!picked || !gone || picked.length === 0) return null;
  if (new Set([...picked, ...gone]).size !== picked.length + gone.length) return null;
  return { order: picked, trashed: gone };
}

// A shared save must hold every clip of this reel exactly once across the 3 lists.
export function checkLists(reel: Reel, value: unknown): ReelLists | null {
  const v = value as Partial<ReelLists> | null;
  const merged = mergeOrder(reel, v);
  const sent = [v?.timeline, v?.bench, v?.trashed];
  if (!sent.every(Array.isArray)) return null;
  const count = sent.reduce((n, ids) => n + (ids as unknown[]).length, 0);
  const all = merged.timeline.length + merged.bench.length + merged.trashed.length;
  return count === all && count === reel.timeline.length + reel.bench.length ? merged : null;
}

