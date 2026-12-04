// Parent reel-order picker. The reel lives in the public `reel-orders` bucket under an
// unguessable token; the repo is public, so tokens never live in source.
export type ReelClip = { id: string; title: string };
export type Reel = { reel_id: string; athlete: string; timeline: ReelClip[]; bench: ReelClip[] };
export type ReelLists = { timeline: string[]; bench: string[]; trashed: string[] };
export type SharedOrder = ReelLists & { savedAt: string; version: number };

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

// One shared order per reel. Each save is the next version, orders/v000001.json, v000002 …,
// written without overwrite: Supabase refuses a name that exists (KeyAlreadyExists), so only
// 1 save can become each version and a late save built on an old version is refused
// (Supabase "Standard Uploads"; optimistic concurrency, as in Cosmos DB If-Match).
// The list call is a database query, so it always sees the newest file. Older saves were
// named by time (orders/2026-…json); "v" sorts after digits, so versions win, and a timed
// file reads as version 0.
// ponytail: 1 small file per save, never pruned; 23M-496 prunes old ones.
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
  if (!file.ok) return null;
  return { ...(await file.json()), version: Number(/^v(\d+)\.json$/.exec(newest.name)?.[1] ?? 0) };
}

// Save on top of `base`, the version this page last saw. Refused when someone saved first.
export async function saveSharedOrder(token: string, lists: ReelLists, base: number): Promise<{ ok: true; version: number } | { ok: false }> {
  const version = base + 1, savedAt = new Date().toISOString();
  const response = await storage(`reel-orders/${token}/orders/v${String(version).padStart(6, "0")}.json`, { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...lists, savedAt }) });
  const text = await response.text();
  if (response.ok) return { ok: true, version };
  if (text.includes("KeyAlreadyExists")) return { ok: false };
  throw new Error(`shared order save ${response.status} ${text}`);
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
// Check the raw lists: merging first would hide a duplicate that replaced a missing clip.
export function checkLists(reel: Reel, value: unknown): ReelLists | null {
  const v = value as Partial<ReelLists> | null;
  const lists = [v?.timeline, v?.bench, v?.trashed];
  if (!lists.every(Array.isArray)) return null;
  const ids = (lists as unknown[][]).flat();
  const known = new Set([...reel.timeline, ...reel.bench].map((clip) => clip.id));
  if (ids.length !== known.size || new Set(ids).size !== ids.length || !ids.every((id) => known.has(id as string))) return null;
  return v as ReelLists;
}

// Take another viewer's order only when it is newer than the version this page has, the page
// has no unsaved move, and no play is being dragged (hold it until the drop; dnd-kit's
// "local during drag, persist on drop" pattern). Older or same-age reads never win.
export function acceptPulled(s: { pulledVersion: number; knownVersion: number; unsaved: boolean; dragging: boolean }) {
  return s.pulledVersion > s.knownVersion && !s.unsaved && !s.dragging;
}

// What a key press does on the order page. Space plays or pauses, ? opens or closes the shortcut
// box. While the box or tour is open, keys rest. Enter only confirms inside the spot box.
export type PageKey = "play" | "help" | null;
export function pageKey(
  e: { key: string; code: string; shiftKey: boolean; metaKey: boolean; ctrlKey: boolean; altKey: boolean },
  s: { typing: boolean; busy: boolean; helpOpen: boolean },
): PageKey {
  if (e.metaKey || e.ctrlKey || e.altKey || s.typing) return null;
  if (e.key === "?") return s.busy ? null : "help";
  if (s.busy || s.helpOpen) return null;
  return e.code === "Space" ? "play" : null;
}

// Typing a spot number in the box by the title moves the play there (1 = first). Numbers past either end go to
// that end. Anything that is not a number, or the play's own spot, leaves the order alone.
export function moveToSpot(order: string[], id: string, typed: string) {
  const from = order.indexOf(id), n = Number.parseInt(typed, 10);
  if (from < 0 || Number.isNaN(n)) return order;
  const to = Math.min(Math.max(n, 1), order.length) - 1;
  if (to === from) return order;
  const next = order.filter((x) => x !== id);
  next.splice(to, 0, id);
  return next;
}

// The page has no "more plays" list, so every play is in the reel: any extra or trashed play
// goes at the end. An order that already has them all comes back unchanged.
export function allIn(lists: ReelLists): ReelLists {
  if (!lists.bench.length && !lists.trashed.length) return lists;
  return { timeline: [...lists.timeline, ...lists.bench, ...lists.trashed], bench: [], trashed: [] };
}
