import type { PagemarkDocument } from "pagemark-document";
import type { ViewerOptions } from "pagemark-viewer";

/**
 * NOTE: what a viewer needs of an open document to be built: its pages' sizes and its pictures. Hand it to
 * `createViewer` once the document has opened, since the sizes are not known before.
 * NOTE: a document is also told when the screen is idle, with `viewer.on("idle", document.whenIdle)`, and which page
 * the reader is at, with `viewer.on("pageInView", document.near)`, so the words around it are fetched.
 */
export function documentViewerOptions(document: PagemarkDocument): ViewerOptions {
  return { pages: document.sizes, imageUrl: document.pageImage, tileUrl: document.tile, releaseImage: document.release };
}
