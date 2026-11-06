import { paragraphChangeOf, paragraphNote, type Side } from "pagemark-behaviours";
import type { Box, Reading } from "pagemark-core";
import { PagemarkAttachment, PagemarkViewer, useLinkedViewers, useParagraphComparison } from "pagemark-react";
import type { Viewer } from "pagemark-viewer";
import { useCallback, useMemo, useState } from "react";

import { pageImageUrl, pageTileUrl } from "./api.ts";

type Under = { side: Side; change: number; page: number; box: Box };

export function CompareView({ before, after, onClose }: { before: Reading; after: Reading; onClose: () => void }) {
  const { changes, marksBefore, marksAfter, focusOf } = useParagraphComparison(before, after);
  const [active, setActive] = useState(0);
  const [under, setUnder] = useState<Under | null>(null);
  const [viewers, setViewers] = useState<{ before: Viewer | null; after: Viewer | null }>({ before: null, after: null });
  useLinkedViewers([viewers.before, viewers.after]);

  const beforePages = useMemo(() => before.pages.map(({ width, height }) => ({ width, height })), [before]);
  const afterPages = useMemo(() => after.pages.map(({ width, height }) => ({ width, height })), [after]);
  const beforeUrl = useCallback((page: number, scale: number) => pageImageUrl(before.id, page, scale), [before.id]);
  const afterUrl = useCallback((page: number, scale: number) => pageImageUrl(after.id, page, scale), [after.id]);
  const beforeTileUrl = useCallback((page: number, scale: number, box: Box) => pageTileUrl(before.id, page, scale, box), [before.id]);
  const afterTileUrl = useCallback((page: number, scale: number, box: Box) => pageTileUrl(after.id, page, scale, box), [after.id]);

  const step = (by: number) => setActive((index) => (changes.length === 0 ? 0 : (index + by + changes.length) % changes.length));
  const hovered = under ? changes[under.change] : undefined;

  const pane = (side: Side) => {
    const marks = side === "before" ? marksBefore : marksAfter;
    return (
      <div className="pane">
        <p className="pane-title">
          {side === "before" ? "Before" : "After"} · {(side === "before" ? before : after).name}
        </p>
        <PagemarkViewer
          className="viewer"
          pages={side === "before" ? beforePages : afterPages}
          imageUrl={side === "before" ? beforeUrl : afterUrl}
          tileUrl={side === "before" ? beforeTileUrl : afterTileUrl}
          marks={marks}
          focusedMarkId={focusOf(active, side)}
          onPointerMarks={(ids) => {
            const change = paragraphChangeOf(ids);
            const mark = marks.find((each) => ids.includes(each.id));
            const box = mark?.rects[0];
            setUnder(change !== null && mark && box ? { side, change, page: mark.page, box } : null);
          }}
          onPress={(_point, ids) => {
            const pressed = paragraphChangeOf(ids);
            if (pressed !== null) setActive(pressed);
          }}
          onViewer={(created) => setViewers((known) => ({ ...known, [side]: created }))}
        />
      </div>
    );
  };

  return (
    <>
      <main className="stage compare">
        <div className="bar">
          <span className="count">{changes.length === 0 ? "No differences" : `Change ${active + 1} of ${changes.length}`}</span>
          <button type="button" onClick={() => step(-1)} disabled={changes.length === 0} aria-label="Previous change">
            ↑
          </button>
          <button type="button" onClick={() => step(1)} disabled={changes.length === 0} aria-label="Next change">
            ↓
          </button>
          <span className="spacer" />
          <button type="button" onClick={() => viewers.after?.zoomOut()} aria-label="Zoom out">
            −
          </button>
          <button type="button" onClick={() => viewers.after?.zoomIn()} aria-label="Zoom in">
            +
          </button>
          <button type="button" onClick={() => viewers.after?.fitWidth()}>
            Fit width
          </button>
          <button type="button" onClick={onClose}>
            Close comparison
          </button>
        </div>
        <div className="panes">
          {pane("before")}
          {pane("after")}
        </div>
        {under && hovered ? (
          <PagemarkAttachment viewer={viewers[under.side]} page={under.page} box={under.box} placement="above">
            <div className="tip">{paragraphNote(hovered, under.side)}</div>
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
                  {change.before.text && change.kind !== "moved" ? <span className="text was">{change.before.text}</span> : null}
                  {change.after.text ? <span className="text now">{change.after.text}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </>
  );
}
