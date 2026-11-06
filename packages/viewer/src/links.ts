import { safeLinkUrl } from "pagemark-core";

import { element, placeOver } from "./dom.ts";
import type { Stage } from "./stage.ts";
import type { ViewerLink } from "./types.ts";
import type { Viewport } from "./viewport.ts";

/**
 * NOTE: owns the links over the pages. Each is an anchor of the page it lies on, so the browser itself opens it, a
 * keyboard reaches it, and a screen reader announces it.
 * CONSTRAINT: an address is checked here as well as where the reading was made, since the links come from the caller
 * and the caller may have them from anywhere. One that fails is not drawn.
 */
export type Links = {
  setLinks(links: ReadonlyArray<ViewerLink>): void;
  destroy(): void;
};

export function createLinks(stage: Stage, viewport: Viewport): Links {
  const hosts = new Map<number, HTMLDivElement>();

  const hostOf = (index: number) => {
    const page = stage.pages[index];
    if (!page) return null;
    let host = hosts.get(index);
    if (!host) {
      host = element("pm-links");
      hosts.set(index, host);
      page.node.insertBefore(host, page.marks);
    }
    return host;
  };

  return {
    setLinks(links) {
      for (const host of hosts.values()) host.replaceChildren();
      for (const link of links) {
        const page = stage.pages[link.page];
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
          anchor.rel = "noopener noreferrer";
          anchor.setAttribute("aria-label", link.label ?? url);
        } else {
          const to = link.toPage;
          if (!stage.pages[to]) continue;
          anchor.href = `#page-${to + 1}`;
          anchor.setAttribute("aria-label", link.label ?? `Page ${to + 1}`);
          anchor.addEventListener("click", (event) => {
            event.preventDefault();
            viewport.goToPage(to);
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
