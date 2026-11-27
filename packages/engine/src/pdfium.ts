import { PDFiumModule } from "@hyzyla/pdfium";
import type { OpenPdf, PagePart, PdfChar, PdfLink, PdfRaster } from "pagemark-reader";

type Raw = {
  HEAPU8: Uint8Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
  _FPDF_InitLibrary(): void;
  _FPDF_LoadMemDocument(data: number, size: number, password: number): number;
  _FPDF_LoadCustomDocument(access: number, password: number): number;
  addFunction(use: (...values: number[]) => number, signature: string): number;
  removeFunction(pointer: number): void;
  _FPDF_CloseDocument(document: number): void;
  _FPDF_GetLastError(): number;
  _FPDF_GetPageCount(document: number): number;
  _FPDF_LoadPage(document: number, index: number): number;
  _FPDF_ClosePage(page: number): void;
  _FPDF_GetPageWidthF(page: number): number;
  _FPDF_GetPageHeightF(page: number): number;
  _FPDF_PageToDevice(
    page: number,
    startX: number,
    startY: number,
    sizeX: number,
    sizeY: number,
    rotate: number,
    pageX: number,
    pageY: number,
    deviceX: number,
    deviceY: number,
  ): number;
  _FPDFText_LoadPage(page: number): number;
  _FPDFText_ClosePage(textPage: number): void;
  _FPDFText_CountChars(textPage: number): number;
  _FPDFText_GetUnicode(textPage: number, index: number): number;
  _FPDFText_GetText(textPage: number, start: number, count: number, buffer: number): number;
  _FPDFText_GetCharBox(textPage: number, index: number, left: number, right: number, bottom: number, top: number): number;
  _FPDFText_HasUnicodeMapError(textPage: number, index: number): number;
  _FPDFText_GetTextObject(textPage: number, index: number): number;
  _FPDFTextObj_GetTextRenderMode(textObject: number): number;
  _FPDFLink_Enumerate(page: number, position: number, link: number): number;
  _FPDFLink_GetAnnotRect(link: number, rect: number): number;
  _FPDFLink_GetDest(document: number, link: number): number;
  _FPDFLink_GetAction(link: number): number;
  _FPDFAction_GetType(action: number): number;
  _FPDFAction_GetDest(document: number, action: number): number;
  _FPDFAction_GetURIPath(document: number, action: number, buffer: number, size: number): number;
  _FPDFDest_GetDestPageIndex(document: number, destination: number): number;
  _FPDFBitmap_CreateEx(width: number, height: number, format: number, firstScan: number, stride: number): number;
  _FPDFBitmap_FillRect(bitmap: number, left: number, top: number, width: number, height: number, color: number): void;
  _FPDF_RenderPageBitmap(
    bitmap: number,
    page: number,
    startX: number,
    startY: number,
    sizeX: number,
    sizeY: number,
    rotate: number,
    flags: number,
  ): void;
  _FPDFBitmap_GetBuffer(bitmap: number): number;
  _FPDFBitmap_GetStride(bitmap: number): number;
  _FPDFBitmap_Destroy(bitmap: number): void;
};

const FPDFBITMAP_BGRA = 4;
const FPDF_ANNOT = 0x01;
const FPDF_REVERSE_BYTE_ORDER = 0x10;
const OPAQUE_WHITE = 0xffffffff;
/** NOTE: the two ways a PDF says "do not paint this text": neither filled nor outlined, and used only to clip. */
const TEXT_INVISIBLE = 3;
const TEXT_CLIP_ONLY = 7;
/** NOTE: PDFium reports display positions as whole device pixels, so positions are asked for on a device this many times the page's size. */
const POSITION_PRECISION = 100;
const SCRATCH_BYTES = 64;
/** NOTE: where in the scratch a link is read: how far the enumeration has come, the link it found, and that link's box. */
const LINK_POSITION = 40;
const LINK_HANDLE = 44;
const LINK_RECT = 48;
const ACTION_GOTO = 1;
const ACTION_URI = 3;

/**
 * NOTE: a file the engine reads a piece at a time, as it needs them, so the file never sits whole in the engine's
 * memory. `read` answers at once with the bytes from `offset` on; fewer than asked means the file ended.
 */
export type FilePieces = { size: number; read(offset: number, length: number): Uint8Array };

