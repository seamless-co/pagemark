import { type PageLink, safeLinkUrl } from "pagemark-core";

import type { PdfPageText } from "./seams.ts";

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * NOTE: the links of a page as a reading keeps them. One is left out when it has no area to press, when its address
 * is not safe to follow, or when the page it leads to is not in the file.
 */
export function pageLinks(text: PdfPageText, pageCount: number): PageLink[] {
  const links: PageLink[] = [];
  for (const link of text.links ?? []) {
    const box = { x: round(link.left), y: round(link.top), width: round(link.right - link.left), height: round(link.bottom - link.top) };
    if (box.width <= 0 || box.height <= 0) continue;
    const url = link.url === undefined ? null : safeLinkUrl(link.url);
    if (url) links.push({ box, url });
    else if (link.url === undefined && link.page !== undefined && Number.isInteger(link.page) && link.page >= 0 && link.page < pageCount) links.push({ box, page: link.page });
  }
  return links;
}
