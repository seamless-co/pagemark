import type { PagemarkDocument } from "pagemark-document";
import type { ViewerOptions } from "pagemark-viewer";

/**
 * NOTE: what a viewer needs of an open document: its pages' sizes, its pictures, and word that the screen is idle.
 * Spread it into `createViewer`'s options once the document has opened, since the sizes are not known before.
 */
export function documentViewerOptions(document: PagemarkDocument): Pick<ViewerOptions, "pages" | "imageUrl" | "tileUrl" | "releaseImage" | "onIdle"> {
  return { pages: document.sizes, imageUrl: document.pageImage, tileUrl: document.tile, releaseImage: document.release, onIdle: document.whenIdle };
}
