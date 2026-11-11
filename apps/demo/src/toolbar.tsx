import type { DocumentSummary } from "pagemark-core";
import type { Viewer } from "pagemark-viewer";
import type { Ref, RefObject } from "react";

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

type ViewControlsProps = {
  viewer: RefObject<Viewer | null>;
  /** NOTE: left empty while no document is ready, when there is no page or zoom to tell of. */
  page: string;
  zoom: string;
  disabled: boolean;
};

export function ViewControls({ viewer, page, zoom, disabled }: ViewControlsProps) {
  return (
    <>
      <span className="readout">{page}</span>
      <button type="button" onClick={() => viewer.current?.zoomOut()} disabled={disabled} aria-label="Zoom out">
        −
      </button>
      <span className="readout zoom">{zoom}</span>
      <button type="button" onClick={() => viewer.current?.zoomIn()} disabled={disabled} aria-label="Zoom in">
        +
      </button>
      <button type="button" onClick={() => viewer.current?.fitWidth()} disabled={disabled}>
        Fit width
      </button>
    </>
  );
}
