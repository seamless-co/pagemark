import { markIds, markOfKind, paragraphNote, type Side } from "pagemark-behaviours";
import type { Box } from "pagemark-core";
import { serverSource } from "pagemark-document";
import { PagemarkAttachment, PagemarkViewer, useDocument, useLinkedViewers, useParagraphComparison } from "pagemark-react";
import type { Viewer } from "pagemark-viewer";
import { useState } from "react";

import { documentUrl } from "./api.ts";

type Under = { side: Side; change: number; page: number; box: Box };

/** NOTE: a version to compare is named by its id alone. Its words come through its document, which the comparison reads. */
type Version = { id: string; name: string };

export function CompareView({ before, after, onClose }: { before: Version; after: Version; onClose: () => void }) {
  const beforeDocument = useDocument(before.id, () => serverSource(documentUrl(before.id)));
  const afterDocument = useDocument(after.id, () => serverSource(documentUrl(after.id)));
  const comparison = useParagraphComparison(beforeDocument, afterDocument);
  const { changes, focused, isPartial, next, previous, focus } = comparison;
  const [under, setUnder] = useState<Under | null>(null);
  /** NOTE: the change a reader points at in the list, which rings its marks on both sides and moves neither. */
  const [pointed, setPointed] = useState<number | null>(null);
  const [viewers, setViewers] = useState<{ before: Viewer | null; after: Viewer | null }>({ before: null, after: null });
  useLinkedViewers([viewers.before, viewers.after]);

  const hovered = under ? changes[under.change] : undefined;

  const pane = (side: Side) => {
    const marks = side === "before" ? comparison.marksBefore : comparison.marksAfter;
    const document = side === "before" ? beforeDocument : afterDocument;
    return (
      <div className="pane">
        <p className="pane-title">
          {side === "before" ? "Before" : "After"} · {(side === "before" ? before : after).name}
        </p>
        <PagemarkViewer
          className="viewer"
          document={document}
          text={null}
          marks={marks}
          focusedMarkId={side === "before" ? comparison.focusedBefore : comparison.focusedAfter}
          pointedMarkId={pointed === null ? null : markIds(marks, pointed)}
          onPointerMarks={(over) => {
            const mark = markOfKind(over, "paragraph");
            const box = mark?.rects[0];
            setUnder(mark && box ? { side, change: mark.of.order, page: mark.page, box } : null);
          }}
          onPress={(_point, pressed) => {
            const mark = markOfKind(pressed, "paragraph");
            if (mark) focus(mark.of.order);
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
          <span className="count">{isPartial ? "Reading…" : changes.length === 0 ? "No differences" : `Change ${focused + 1} of ${changes.length}`}</span>
          <button type="button" onClick={previous} disabled={changes.length === 0} aria-label="Previous change">
            ↑
          </button>
          <button type="button" onClick={next} disabled={changes.length === 0} aria-label="Next change">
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
          {changes.length === 0 ? <p className="note">{isPartial ? "Reading both versions…" : "The two documents read the same."}</p> : null}
          <ul className="changes">
            {changes.map((change, index) => (
              <li key={`${index}-${change.kind}`}>
                <button
                  type="button"
                  aria-current={index === focused}
                  className={`is-${change.kind}`}
                  onClick={() => focus(index)}
                  onMouseEnter={() => setPointed(index)}
                  onMouseLeave={() => setPointed(null)}
                >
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
