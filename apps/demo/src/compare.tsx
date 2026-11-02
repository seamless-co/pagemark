import { type Change, compareReadings, type Reading } from "pagemark-core";
import type { Viewer, ViewerMark } from "pagemark-viewer";
import { PagemarkAttachment, PagemarkViewer } from "pagemark-viewer/react";
import { useCallback, useMemo, useState } from "react";

import { pageImageUrl } from "./api.ts";

type Side = "before" | "after";
type Under = { side: Side; change: number; span: number };

function sideMarks(changes: ReadonlyArray<Change>, side: Side): ViewerMark[] {
  return changes.flatMap((change, index) =>
    change[side].map((span, order) => ({
      id: `change-${index}-${order}`,
      page: span.page,
      rects: span.rects,
      tone: side === "before" ? "removed" : "added",
    })),
  );
}

function underOf(side: Side, ids: ReadonlyArray<string>): Under | null {
  const id = ids.find((entry) => entry.startsWith("change-"));
  if (!id) return null;
  const [, change = "0", span = "0"] = id.split("-");
  return { side, change: Number(change), span: Number(span) };
}

function summaryOf(change: Change): string {
  if (change.kind === "added") return `+ ${change.afterText}`;
  if (change.kind === "removed") return `− ${change.beforeText}`;
  return `${change.beforeText} → ${change.afterText}`;
}

export function CompareView({ before, after, onClose }: { before: Reading; after: Reading; onClose: () => void }) {
  const changes = useMemo(() => compareReadings(before.pages, after.pages), [before, after]);
  const [active, setActive] = useState(0);
  const [under, setUnder] = useState<Under | null>(null);
  const [viewers, setViewers] = useState<{ before: Viewer | null; after: Viewer | null }>({ before: null, after: null });

  const beforePages = useMemo(() => before.pages.map(({ width, height }) => ({ width, height })), [before]);
  const afterPages = useMemo(() => after.pages.map(({ width, height }) => ({ width, height })), [after]);
  const beforeUrl = useCallback((page: number, scale: number) => pageImageUrl(before.id, page, scale), [before.id]);
  const afterUrl = useCallback((page: number, scale: number) => pageImageUrl(after.id, page, scale), [after.id]);
  const beforeMarks = useMemo(() => sideMarks(changes, "before"), [changes]);
  const afterMarks = useMemo(() => sideMarks(changes, "after"), [changes]);

  const current = changes[active];
  const step = (by: number) => setActive((index) => (changes.length === 0 ? 0 : (index + by + changes.length) % changes.length));
  const press = (side: Side) => (_point: unknown, ids: ReadonlyArray<string>) => {
    const pressed = underOf(side, ids);
    if (pressed) setActive(pressed.change);
  };

  const hovered = under ? changes[under.change] : undefined;
  const hoveredSpan = under && hovered ? hovered[under.side][under.span] : undefined;
  const hoveredRect = hoveredSpan?.rects[0];
  const note = !under || !hovered ? "" : under.side === "before" ? (hovered.afterText ? `Now: ${hovered.afterText}` : "Removed") : hovered.beforeText ? `Was: ${hovered.beforeText}` : "Added";

  const pane = (side: Side) => (
    <div className="pane">
      <p className="pane-title">
        {side === "before" ? "Before" : "After"} · {(side === "before" ? before : after).name}
      </p>
      <PagemarkViewer
        className="viewer"
        pages={side === "before" ? beforePages : afterPages}
        imageUrl={side === "before" ? beforeUrl : afterUrl}
        marks={side === "before" ? beforeMarks : afterMarks}
        focusedMarkId={current && current[side].length > 0 ? `change-${active}-0` : null}
        onPointerMarks={(ids) => setUnder(underOf(side, ids))}
        onPress={press(side)}
        onViewer={(created) => setViewers((known) => ({ ...known, [side]: created }))}
      />
    </div>
  );

  return (
    <>
      <main className="stage compare">
        <div className="bar">
          <span className="count">
            {changes.length === 0 ? "No differences" : `Change ${active + 1} of ${changes.length}`}
          </span>
          <button type="button" onClick={() => step(-1)} disabled={changes.length === 0} aria-label="Previous change">
            ↑
          </button>
          <button type="button" onClick={() => step(1)} disabled={changes.length === 0} aria-label="Next change">
            ↓
          </button>
          <span className="spacer" />
          <button type="button" onClick={onClose}>
            Close comparison
          </button>
        </div>
        <div className="panes">
          {pane("before")}
          {pane("after")}
        </div>
        {under && hoveredSpan && hoveredRect ? (
          <PagemarkAttachment viewer={viewers[under.side]} page={hoveredSpan.page} box={hoveredRect} placement="above">
            <div className="tip">{note}</div>
          </PagemarkAttachment>
        ) : null}
      </main>
      <aside className="panel">
        <section>
          <h2>Changes</h2>
          {changes.length === 0 ? <p className="note">The two documents read the same.</p> : null}
          <ul className="changes">
            {changes.map((change, index) => (
              <li key={`${index}-${change.kind}`}>
                <button type="button" aria-current={index === active} className={`is-${change.kind}`} onClick={() => setActive(index)}>
                  <span className="meta">{change.kind}</span>
                  <span className="text">{summaryOf(change)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </>
  );
}
