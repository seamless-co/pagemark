import { type BoxSelectionState, hiddenReason, type HiddenWordsState, type LineDescription, type LocatedQuote } from "pagemark-behaviours";
import type { PageReading, Reading } from "pagemark-core";

function sourceLabel(line: { source: PageReading["source"]; sourceReason?: string }): string {
  const source = line.source === "layer" ? "Text layer" : "OCR";
  return line.sourceReason ? `${source} (${line.sourceReason})` : source;
}

export function UnderPointer({ line, ready }: { line: LineDescription | null; ready: Reading | null }) {
  const ocrPages = ready ? ready.pages.filter((page) => page.source === "ocr").length : 0;
  return (
    <section>
      <h2>Under the pointer</h2>
      {line ? (
        <>
          <p className="read">{line.text}</p>
          <p className="meta">
            Page {line.page + 1} · {sourceLabel(line)}
            {line.leastSure === null ? "" : ` · least sure word ${line.leastSure}%`}
            {line.hiddenWords === 0 ? "" : ` · ${line.hiddenWords} hidden ${line.hiddenWords === 1 ? "word" : "words"}`}
          </p>
        </>
      ) : (
        <p className="note">
          {ready
            ? `Move the pointer over a line to see what was read there. ${ocrPages} of ${ready.pages.length} ${ready.pages.length === 1 ? "page was" : "pages were"} read by OCR.`
            : "Open a document first."}
        </p>
      )}
    </section>
  );
}

type HiddenWordsProps = {
  hiding: Pick<HiddenWordsState, "runs" | "count">;
  /** NOTE: the run a reader last went to, or null when what they last did was something else. */
  active: number | null;
  onShow(order: number): void;
};

export function HiddenWords({ hiding, active, onShow }: HiddenWordsProps) {
  if (hiding.runs.length === 0) return null;
  return (
    <section>
      <h2>Hidden words</h2>
      <p className="note">
        This file carries {hiding.count} {hiding.count === 1 ? "word" : "words"} a reader cannot see. Click one to go to its place.
      </p>
      <ul className="runs">
        {hiding.runs.map((run, order) => (
          <li key={`${run.page}-${run.firstWord}`}>
            <button type="button" aria-current={active === order} onClick={() => onShow(order)}>
              <span className="name">{run.text}</span>
              <span className="meta">
                Page {run.page + 1} · {hiddenReason(run)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

type QuotesProps = {
  text: string;
  quotes: ReadonlyArray<LocatedQuote>;
  /** NOTE: the quote whose places are marked, and which of its places is in focus. */
  active: { quote: number; occurrence: number } | null;
  disabled: boolean;
  onText(text: string): void;
  onShow(quote: number, occurrence: number): void;
};

export function Quotes({ text, quotes, active, disabled, onText, onShow }: QuotesProps) {
  return (
    <section>
      <h2>Quotes</h2>
      <textarea
        value={text}
        onChange={(event) => onText(event.target.value)}
        placeholder={"Paste one quote per line, then point at one to see it on the page"}
        rows={4}
        disabled={disabled}
      />
      <ul className="quotes">
        {quotes.map((entry, index) => {
          const isActive = active?.quote === index;
          const occurrence = isActive ? active.occurrence : 0;
          return (
            <li key={`${index}-${entry.quote}`}>
              <button
                type="button"
                aria-current={isActive}
                className={entry.matches.length === 0 ? "is-missing" : undefined}
                onMouseEnter={() => {
                  if (entry.matches.length > 0 && !isActive) onShow(index, 0);
                }}
                onClick={() => {
                  if (entry.matches.length > 0) onShow(index, isActive ? (occurrence + 1) % entry.matches.length : 0);
                }}
              >
                <span className="name">{entry.quote}</span>
                <span className="meta">
                  {entry.matches.length === 0
                    ? "Not found"
                    : isActive && entry.matches.length > 1
                      ? `${occurrence + 1} of ${entry.matches.length} · click for the next`
                      : `${entry.matches.length} ${entry.matches.length === 1 ? "place" : "places"} · page ${(entry.matches[0]?.page ?? 0) + 1}`}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

type BoxReadProps = Pick<BoxSelectionState, "region" | "read"> & { isCopied: boolean; onCopy(text: string): void };

export function BoxRead({ region, read, isCopied, onCopy }: BoxReadProps) {
  if (!region || !read) return <p className="note">Drag a rectangle on the page to read what is inside it.</p>;
  return (
    <>
      <p className="read">{read.text || "No words inside the box."}</p>
      <p className="meta">
        Page {region.page + 1} · x {Math.round(region.box.x)}, y {Math.round(region.box.y)}, {Math.round(region.box.width)} × {Math.round(region.box.height)} ·{" "}
        {read.wordCount} {read.wordCount === 1 ? "word" : "words"}
      </p>
      <button type="button" className="small" disabled={!read.text} onClick={() => onCopy(read.text)}>
        {isCopied ? "Copied" : "Copy text"}
      </button>
    </>
  );
}
