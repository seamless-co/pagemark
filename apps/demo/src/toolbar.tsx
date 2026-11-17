import type { DocumentSummary } from "pagemark-core";
import { useViewerControls } from "pagemark-react";
import type { Viewer } from "pagemark-viewer";
import type { Ref } from "react";

import { DRAW_MODES, type DrawMode } from "./drawn-document.ts";

/** NOTE: `text` leaves a drag over words to the browser, which selects them; `region` reports the drag, and a box is drawn. */
export type DragMode = "text" | "region";

type FindBoxProps = {
  inputRef: Ref<HTMLInputElement>;
  query: string;
  /** NOTE: what to say beside the box: which match is in focus of how many, or that there is none. */
  count: string;
  hasMatches: boolean;
  disabled: boolean;
  onQuery(query: string): void;
  onStep(by: number): void;
};

export function FindBox({ inputRef, query, count, hasMatches, disabled, onQuery, onStep }: FindBoxProps) {
  return (
    <>
      <input
        ref={inputRef}
        type="search"
        placeholder="Find a quote on the pages"
        value={query}
        disabled={disabled}
        onChange={(event) => onQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") onStep(event.shiftKey ? -1 : 1);
        }}
      />
      <span className="count" aria-live="polite">
        {count}
      </span>
      <button type="button" onClick={() => onStep(-1)} disabled={!hasMatches} aria-label="Previous match">
        ↑
      </button>
      <button type="button" onClick={() => onStep(1)} disabled={!hasMatches} aria-label="Next match">
        ↓
      </button>
    </>
  );
}

type CompareWithProps = { others: ReadonlyArray<DocumentSummary>; value: string | null; disabled: boolean; onChange(id: string | null): void };

export function CompareWith({ others, value, disabled, onChange }: CompareWithProps) {
  return (
    <select aria-label="Compare with an earlier version" value={value ?? ""} disabled={disabled} onChange={(event) => onChange(event.target.value || null)}>
      <option value="">Compare with…</option>
      {others.map((entry) => (
        <option key={entry.id} value={entry.id}>
          {entry.name}
        </option>
      ))}
    </select>
  );
}

type DrawnByProps = { value: DrawMode; title: string; disabled: boolean; onChange(mode: DrawMode): void };

export function DrawnBy({ value, title, disabled, onChange }: DrawnByProps) {
  return (
    <select
      aria-label="Who draws the pages"
      title={title}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(DRAW_MODES.find((mode) => mode === event.target.value) ?? "server")}
    >
      <option value="server">Drawn by the server</option>
      <option value="browser">Drawn by this browser</option>
      <option value="auto">Server first, then this browser</option>
    </select>
  );
}

type DragModesProps = { value: DragMode; disabled: boolean; onChange(mode: DragMode): void };

export function DragModes({ value, disabled, onChange }: DragModesProps) {
  return (
    <div className="modes" role="group" aria-label="What dragging on the page does">
      <button type="button" aria-pressed={value === "text"} onClick={() => onChange("text")} disabled={disabled}>
        Select text
      </button>
      <button type="button" aria-pressed={value === "region"} onClick={() => onChange("region")} disabled={disabled}>
        Drag a box
      </button>
    </div>
  );
}

/**
 * NOTE: the part of the bar that is the viewer's: where the reader is, how far in, and what the zoom is held to.
 * It is given the viewer and nothing else. What it shows and what its buttons do both come from the viewer's
 * controls, so it holds no state, and a bar of any other shape could be put in its place.
 */
export function ViewControls({ viewer }: { viewer: Viewer | null }) {
  const { zoom, fit, spread, page, pageCount, canZoomIn, canZoomOut, zoomIn, zoomOut, fitWidth, fitPage, rotateLeft, rotateRight, setSpread } = useViewerControls(viewer);
  const pair = spread === "double" && page + 2 <= pageCount ? `Pages ${page + 1} and ${page + 2} of ${pageCount}` : `Page ${page + 1} of ${pageCount}`;
  const disabled = viewer === null;
  return (
    <>
      <span className="readout">{viewer ? pair : ""}</span>
      <button type="button" onClick={zoomOut} disabled={!canZoomOut} aria-label="Zoom out">
        −
      </button>
      <span className="readout zoom">{viewer ? `${Math.round(zoom * 100)}%` : ""}</span>
      <button type="button" onClick={zoomIn} disabled={!canZoomIn} aria-label="Zoom in">
        +
      </button>
      <div className="modes" role="group" aria-label="What the zoom is held to">
        <button type="button" aria-pressed={fit === "width"} onClick={fitWidth} disabled={disabled}>
          Fit width
        </button>
        <button type="button" aria-pressed={fit === "page"} onClick={fitPage} disabled={disabled}>
          Fit page
        </button>
      </div>
      <button type="button" aria-pressed={spread === "double"} onClick={() => setSpread(spread === "double" ? "single" : "double")} disabled={disabled}>
        Two pages
      </button>
      <button type="button" onClick={rotateLeft} disabled={disabled} aria-label="Turn the pages left">
        ↺
      </button>
      <button type="button" onClick={rotateRight} disabled={disabled} aria-label="Turn the pages right">
        ↻
      </button>
    </>
  );
}
