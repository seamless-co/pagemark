/** NOTE: how close a page's picture keeps to its pixels, in either format. */
const QUALITY = 0.9;

/** NOTE: the one thing asked of a canvas here, so a test can stand in for a browser's own. */
export type WritableCanvas = { convertToBlob(options: { type: string; quality: number }): Promise<Blob> };

/**
 * NOTE: writes a drawn page as a picture to show: WebP where the browser can write it, and JPEG where it cannot, as
 * in Safari, which would otherwise write PNG at about three times the bytes. A page is drawn over white, so JPEG,
 * which has no transparency, loses nothing a page has.
 * NOTE: the first picture tells which the browser writes, and every later one is asked for in that format at once.
 */
export function pictureWriter(): (canvas: WritableCanvas) => Promise<Blob> {
  let format = "image/webp";
  return async (canvas) => {
    const written = await canvas.convertToBlob({ type: format, quality: QUALITY });
    if (written.type === format) return written;
    format = "image/jpeg";
    return canvas.convertToBlob({ type: format, quality: QUALITY });
  };
}
