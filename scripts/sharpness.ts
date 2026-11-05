import type { Page } from "playwright";

export type Sharpness = {
  pictures: number;
  pictureMegapixels: number;
  largestPictureMegapixels: number;
  tiles: number;
  tileMegapixels: number;
  /** NOTE: of the part of the pages the pane shows, the share covered by a picture with at least 0.9 of the screen's own pixels. */
  sharpShare: number;
  /** NOTE: the picture pixels for each screen pixel at the middle of the pane, where 1 is as sharp as the screen can show. */
  sharpnessAtMiddle: number;
};

/** NOTE: what the viewer on a page holds right now and how sharp it is where the pane is, sampled every 16 pixels. */
export function sharpnessOf(page: Page): Promise<Sharpness> {
  return page.evaluate(() => {
    const pane = document.querySelector<HTMLElement>(".pm-scroll");
    if (!pane) throw new Error("No viewer on the page.");
    const view = pane.getBoundingClientRect();
    const density = window.devicePixelRatio;
    const drawn = [...document.querySelectorAll<HTMLImageElement>(".pm-page .pm-image[data-scale], .pm-page .pm-tile")]
      .filter((image) => image.naturalWidth > 0)
      .map((image) => {
        const box = image.getBoundingClientRect();
        return { box, isTile: image.classList.contains("pm-tile"), megapixels: (image.naturalWidth * image.naturalHeight) / 1e6, sharpness: image.naturalWidth / (box.width * density) };
      });
    const sharpestAt = (x: number, y: number) =>
      Math.max(0, ...drawn.filter(({ box }) => x >= box.left && x < box.right && y >= box.top && y < box.bottom).map((image) => image.sharpness));
    let onPage = 0;
    let sharp = 0;
    for (let x = view.left + 8; x < view.right; x += 16) {
      for (let y = view.top + 8; y < view.bottom; y += 16) {
        if (!document.elementFromPoint(x, y)?.closest(".pm-page")) continue;
        onPage += 1;
        if (sharpestAt(x, y) >= 0.9) sharp += 1;
      }
    }
    const total = (images: typeof drawn) => Number(images.reduce((sum, image) => sum + image.megapixels, 0).toFixed(1));
    const pictures = drawn.filter((image) => !image.isTile);
    const tiles = drawn.filter((image) => image.isTile);
    return {
      pictures: pictures.length,
      pictureMegapixels: total(pictures),
      largestPictureMegapixels: Number(Math.max(0, ...pictures.map((image) => image.megapixels)).toFixed(1)),
      tiles: tiles.length,
      tileMegapixels: total(tiles),
      sharpShare: onPage ? Number((sharp / onPage).toFixed(2)) : 0,
      sharpnessAtMiddle: Number(sharpestAt(view.left + view.width / 2, view.top + view.height / 2).toFixed(2)),
    };
  });
}

/** NOTE: the same, once what the viewer holds has stopped changing for `quietMs`. */
export async function settledSharpness(page: Page, quietMs = 2500): Promise<Sharpness> {
  let last = "";
  let sameSince = Date.now();
  for (;;) {
    const now = await sharpnessOf(page);
    const text = JSON.stringify(now);
    if (text !== last) {
      last = text;
      sameSince = Date.now();
    }
    if (Date.now() - sameSince > quietMs) return now;
    await page.waitForTimeout(200);
  }
}
