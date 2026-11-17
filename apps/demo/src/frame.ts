import "pagemark-viewer/viewer.css";
import "./frame.css";

import { LineHover, Search, textLines, viewerLinks } from "pagemark-behaviours";
import { openDocument, serverSource } from "pagemark-document";
import { type Attachment, createAttachments, createLinks, createMarks, createPictures, createPointer, createText, viewOver } from "pagemark-viewer";

import { documentUrl, listDocuments } from "./api.ts";

/**
 * NOTE: a viewer frame that is not pagemark's. This page lays out its own pages, keeps its own zoom, and draws its
 * own bar. Only what goes over a page is pagemark's: the pictures, the text a reader selects, the links, the marks,
 * a label of this page's own held beside a mark, and the pointer, each made over a view of this page's own elements.
 * It uses no framework, and it never tells pagemark that it zoomed.
 */
const PADDING = 28;
const STEP = 1.25;
const LEAST = 0.25;
const MOST = 6;

const byId = <T extends HTMLElement>(id: string) => globalThis.document.getElementById(id) as T;
const pane = byId<HTMLElement>("pane");
const column = byId<HTMLElement>("pages");

const wanted = new URLSearchParams(location.search).get("name");
const listed = (await listDocuments()).filter((entry) => entry.status === "ready");
const chosen = listed.find((entry) => entry.name === wanted) ?? listed[0];
if (!chosen) throw new Error("The server has no document to show.");

const opened = openDocument(serverSource(documentUrl(chosen.id)));
await opened.opened;

const pages = opened.sizes.map((size) => {
  const node = globalThis.document.createElement("div");
  node.className = "frame-page";
  column.append(node);
  return { node, size };
});
const widest = Math.max(1, ...pages.map((page) => page.size.width));
const fitted = () => Math.max(LEAST, (pane.clientWidth - PADDING * 2) / widest);
let zoom = fitted();
let isFitted = true;

function layOut() {
  for (const page of pages) {
    page.node.style.width = `${page.size.width * zoom}px`;
    page.node.style.height = `${page.size.height * zoom}px`;
  }
  byId("zoom").textContent = `${Math.round(zoom * 100)}%`;
}

/** NOTE: the frame's own zoom: it sizes its pages and keeps the middle of the pane where it was. Nothing here calls pagemark. */
function zoomTo(next: number) {
  const middle = { x: (pane.scrollLeft + pane.clientWidth / 2) / pane.scrollWidth, y: (pane.scrollTop + pane.clientHeight / 2) / pane.scrollHeight };
  zoom = Math.min(MOST, Math.max(LEAST, next));
  layOut();
  pane.scrollLeft = middle.x * pane.scrollWidth - pane.clientWidth / 2;
  pane.scrollTop = middle.y * pane.scrollHeight - pane.clientHeight / 2;
}
layOut();

const view = viewOver(pane, pages);
const marks = createMarks(view);
const text = createText(view);
const links = createLinks(view);
const attachments = createAttachments(view);
const search = new Search(opened);
const hover = new LineHover(opened);
const pointer = createPointer(view, { marksAt: marks.marksAt, onPointer: hover.onPointer });
const pictures = createPictures(view, { imageUrl: opened.pageImage, tileUrl: opened.tile, releaseImage: opened.release, onIdle: opened.whenIdle });

const showWords = () => {
  text.setText(textLines(opened.pages));
  links.setLinks(viewerLinks(opened.pages));
};
opened.subscribe(showWords);
showWords();

const label = globalThis.document.createElement("div");
label.className = "frame-label";
let held: Attachment | null = null;

/** NOTE: the frame's own label, held above the match in focus through every scroll and zoom. */
function labelMatch(found: ReturnType<typeof search.get>) {
  const match = found.matches[found.focused];
  const box = match?.rects[0];
  if (!match || !box) {
    held?.remove();
    held = null;
    return;
  }
  label.textContent = `Match ${found.focused + 1}`;
  const place = { page: match.page, box };
  if (held) held.move(place);
  else held = attachments.attach(label, place, { placement: "above" });
}

search.subscribe(() => {
  const found = search.get();
  marks.setLayer("marks", found.marks);
  marks.focusMark(found.focusedMarkIds, { reveal: true });
  labelMatch(found);
  byId("count").textContent = found.quote.trim() === "" ? "" : found.matches.length === 0 ? (found.isPartial ? "Reading…" : "Not found") : `${found.focused + 1} of ${found.matches.length}`;
});

hover.subscribe(() => {
  const hovered = hover.get();
  marks.setLayer("hover", hovered.marks);
  byId("line").textContent = hovered.line?.text ?? "";
});

const quote = byId<HTMLInputElement>("quote");
quote.addEventListener("input", () => search.set(quote.value));
quote.addEventListener("keydown", (event) => {
  if (event.key === "Enter") (event.shiftKey ? search.previous : search.next)();
});

/** NOTE: the page at the middle of the pane is shown in the bar, and told to the document, which fetches the words around it. */
const showPage = () => {
  const bounds = pane.getBoundingClientRect();
  const middle = view.pointAt(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
  if (!middle) return;
  byId("page").textContent = `${middle.page + 1} / ${pages.length}`;
  opened.near(middle.page);
};
view.onChange(showPage);
showPage();

byId("zoom-in").addEventListener("click", () => {
  isFitted = false;
  zoomTo(zoom * STEP);
});
byId("zoom-out").addEventListener("click", () => {
  isFitted = false;
  zoomTo(zoom / STEP);
});
byId("fit").addEventListener("click", () => {
  isFitted = true;
  zoomTo(fitted());
});
new ResizeObserver(() => {
  if (isFitted) zoomTo(fitted());
}).observe(pane);

/** NOTE: letting go: each part takes away what it laid over the frame's pages, and the frame's own elements stay as the frame made them. */
byId("close").addEventListener("click", () => {
  for (const part of [pictures, pointer, attachments, marks, text, links, view]) part.destroy();
  opened.close();
  byId("count").textContent = "Closed";
});