const UTF16_UNIT_BYTES = 2;
/** NOTE: how much of a text is made into a string in one go, well within what a function may be given at once. */
const UNITS_AT_ONCE = 8192;

/** NOTE: the bytes PDFium's file access takes in its memory: the file's length, the function that reads a piece, and a value handed back to it. */
const FILE_ACCESS_BYTES = 12;

/** NOTE: a PDF open in PDFium in the caller's own thread, which always lends a drawn page and reads a page's text alone. */
export type LendingPdf = OpenPdf & Required<Pick<OpenPdf, "withDrawnPage" | "readText">>;

export type OpenPdfOptions = {
  /** NOTE: the engine's WebAssembly file, for a caller that fetched it. Left out, PDFium finds it beside its own code, where a bundler copies it. */
  wasmBinary?: ArrayBuffer;
  /**
   * NOTE: the most characters read from one page. A page that holds more is read up to there and says so, where it
   * would otherwise cost its caller time and memory with every character a file chose to print. PDFium still lists
   * them all for itself; an engine's limits on time and memory are what bound that.
   */
  maxPageChars?: number;
};

let loading: Promise<Raw> | null = null;

function pdfium(options: OpenPdfOptions): Promise<Raw> {
  loading ??= (PDFiumModule(options.wasmBinary ? { wasmBinary: options.wasmBinary } : {}) as Promise<unknown>).then((module) => {
    const raw = module as Raw;
    raw._FPDF_InitLibrary();
    return raw;
  });
  return loading;
}

/**
 * NOTE: hands PDFium the file: copied whole into its memory, or read through a function of ours a piece at a time.
 * `release` frees what was made for it, once the document is closed.
 */
function loadDocument(raw: Raw, file: Uint8Array | FilePieces): { document: number; release: () => void } {
  if (file instanceof Uint8Array) {
    const source = raw._malloc(Math.max(1, file.byteLength));
    raw.HEAPU8.set(file, source);
    return { document: raw._FPDF_LoadMemDocument(source, file.byteLength, 0), release: () => raw._free(source) };
  }
  /** CONSTRAINT: PDFium's memory may grow while a piece is copied in, so its view is asked for again each time. */
  const reader = raw.addFunction((_value, offset, into, length) => {
    try {
      const piece = file.read(offset, length);
      if (piece.byteLength !== length) return 0;
      raw.HEAPU8.set(piece, into);
      return 1;
    } catch {
      return 0;
    }
  }, "iiiii");
  const access = raw._malloc(FILE_ACCESS_BYTES);
  const fields = new DataView(raw.HEAPU8.buffer, access, FILE_ACCESS_BYTES);
  fields.setUint32(0, file.size, true);
  fields.setUint32(4, reader, true);
  fields.setUint32(8, 0, true);
  return {
    document: raw._FPDF_LoadCustomDocument(access, 0),
    release: () => {
      raw._free(access);
      raw.removeFunction(reader);
    },
  };
}

