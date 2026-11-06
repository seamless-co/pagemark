import type { PageReading } from "pagemark-core";
import type { ViewerLink } from "pagemark-viewer";

/** NOTE: every link the pages' readings carry, as the viewer takes them. */
export function viewerLinks(pages: ReadonlyArray<PageReading>): ViewerLink[] {
  return pages.flatMap((page) =>
    (page.links ?? []).map((link): ViewerLink => ("url" in link ? { page: page.index, box: link.box, url: link.url } : { page: page.index, box: link.box, toPage: link.page })),
  );
}
