import type { DocumentSummary, Reading } from "pagemark-core";
import { useViewerControls } from "pagemark-react";
import type { Viewer } from "pagemark-viewer";
import { useState } from "react";

import { documentUrl } from "./api.ts";

type SidebarProps = {
  documents: ReadonlyArray<DocumentSummary>;
  activeId: string | null;
  error: string | null;
  /** NOTE: the open document once it is read, whose pages are listed as thumbnails. */
  ready: Reading | null;
  /** NOTE: the thumbnails are fetched only once the pages on screen are sharp, so they do not hold those up. */
  isSettled: boolean;
  /** NOTE: the thumbnails say which page is in view and go to the one pressed, both through the viewer's controls. */
  viewer: Viewer | null;
  onUpload(file: File | undefined): void;
  onOpen(id: string): void;
};

export function Sidebar({ documents, activeId, error, ready, isSettled, viewer, onUpload, onOpen }: SidebarProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const { page: pageInView, goToPage } = useViewerControls(viewer);

  return (
    <aside className="side">
      <h1>pagemark</h1>
      <label
        className={isDragOver ? "upload is-over" : "upload"}
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragOver(false);
          onUpload(event.dataTransfer.files[0]);
        }}
      >
        <input
          type="file"
          accept="application/pdf,image/png,image/jpeg"
          onChange={(event) => {
            onUpload(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
        Drop a PDF or a picture here, or click to choose one
      </label>
      {error ? <p className="error">{error}</p> : null}
      <section>
        <h2>Documents</h2>
        {documents.length === 0 ? <p className="note">Nothing uploaded yet.</p> : null}
        <ul className="documents">
          {documents.map((entry) => (
            <li key={entry.id}>
              <button type="button" aria-current={entry.id === activeId} onClick={() => onOpen(entry.id)}>
                <span className="name">{entry.name}</span>
                <span className="meta">
                  {entry.status === "ready"
                    ? `${entry.pageCount} ${entry.pageCount === 1 ? "page" : "pages"}`
                    : entry.status === "reading"
                      ? `Reading page ${entry.pagesRead + 1} of ${entry.pageCount || "?"}`
                      : `Failed: ${entry.error ?? "unknown error"}`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      {ready ? (
        <section>
          <h2>Pages</h2>
          <ul className="thumbs">
            {ready.pages.map((page) => (
              <li key={page.index}>
                <button type="button" aria-current={page.index === pageInView} onClick={() => goToPage(page.index)}>
                  <img
                    src={isSettled ? `${documentUrl(ready.id)}/pages/${page.index}/image?scale=0.5` : undefined}
                    alt=""
                    loading="lazy"
                    style={{ aspectRatio: `${page.width} / ${page.height}` }}
                  />
                  <span className="meta">
                    {page.index + 1} · {page.source === "layer" ? "text layer" : "OCR"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </aside>
  );
}