export async function openPdf(data: Uint8Array | FilePieces, options: OpenPdfOptions = {}): Promise<LendingPdf> {
  const raw = await pdfium(options);
  const scratch = raw._malloc(SCRATCH_BYTES);
  const { document, release } = loadDocument(raw, data);
  if (!document) {
    const code = raw._FPDF_GetLastError();
    release();
    raw._free(scratch);
    throw new Error(code === 4 ? "This PDF needs a password." : `PDFium could not open the file (error ${code}).`);
  }

  const withPage = <T>(index: number, use: (page: number) => T): T => {
    const page = raw._FPDF_LoadPage(document, index);
    if (!page) throw new Error(`PDFium could not load page ${index + 1}.`);
    try {
      return use(page);
    } finally {
      raw._FPDF_ClosePage(page);
    }
  };

  const sizeOf = (page: number) => ({ width: raw._FPDF_GetPageWidthF(page), height: raw._FPDF_GetPageHeightF(page) });

  /** NOTE: an address as the file has it. PDFium says how long it is when asked with no room to write it. */
  const addressOf = (action: number): string | undefined => {
    const size = raw._FPDFAction_GetURIPath(document, action, 0, 0);
    if (size <= 1) return undefined;
    const buffer = raw._malloc(size);
    try {
      raw._FPDFAction_GetURIPath(document, action, buffer, size);
      return new TextDecoder().decode(raw.HEAPU8.slice(buffer, buffer + size - 1));
    } finally {
      raw._free(buffer);
    }
  };

  /** NOTE: where a link leads: a page of this file, written as a destination of its own or as an action, or an address. */
  const leadsTo = (link: number): { url?: string; page?: number } => {
    let destination = raw._FPDFLink_GetDest(document, link);
    if (!destination) {
      const action = raw._FPDFLink_GetAction(link);
      const type = action ? raw._FPDFAction_GetType(action) : 0;
      if (type === ACTION_URI) return { url: addressOf(action) };
      if (type === ACTION_GOTO) destination = raw._FPDFAction_GetDest(document, action);
    }
    const page = destination ? raw._FPDFDest_GetDestPageIndex(document, destination) : -1;
    return page >= 0 ? { page } : {};
  };

  /** NOTE: draws a page or a part of it and hands the picture to `use` where PDFium drew it, freeing it afterwards. */
  function lend<T>(index: number, scale: number, part: PagePart | undefined, use: (raster: PdfRaster) => T): T {
    return withPage(index, (page) => {
      const size = sizeOf(page);
      const pageWidth = Math.max(1, Math.ceil(size.width * scale));
      const pageHeight = Math.max(1, Math.ceil(size.height * scale));
      const left = part ? Math.round(part.x * scale) : 0;
      const top = part ? Math.round(part.y * scale) : 0;
      const width = part ? Math.max(1, Math.round(part.width * scale)) : pageWidth;
      const height = part ? Math.max(1, Math.round(part.height * scale)) : pageHeight;
      const bitmap = raw._FPDFBitmap_CreateEx(width, height, FPDFBITMAP_BGRA, 0, 0);
      if (!bitmap) throw new Error(`PDFium could not allocate a ${width}x${height} page image.`);
      try {
        raw._FPDFBitmap_FillRect(bitmap, 0, 0, width, height, OPAQUE_WHITE);
        raw._FPDF_RenderPageBitmap(bitmap, page, -left, -top, pageWidth, pageHeight, 0, FPDF_ANNOT | FPDF_REVERSE_BYTE_ORDER);
        const buffer = raw._FPDFBitmap_GetBuffer(bitmap);
        const stride = raw._FPDFBitmap_GetStride(bitmap);
        return use({ rgba: rowsOf(buffer, stride, width, height), width, height });
      } finally {
        raw._FPDFBitmap_Destroy(bitmap);
      }
    });
  }

  /** NOTE: the picture's rows end to end: where PDFium drew them, when nothing lies between, and gathered otherwise. */
  function rowsOf(buffer: number, stride: number, width: number, height: number): Uint8Array {
    if (stride === width * 4) return raw.HEAPU8.subarray(buffer, buffer + stride * height);
    const rgba = new Uint8Array(width * height * 4);
    for (let row = 0; row < height; row += 1) {
      const from = buffer + row * stride;
      rgba.set(raw.HEAPU8.subarray(from, from + width * 4), row * width * 4);
    }
    return rgba;
  }

  return {
    pageCount: raw._FPDF_GetPageCount(document),

    pageSize: (index) => withPage(index, sizeOf),

    readPage: (index) =>
      withPage(index, (page) => {
        const { width, height } = sizeOf(page);
        const deviceWidth = Math.round(width * POSITION_PRECISION);
        const deviceHeight = Math.round(height * POSITION_PRECISION);
        const toDisplay = (x: number, y: number): [number, number] => {
          raw._FPDF_PageToDevice(page, 0, 0, deviceWidth, deviceHeight, 0, x, y, scratch + 32, scratch + 36);
          const view = new DataView(raw.HEAPU8.buffer);
          return [view.getInt32(scratch + 32, true) / POSITION_PRECISION, view.getInt32(scratch + 36, true) / POSITION_PRECISION];
        };
        const links: PdfLink[] = [];
        new DataView(raw.HEAPU8.buffer).setInt32(scratch + LINK_POSITION, 0, true);
        while (raw._FPDFLink_Enumerate(page, scratch + LINK_POSITION, scratch + LINK_HANDLE)) {
          const link = new DataView(raw.HEAPU8.buffer).getUint32(scratch + LINK_HANDLE, true);
          if (!raw._FPDFLink_GetAnnotRect(link, scratch + LINK_RECT)) continue;
          const rect = new DataView(raw.HEAPU8.buffer);
          const [x0, y0] = toDisplay(rect.getFloat32(scratch + LINK_RECT, true), rect.getFloat32(scratch + LINK_RECT + 4, true));
          const [x1, y1] = toDisplay(rect.getFloat32(scratch + LINK_RECT + 8, true), rect.getFloat32(scratch + LINK_RECT + 12, true));
          links.push({ left: Math.min(x0, x1), top: Math.min(y0, y1), right: Math.max(x0, x1), bottom: Math.max(y0, y1), ...leadsTo(link) });
        }
        const chars: PdfChar[] = [];
        let isCut = false;
        const textPage = raw._FPDFText_LoadPage(page);
        if (!textPage) return { width, height, chars, links };
        try {
          const held = raw._FPDFText_CountChars(textPage);
          const count = Math.min(held, options.maxPageChars ?? held);
          isCut = count < held;
          let lastObject = 0;
          let isUnpainted = false;
          for (let index = 0; index < count; index += 1) {
            const code = raw._FPDFText_GetUnicode(textPage, index) >>> 0;
            const object = raw._FPDFText_GetTextObject(textPage, index);
            if (object !== lastObject) {
              const mode = object ? raw._FPDFTextObj_GetTextRenderMode(object) : 0;
              isUnpainted = mode === TEXT_INVISIBLE || mode === TEXT_CLIP_ONLY;
              lastObject = object;
            }
            const hasBox = raw._FPDFText_GetCharBox(textPage, index, scratch, scratch + 8, scratch + 16, scratch + 24);
            const view = new DataView(raw.HEAPU8.buffer);
            const left = hasBox ? view.getFloat64(scratch, true) : 0;
            const right = hasBox ? view.getFloat64(scratch + 8, true) : 0;
            const bottom = hasBox ? view.getFloat64(scratch + 16, true) : 0;
            const top = hasBox ? view.getFloat64(scratch + 24, true) : 0;
            const [x0, y0] = toDisplay(left, top);
            const [x1, y1] = toDisplay(right, bottom);
            chars.push({
              code,
              left: Math.min(x0, x1),
              top: Math.min(y0, y1),
              right: Math.max(x0, x1),
              bottom: Math.max(y0, y1),
              hasMapError: raw._FPDFText_HasUnicodeMapError(textPage, index) === 1,
              isUnpainted,
            });
          }
        } finally {
          raw._FPDFText_ClosePage(textPage);
        }
        return { width, height, chars, links, ...(isCut ? { isCut } : {}) };
      }),

    readText: (index) =>
      withPage(index, (page) => {
        const textPage = raw._FPDFText_LoadPage(page);
        if (!textPage) return { text: "" };
        try {
          const held = raw._FPDFText_CountChars(textPage);
          const count = Math.min(held, options.maxPageChars ?? held);
          if (count < 1) return { text: "" };
          const buffer = raw._malloc((count + 1) * UTF16_UNIT_BYTES);
          if (!buffer) throw new Error(`Page ${index + 1} has no room for its text.`);
          try {
            /** NOTE: PDFium writes the text in UTF-16, and counts the zero that ends it in what it says it wrote. */
            const written = Math.min(raw._FPDFText_GetText(textPage, 0, count, buffer) - 1, count);
            const units = new Uint16Array(raw.HEAPU8.buffer, buffer, Math.max(0, written));
            let text = "";
            for (let at = 0; at < units.length; at += UNITS_AT_ONCE) text += String.fromCharCode(...units.subarray(at, at + UNITS_AT_ONCE));
            return { text, ...(count < held ? { isCut: true } : {}) };
          } finally {
            raw._free(buffer);
          }
        } finally {
          raw._FPDFText_ClosePage(textPage);
        }
      }),

    drawPage: (index, scale, part) => lend(index, scale, part, (raster) => ({ ...raster, rgba: raster.rgba.slice() })),

    withDrawnPage: lend,

    close: () => {
      raw._FPDF_CloseDocument(document);
      release();
      raw._free(scratch);
    },
  };

}
