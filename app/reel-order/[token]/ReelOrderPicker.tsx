"use client";

import { motion, Reorder, useDragControls } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent } from "react";
import { acceptPulled, mergeOrder, moveToSpot, pageKey, type Reel, type ReelLists, type SharedOrder } from "@/lib/reel-order";
import styles from "./reel-order.module.css";
import Tour, { type TourStep } from "./Tour";

type Lists = ReelLists;

// Desktop and iPad landscape get the filmstrip; iPad portrait and phones get a scrolling list.
// Server render assumes desktop; the client corrects it on hydrate.
function useMedia(query: string, server: boolean) {
  return useSyncExternalStore(
    (onChange) => { const m = matchMedia(query); m.addEventListener("change", onChange); return () => m.removeEventListener("change", onChange); },
    () => matchMedia(query).matches,
    () => server,
  );
}

// Touch screens drag by the grip only, so a swipe on the card still scrolls
// (Motion docs: useDragControls + dragListener={false} + touch-action: none on the handle).
function ReelCard({ id, index, title, media, active, touch, dropClass, onSelect, onRemove, onDragging, onSpot }: {
  id: string; index: number; title?: string; media: string; active: boolean; touch: boolean; dropClass: string;
  onSelect: () => void; onRemove: () => void; onDragging: (on: boolean) => void; onSpot: (typed: string) => void;
}) {
  const controls = useDragControls();
  const dragged = useRef(false);
  return (
    <Reorder.Item
      value={id}
      className={`${styles.card} ${active ? styles.active : ""} ${dropClass}`}
      dragListener={!touch}
      dragControls={controls}
      onDragStart={() => { dragged.current = true; onDragging(true); }}
      onDragEnd={() => { setTimeout(() => { dragged.current = false; }, 0); onDragging(false); }}
      onClick={() => { if (!dragged.current) onSelect(); }}
      whileDrag={{ scale: 1.04, zIndex: 5 }}
    >
      <img src={`${media}/${id}.jpg`} alt="" draggable={false} />
      {/* Type a new spot number and press Enter (or click away) to move the play there. */}
      <input
        key={index}
        className={styles.spot}
        defaultValue={index + 1}
        inputMode="numeric"
        aria-label={`Spot for ${title}. Type a number to move it.`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); e.currentTarget.select(); }}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.currentTarget.value = String(index + 1); e.currentTarget.blur(); } }}
        onBlur={(e) => { const typed = e.currentTarget.value; e.currentTarget.value = String(index + 1); onSpot(typed); }}
      />
      <span>{title}</span>
      {touch && <span className={styles.grip} aria-hidden onPointerDown={(e) => controls.start(e)}>⠿</span>}
      <button className={styles.remove} aria-label={`Take out ${title}`} title="Take out (Delete key)" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onRemove(); }}>×</button>
    </Reorder.Item>
  );
}

const KEYS: [string[], string][] = [
  [["Space"], "Play or pause"],
  [["Shift", "Space"], "Keep playing on or off"],
  [["Delete"], "Take out the play you picked"],
  [["R"], "In the take-out box: move it to more plays"],
  [["D"], "In the take-out box: delete it"],
  [["Enter"], "Move the play you picked: type a spot, then Enter"],
  [["?"], "Show this list"],
];

