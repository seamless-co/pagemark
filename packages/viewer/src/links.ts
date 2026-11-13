import { safeLinkUrl } from "pagemark-core";

import { placeOver } from "./dom.ts";
import { pageLayer } from "./page-layers.ts";
import type { ViewerLink } from "./types.ts";
import type { Part, View } from "./view.ts";

/**
 * NOTE: owns the links over the pages. Each is an anchor of the page it lies on, so the browser itself opens it, a
 * keyboard reaches it, and a screen reader announces it.
 * CONSTRAINT: an address is checked here as well as where the reading was made, since the links come from the caller
 * and the caller may have them from anywhere. One that fails is not drawn.
 */
export type Links = Part & {
  /**
   * NOTE: lays links over the pages. One with an address opens it in a new tab, and only when the address is a web,
   * mail or telephone address; one to a page goes there.
   */
  setLinks(links: ReadonlyArray<ViewerLink>): void;
};

export function createLinks(view: View): Links {
  const hosts = new Map<number, HTMLDivElement>();

  const hostOf = (index: number) => {
    const page = view.pages[index];
    if (!page) return null;
    let host = hosts.get(index);
    if (!host) {
      host = pageLayer(page, "links");
      hosts.set(index, host);
    }
    return host;
  };

  return {
    setLinks(links) {
      for (const host of hosts.values()) host.replaceChildren();
      for (const link of links) {
        const page = view.pages[link.page];
        const host = hostOf(link.page);
        if (!page || !host) continue;
        const anchor = document.createElement("a");
        anchor.className = "pm-link";
        anchor.draggable = false;
        if ("url" in link) {
          const url = safeLinkUrl(link.url);
          if (!url) continue;
          anchor.href = url;
          anchor.target = "_blank";
          anchor.rel = "noopener noreferrer nofollow";
          anchor.setAttribute("aria-label", link.label ?? url);
        } else {
          const to = link.toPage;
          if (!view.pages[to]) continue;
          anchor.href = `#page-${to + 1}`;
          anchor.setAttribute("aria-label", link.label ?? `Page ${to + 1}`);
          anchor.addEventListener("click", (event) => {
            event.preventDefault();
            view.goToPage(to);
          });
        }
        placeOver(anchor, link.box, page.size);
        host.append(anchor);
      }
    },

    destroy() {
      for (const host of hosts.values()) host.remove();
      hosts.clear();
    },
  };
}
