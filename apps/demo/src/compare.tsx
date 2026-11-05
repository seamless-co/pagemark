import { changeMarkId, changeNote, changeOf, changeSummary, type Side } from "pagemark-behaviours";
import type { Box, Reading } from "pagemark-core";
import { PagemarkAttachment, PagemarkViewer, useComparison } from "pagemark-react";
import type { Viewer } from "pagemark-viewer";
import { useCallback, useMemo, useState } from "react";

import { pageImageUrl, pageTileUrl } from "./api.ts";

type Under = { side: Side; change: number; span: number };

export function CompareView({ before, after, onClose }: { before: Reading; after: Reading; onClose: () => void }) {
  const { changes, marksBefore: beforeMarks, marksAfter: afterMarks } = useComparison(before, after);
  const [active, setActive] = useState(0);
  const [under, setUnder] = useState<Under | null>(null);
  const [viewers, setViewers] = useState<{ before: Viewer | null; after: Viewer | null }>({ before: null, after: null });

  const beforePages = useMemo(() => before.pages.map(({ width, height }) => ({ width, height })), [before]);
  const afterPages = useMemo(() => after.pages.map(({ width, height }) => ({ width, height })), [after]);
  const beforeUrl = useCallback((page: number, scale: number) => pageImageUrl(before.id, page, scale), [before.id]);
  const afterUrl = useCallback((page: number, scale: number) => pageImageUrl(after.id, page, scale), [after.id]);
  const beforeTileUrl = useCallback((page: number, scale: number, box: Box) => pageTileUrl(before.id, page, scale, box), [before.id]);
  const afterTileUrl = useCallback((page: number, scale: number, box: Box) => pageTileUrl(after.id, page, scale, box), [after.id]);

  const current = changes[active];
  const step = (by: number) => setActive((index) => (changes.length === 0 ? 0 : (index + by + changes.length) % changes.length));
  const press = (_point: unknown, ids: ReadonlyArray<string>) => {
    const pressed = changeOf(ids);
    if (pressed) setActive(pressed.change);
  };

  const hovered = under ? changes[under.change] : undefined;
  const hoveredSpan = under && hovered ? hovered[under.side][under.span] : undefined;
  const hoveredRect = hoveredSpan?.rects[0];
  const note = under && hovered ? changeNote(hovered, under.side) : "";

  const pane = (side: Side) => (
    <div className="pane">
      <p className="pane-title">
        {side === "before" ? "Before" : "After"} · {(side === "before" ? before : after).name}
      </p>
      <PagemarkViewer
        className="viewer"
        pages={side === "before" ? beforePages : afterPages}
        imageUrl={side === "before" ? beforeUrl : afterUrl}
        tileUrl={side === "before" ? beforeTileUrl : afterTileUrl}
        marks={side === "before" ? beforeMarks : afterMarks}
        focusedMarkId={current && current[side].length > 0 ? changeMarkId(active) : null}
        onPointerMarks={(ids) => {
          const found = changeOf(ids);
          setUnder(found ? { side, ...found } : null);
        }}
        onPress={press}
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
                  <span className="text">{changeSummary(change)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </>
  );
}