export default function ReelOrderPicker({ reel, token, media, saved }: { reel: Reel; token: string; media: string; saved: SharedOrder | null }) {
  const titles = useMemo(() => new Map([...reel.timeline, ...reel.bench].map((clip) => [clip.id, clip.title])), [reel]);
  const [start] = useState<Lists>(() => mergeOrder(reel, saved));
  const [lists, setLists] = useState<Lists>(start);
  const [saving, setSaving] = useState<"saved" | "saving" | "error">("saved");
  const [current, setCurrent] = useState(start.timeline[0]);
  const [playNext, setPlayNext] = useState(true);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [message, setMessage] = useState("");
  const wide = useMedia("(min-width: 1024px)", true);
  const touch = useMedia("(pointer: coarse)", false);
  const strip = useRef<HTMLUListElement>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [touring, setTouring] = useState(false);
  const tourKey = "reel-order-tour-seen";

  // Show the guide once per device; "How it works" replays it.
  useEffect(() => {
    try { if (!localStorage.getItem(tourKey)) setTouring(true); } catch {}
  }, []);
  const closeTour = useCallback(() => { setTouring(false); try { localStorage.setItem(tourKey, "1"); } catch {} }, []);
  const tourSteps: TourStep[] = [
    { target: "[data-tour=reel]", title: "Set the order", text: touch ? "Hold ⠿ on a play and drag it up or down. Tap a play to watch it." : "Drag a play left or right to move it. Click a play to watch it." },
    { target: "[data-tour=add]", title: "Add more plays", text: "More plays are here. Open it to add one to your reel or trash it." },
    { target: "[data-tour=send]", title: "Send it to Jerami", text: "Every move saves for everyone with this link. Press this to tell Jerami it is done." },
  ];

  // One shared order: every move saves for everyone with the link, and an open page picks up
  // other people's saves every 10 s and when it comes back into view.
  // Saves go 1 at a time, each built on the version this page last saw; the server refuses a
  // save when someone else saved first (23M-494). Pulled orders apply only through
  // acceptPulled: newer, nothing unsaved, no drag under way (23M-495).
  const savedJson = useRef(JSON.stringify(start));
  const version = useRef(saved?.version ?? 0);
  const latestLists = useRef(lists);
  latestLists.current = lists;
  const inFlight = useRef(false);
  const dragging = useRef(false);
  const unsaved = () => JSON.stringify(latestLists.current) !== savedJson.current;

  const adopt = useCallback((latest: SharedOrder) => {
    version.current = latest.version;
    const next = mergeOrder(reel, latest);
    savedJson.current = JSON.stringify(next);
    setLists(next);
  }, [reel]);

  const flush = useCallback(async () => {
    if (inFlight.current || !unsaved()) return;
    inFlight.current = true;
    const snapshot = latestLists.current;
    let retry = false;
    try {
      const response = await fetch("/api/reel-order", { method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, version: version.current, ...snapshot }) });
      const body = await response.json().catch(() => ({}));
      if (response.status === 409 && body.saved) {
        adopt(body.saved);
        setMessage("Someone else changed the order at the same time. Their order is showing now. Please make your last move again.");
      } else if (response.ok) {
        version.current = body.version;
        savedJson.current = JSON.stringify(snapshot);
      } else retry = true;
    } catch { retry = true; }
    inFlight.current = false;
    if (retry) { setSaving("error"); setTimeout(() => void flush(), 3000); return; }
    if (unsaved()) void flush(); else setSaving("saved");
  }, [token, adopt]);

  useEffect(() => {
    if (JSON.stringify(lists) === savedJson.current) return;
    setSaving("saving");
    if (status === "sent") setStatus("idle");
    const timer = setTimeout(() => void flush(), 600);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lists, flush]);

  const pull = useCallback(async () => {
    if (document.hidden) return;
    try {
      const { saved: latest } = await (await fetch(`/api/reel-order?token=${token}`, { cache: "no-store" })).json();
      if (latest && acceptPulled({ pulledVersion: latest.version, knownVersion: version.current, unsaved: unsaved() || inFlight.current, dragging: dragging.current })) adopt(latest);
    } catch {}
  }, [token, adopt]);

  const setDragging = useCallback((on: boolean) => { dragging.current = on; if (!on) void pull(); }, [pull]);

  useEffect(() => {
    const timer = setInterval(pull, 10000);
    const ac = new AbortController(), signal = ac.signal;
    document.addEventListener("visibilitychange", pull, { signal });
    document.addEventListener("dragstart", () => { dragging.current = true; }, { signal });
    document.addEventListener("dragend", () => setDragging(false), { signal });
    return () => { clearInterval(timer); ac.abort(); };
  }, [pull, setDragging]);

  const move = (id: string, to: keyof Lists, index?: number) => setLists((prev) => {
    const next: Lists = { timeline: prev.timeline.filter((x) => x !== id), bench: prev.bench.filter((x) => x !== id), trashed: prev.trashed.filter((x) => x !== id) };
    const target = [...next[to]];
    target.splice(index ?? (to === "timeline" ? target.length : 0), 0, id);
    return { ...next, [to]: target };
  });

  const spot = lists.timeline.indexOf(current);
  const video = useRef<HTMLVideoElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const help = useRef<HTMLDialogElement>(null);
  const moveBox = useRef<HTMLDialogElement>(null);
  const [moving, setMoving] = useState<string | null>(null);
  useEffect(() => {
    const d = moveBox.current;
    if (moving && d && !d.open) d.showModal();
    if (!moving && d?.open) d.close();
  }, [moving]);
  const [helpOpen, setHelpOpen] = useState(false);
  useEffect(() => {
    const d = help.current;
    if (helpOpen && d && !d.open) d.showModal();
    if (!helpOpen && d?.open) d.close();
  }, [helpOpen]);

  // The native <dialog> gives a dimmed backdrop, Esc to close and trapped focus for free.
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (asking && !d.open) d.showModal();
    if (!asking && d.open) d.close();
  }, [asking]);

  function takeOut(to: "bench" | "trashed") {
    if (!asking) return;
    if (asking === current) { const i = lists.timeline.indexOf(asking); setCurrent(lists.timeline[i + 1] ?? lists.timeline[i - 1] ?? current); }
    move(asking, to);
    setAsking(null);
  }

  // One key handler for the page; pageKey holds the rules. Space works wherever focus sits after
  // a click; only text boxes keep it for typing. We blur the focused control so its own Space
  // click (fired on keyup) and the video's built-in toggle can't fire too. Enter still presses buttons.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target;
      const typing = t instanceof HTMLElement && (t.isContentEditable || t.matches("textarea, select, input:not([type=checkbox]):not([type=radio]):not([type=button])"));
      const onButton = t instanceof HTMLElement && !!t.closest("button, a, summary");
      const action = pageKey(e, { typing, onButton, busy: touring || !!asking || !!moving, helpOpen });
      if (!action) return;
      e.preventDefault();
      if (action === "help") { setHelpOpen((open) => !open); return; }
      if (action === "takeOut") { if (lists.timeline.includes(current)) setAsking(current); return; }
      if (action === "move") { if (lists.timeline.includes(current)) setMoving(current); return; }
      e.stopPropagation();
      const v = video.current;
      if (!v || e.repeat) return;
      if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();
      if (action === "playNext") setPlayNext((on) => !on);
      else if (v.paused || v.ended) { if (v.ended) v.currentTime = 0; void v.play(); }
      else v.pause();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [touring, asking, moving, helpOpen, current, lists.timeline]);

  function dropIndex(event: DragEvent) {
    const cards = [...(strip.current?.children ?? [])] as HTMLElement[];
    const i = cards.findIndex((card) => { const r = card.getBoundingClientRect(); return wide ? event.clientX < r.left + r.width / 2 : event.clientY < r.top + r.height / 2; });
    return i === -1 ? lists.timeline.length : i;
  }

  async function send() {
    setStatus("sending");
    setMessage("");
    try {
      const response = await fetch("/api/reel-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, order: lists.timeline, trashed: lists.trashed }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Something went wrong. Try again.");
      setStatus("sent");
      setMessage(`Sent! Jerami has your order of ${lists.timeline.length} plays. You can still change it and send again.`);
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "Something went wrong. Try again.");
    }
  }

  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <div>
          <h1>{reel.athlete} highlight order</h1>
          <p>Drag the plays into the order you want. Or pick a play, press Enter and type its new spot.</p>
          {saving === "error" && <p className={styles.saveState} role="status">Not saved. Check your connection.</p>}
        </div>
        <div className={styles.topActions}>
          <button onClick={() => setTouring(true)}>How it works</button>
          <button data-tour="send" className={styles.send} onClick={send} disabled={status === "sending" || lists.timeline.length === 0}>
            {status === "sending" ? "Sending…" : status === "sent" ? "Sent ✓" : "Done, send my order"}
          </button>
        </div>
      </header>
      {message && <p role="status" className={status === "error" ? styles.error : styles.notice}>{message}</p>}

      <main className={`${styles.main} ${panelOpen ? styles.mainOpen : ""}`}>
        <section className={styles.player} aria-label="Selected play">
          <div className={styles.playerHead}>
            <h2>{spot >= 0 ? `${spot + 1}. ` : ""}{titles.get(current)}</h2>
            {!touch && <button className={styles.keysButton} onClick={() => setHelpOpen(true)}>Keyboard shortcuts <kbd>?</kbd></button>}
            <label className={styles.toggle}>
              <input type="checkbox" checked={playNext} onChange={(e) => setPlayNext(e.target.checked)} /> Play the next one when it ends
            </label>
          </div>
          <video
            ref={video}
            key={current}
            className={styles.video}
            src={`${media}/${current}.mp4`}
            poster={`${media}/${current}.jpg`}
            controls
            autoPlay
            playsInline
            onEnded={() => { const next = lists.timeline[spot + 1]; if (playNext && spot >= 0 && next) setCurrent(next); }}
          />
        </section>

        {panelOpen && <aside id="more-plays" className={styles.panel} aria-label="More plays">
          <div className={styles.panelHead}>
            <h2>More plays <span>{lists.bench.length}</span></h2>
            <button onClick={() => setPanelOpen(false)}>Hide</button>
          </div>
          <p className={styles.hint}>{touch ? "Press Add to put a play at the end of your reel." : "Drag one down into your reel, or press Add."} Press Trash if you don&apos;t want it.</p>
          <ul className={styles.benchList}>
            {lists.bench.map((id) => (
              <li key={id} draggable={!touch} onDragStart={(e) => e.dataTransfer.setData("text/plain", id)} className={current === id ? styles.active : undefined}>
                <button className={styles.benchPlay} onClick={() => setCurrent(id)} aria-label={`Watch ${titles.get(id)}`}>
                  <img src={`${media}/${id}.jpg`} alt="" draggable={false} />
                  <span>{titles.get(id)}</span>
                </button>
                <div className={styles.benchActions}>
                  <button onClick={() => move(id, "timeline")}>Add</button>
                  <button onClick={() => move(id, "trashed")}>Trash</button>
                </div>
              </li>
            ))}
            {lists.bench.length === 0 && <li className={styles.empty}>No more plays here.</li>}
          </ul>
          {lists.trashed.length > 0 && (
            <details className={styles.trash}>
              <summary>Trash ({lists.trashed.length})</summary>
              <ul>
                {lists.trashed.map((id) => (
                  <li key={id}><span>{titles.get(id)}</span><button onClick={() => move(id, "bench")}>Put back</button></li>
                ))}
              </ul>
            </details>
          )}
        </aside>}
      </main>

      <section
        data-tour="reel"
        className={styles.film}
        aria-label="Your reel"
        onDragOver={(e) => { if (e.dataTransfer.types.includes("text/plain")) { e.preventDefault(); setDropAt(dropIndex(e)); } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropAt(null); }}
        onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData("text/plain"); if (titles.has(id)) { move(id, "timeline", dropIndex(e)); setCurrent(id); } setDropAt(null); }}
      >
        <div className={styles.filmHead}>
          <h2>Your reel <span>{lists.timeline.length} plays</span></h2>
          <small>{touch ? "Hold ⠿ to drag." : ""}</small>
          <button data-tour="add" className={styles.addMore} aria-expanded={panelOpen} aria-controls="more-plays" onClick={() => setPanelOpen((open) => !open)}>
            {panelOpen ? "Hide more plays" : `+ Add more plays (${lists.bench.length})`}
          </button>
        </div>
        {/* Motion auto-scrolls the nearest scrolling ancestor of the group, so the wrapper scrolls, not the group. */}
        <motion.div className={styles.stripScroll} layoutScroll>
        <Reorder.Group key={wide ? "x" : "y"} ref={strip} as="ul" axis={wide ? "x" : "y"} values={lists.timeline} onReorder={(timeline) => setLists((prev) => ({ ...prev, timeline }))} className={styles.strip}>
          {lists.timeline.map((id, i) => (
            <ReelCard
              key={id}
              id={id}
              index={i}
              title={titles.get(id)}
              media={media}
              active={current === id}
              touch={touch}
              dropClass={dropAt === i ? styles.dropBefore : dropAt === lists.timeline.length && i === lists.timeline.length - 1 ? styles.dropAfter : ""}
              onSelect={() => { setCurrent(id); if (!wide) window.scrollTo({ top: 0, behavior: "smooth" }); }}
              onRemove={() => setAsking(id)}
              onDragging={setDragging}
              onSpot={(typed) => setLists((prev) => ({ ...prev, timeline: moveToSpot(prev.timeline, id, typed) }))}
            />
          ))}
        </Reorder.Group>
        </motion.div>
      </section>
      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-labelledby="take-out-title"
        onClose={() => setAsking(null)}
        onClick={(e) => { if (e.target === e.currentTarget) setAsking(null); }}
        onKeyDown={(e) => { const k = e.key.toLowerCase(); if (k === "r") takeOut("bench"); if (k === "d") takeOut("trashed"); }}
      >
        <h2 id="take-out-title">Take out this play?</h2>
        <p>{asking ? titles.get(asking) : ""}</p>
        <div className={styles.dialogActions}>
          <button autoFocus onClick={() => takeOut("bench")}>Move to more plays{!touch && <kbd>R</kbd>}</button>
          <button className={styles.danger} onClick={() => takeOut("trashed")}>Delete{!touch && <kbd>D</kbd>}</button>
          <button onClick={() => setAsking(null)}>Cancel{!touch && <kbd>Esc</kbd>}</button>
        </div>
      </dialog>
      <dialog
        ref={moveBox}
        className={styles.dialog}
        aria-labelledby="move-title"
        onClose={() => setMoving(null)}
        onClick={(e) => { if (e.target === e.currentTarget) setMoving(null); }}
      >
        <h2 id="move-title">Move this play</h2>
        <p>{moving ? `${titles.get(moving)} is at spot ${lists.timeline.indexOf(moving) + 1} of ${lists.timeline.length}.` : ""}</p>
        <form
          className={styles.moveForm}
          onSubmit={(e) => {
            e.preventDefault();
            const typed = String(new FormData(e.currentTarget).get("spot") ?? "");
            if (moving) setLists((prev) => ({ ...prev, timeline: moveToSpot(prev.timeline, moving, typed) }));
            setMoving(null);
          }}
        >
          {moving && <input key={moving} name="spot" autoFocus inputMode="numeric" autoComplete="off" aria-label="New spot number" placeholder="Spot number" />}
          <button type="submit">Move<kbd>Enter</kbd></button>
        </form>
      </dialog>
      <dialog
        ref={help}
        className={styles.dialog}
        aria-labelledby="keys-title"
        onClose={() => setHelpOpen(false)}
        onClick={(e) => { if (e.target === e.currentTarget) setHelpOpen(false); }}
      >
        <h2 id="keys-title">Keyboard shortcuts</h2>
        <dl className={styles.keyList}>
          {KEYS.map(([keys, label]) => (
            <div key={label}><dt>{label}</dt><dd>{keys.map((k) => <kbd key={k}>{k}</kbd>)}</dd></div>
          ))}
        </dl>
        <div className={styles.dialogActions}>
          <button autoFocus onClick={() => setHelpOpen(false)}>Close<kbd>Esc</kbd></button>
        </div>
      </dialog>
      {touring && <Tour steps={tourSteps} onClose={closeTour} />}
      <div className={styles.bottomBar}>
        <button data-tour="send" className={styles.send} onClick={send} disabled={status === "sending" || lists.timeline.length === 0}>
          {status === "sending" ? "Sending…" : status === "sent" ? "Sent ✓" : "Done, send my order"}
        </button>
      </div>
    </div>
  );
}
