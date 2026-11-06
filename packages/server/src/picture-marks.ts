import type { Box } from "pagemark-core";
import sharp from "sharp";

import { BadRequest } from "./documents.ts";

/** NOTE: a mark to draw into a page image: its boxes in page units, how it looks, and a number to show beside it. */
export type PictureMark = { rects: Box[]; tone?: string; color?: string; label?: number };

type Look = { fill: string; opacity: number; edge: string };

const DEFAULT_LOOK: Look = { fill: "#ffd60a", opacity: 0.45, edge: "#a87c00" };
const OWN_COLOUR_OPACITY = 0.4;

/** NOTE: the looks the viewer gives each tone by default, so a picture and a screen agree. */
const TONES: Record<string, Look> = {
  focused: { fill: "#ff8a00", opacity: 0.6, edge: "#d66200" },
  quote: { fill: "#78dc96", opacity: 0.45, edge: "#2f9a55" },
  added: { fill: "#64d287", opacity: 0.5, edge: "#2c8f4e" },
  removed: { fill: "#ff7d7d", opacity: 0.45, edge: "#c63d3d" },
  moved: { fill: "#8c7bff", opacity: 0.4, edge: "#5a48d6" },
  selection: { fill: "#4084ff", opacity: 0.32, edge: "#2f5fd0" },
  region: { fill: "#14966e", opacity: 0.08, edge: "#14966e" },
  hover: { fill: "#2f5fd0", opacity: 0.1, edge: "#2f5fd0" },
  hidden: { fill: "#d63c3c", opacity: 0.12, edge: "#d63c3c" },
};

const MAX_MARKS = 500;
const MAX_RECTS = 5000;
const MAX_LABEL = 999;
const COLOUR = /^#[0-9a-f]{6}$/i;

/**
 * NOTE: the ten digits on a grid five cells wide and seven tall, row by row. Numbers are drawn as squares instead of
 * text so a picture looks the same on a machine with no fonts installed.
 */
const DIGITS = [
  "01110 10001 10011 10101 11001 10001 01110",
  "00100 01100 00100 00100 00100 00100 01110",
  "01110 10001 00001 00010 00100 01000 11111",
  "11111 00010 00100 00010 00001 10001 01110",
  "00010 00110 01010 10010 11111 00010 00010",
  "11111 10000 11110 00001 00001 10001 01110",
  "00110 01000 10000 11110 10001 10001 01110",
  "11111 00001 00010 00100 01000 01000 01000",
  "01110 10001 10001 01110 10001 10001 01110",
  "01110 10001 10001 01111 00001 00010 01100",
].map((rows) => rows.split(" "));
const DIGIT_COLUMNS = 5;
const DIGIT_ROWS = 7;
/**
 * NOTE: sizes below are for a page whose shorter side is this many units, a Letter page in points, and grow or shrink
 * with the page. A photograph's units are its own pixels, so without this a number on one would be a speck.
 */
const REFERENCE_SIDE = 612;
/** NOTE: the side of one square of a digit, the space around a number, and the width of a mark's edge. */
const CELL = 1;
const PADDING = 1.4;
const EDGE = 0.6;
/** NOTE: how much of a mark's edge colour is kept behind its number, the rest being black, so white digits stand out on any tone. */
const NUMBER_SHADE = 0.55;

function isBox(value: unknown): value is Box {
  if (typeof value !== "object" || value === null) return false;
  const { x, y, width, height } = value as Record<string, unknown>;
  const isNumber = (side: unknown): side is number => typeof side === "number" && Number.isFinite(side);
  return isNumber(x) && isNumber(y) && isNumber(width) && isNumber(height) && width > 0 && height > 0;
}

/** NOTE: marks as a caller sent them, checked before any of it reaches the picture. */
export function parsePictureMarks(value: unknown): PictureMark[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new BadRequest("`marks` must be a list.");
  if (value.length > MAX_MARKS) throw new BadRequest(`A page image takes at most ${MAX_MARKS} marks.`);
  let rectCount = 0;
  return value.map((entry: unknown, index) => {
    const where = `Mark ${index + 1}`;
    if (typeof entry !== "object" || entry === null) throw new BadRequest(`${where} must be an object.`);
    const { rects, tone, color, label } = entry as Record<string, unknown>;
    if (!Array.isArray(rects) || rects.length === 0 || !rects.every(isBox)) {
      throw new BadRequest(`${where} needs \`rects\`: one or more boxes with numbers for x, y, width and height, in page units.`);
    }
    rectCount += rects.length;
    if (rectCount > MAX_RECTS) throw new BadRequest(`A page image takes at most ${MAX_RECTS} boxes.`);
    if (tone !== undefined && (typeof tone !== "string" || !Object.hasOwn(TONES, tone))) {
      throw new BadRequest(`${where} has a tone that is not one of: ${Object.keys(TONES).join(", ")}.`);
    }
    if (color !== undefined && (typeof color !== "string" || !COLOUR.test(color))) {
      throw new BadRequest(`${where} has a colour that is not written as #rrggbb.`);
    }
    if (label !== undefined && (typeof label !== "number" || !Number.isInteger(label) || label < 0 || label > MAX_LABEL)) {
      throw new BadRequest(`${where} has a label that is not a whole number from 0 to ${MAX_LABEL}.`);
    }
    return { rects, tone, color, label };
  });
}

function lookOf(mark: PictureMark): Look {
  if (mark.color) return { fill: mark.color, opacity: OWN_COLOUR_OPACITY, edge: mark.color };
  return (mark.tone ? TONES[mark.tone] : undefined) ?? DEFAULT_LOOK;
}

function unitOf(page: { width: number; height: number }): number {
  return Math.min(page.width, page.height) / REFERENCE_SIDE;
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * NOTE: where a mark's number goes: against the mark's first box, at the first of four spots (above its left end, to
 * its left, below its left end, to its right) that stays on the page and covers nothing in `taken`. When every spot
 * covers something, the first one on the page is used, since a number that hides a word beats a mark with no number.
 */
export function numberPlace(label: number, box: Box, page: { width: number; height: number }, taken: ReadonlyArray<Box>): Box {
  const unit = unitOf(page);
  const digits = String(label).length;
  const width = (digits * DIGIT_COLUMNS * CELL + (digits - 1) * CELL + 2 * PADDING) * unit;
  const height = (DIGIT_ROWS * CELL + 2 * PADDING) * unit;
  const middle = box.y + (box.height - height) / 2;
  const spots = [
    { x: box.x, y: box.y - height },
    { x: box.x - width, y: middle },
    { x: box.x, y: box.y + box.height },
    { x: box.x + box.width, y: middle },
  ].map((spot) => ({ ...spot, width, height }));
  const onPage = spots.filter((spot) => spot.x >= 0 && spot.y >= 0 && spot.x + width <= page.width && spot.y + height <= page.height);
  const free = onPage.find((spot) => !taken.some((other) => overlaps(spot, other)));
  return free ?? onPage[0] ?? { x: Math.max(0, Math.min(box.x, page.width - width)), y: Math.max(0, Math.min(box.y, page.height - height)), width, height };
}

function shaded(colour: string): string {
  const channel = (at: number) => Math.round(Number.parseInt(colour.slice(at, at + 2), 16) * NUMBER_SHADE).toString(16).padStart(2, "0");
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

function numberSvg(label: number, place: Box, colour: string, unit: number): string {
  const cell = CELL * unit;
  const squares = [...String(label)].map(Number).flatMap((digit, order) =>
    (DIGITS[digit] ?? []).flatMap((row, down) =>
      [...row].flatMap((filled, across) =>
        filled === "1"
          ? [`<rect x="${place.x + PADDING * unit + (order * (DIGIT_COLUMNS + 1) + across) * cell}" y="${place.y + PADDING * unit + down * cell}" width="${cell}" height="${cell}"/>`]
          : [],
      ),
    ),
  );
  return `<rect x="${place.x}" y="${place.y}" width="${place.width}" height="${place.height}" rx="${1.2 * unit}" fill="${shaded(colour)}"/><g fill="#ffffff" shape-rendering="crispEdges">${squares.join("")}</g>`;
}

/**
 * NOTE: drawn in page units and stretched to the picture's pixels, so a mark sits on its words at any sharpness.
 * `words` are the boxes a number should keep off: the page's words.
 */
export function marksSvg(
  page: { width: number; height: number },
  pixels: { width: number; height: number },
  marks: ReadonlyArray<PictureMark>,
  words: ReadonlyArray<Box> = [],
): string {
  const unit = unitOf(page);
  const taken = [...words, ...marks.flatMap((mark) => mark.rects)];
  const boxes: string[] = [];
  const numbers: string[] = [];
  for (const mark of marks) {
    const look = lookOf(mark);
    for (const box of mark.rects) {
      boxes.push(
        `<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="${unit}" fill="${look.fill}" fill-opacity="${look.opacity}" stroke="${look.edge}" stroke-width="${EDGE * unit}" stroke-opacity="0.9"/>`,
      );
    }
    const first = mark.rects[0];
    if (mark.label === undefined || !first) continue;
    const place = numberPlace(mark.label, first, page, taken);
    taken.push(place);
    numbers.push(numberSvg(mark.label, place, look.edge, unit));
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${pixels.width}" height="${pixels.height}" viewBox="0 0 ${page.width} ${page.height}">${boxes.join("")}${numbers.join("")}</svg>`;
}

/**
 * NOTE: a page image with marks drawn into it, for a caller that looks at pictures instead of running a viewer.
 * `scale` is how many pixels of the picture one page unit takes, so a point in the picture can be turned back into a
 * place on the page.
 */
export async function drawMarks(
  image: Uint8Array,
  page: { width: number; height: number },
  marks: ReadonlyArray<PictureMark>,
  words: ReadonlyArray<Box> = [],
): Promise<{ image: Uint8Array; scale: number }> {
  const { width, height } = await sharp(image).metadata();
  const scale = Number((width / page.width).toFixed(4));
  if (marks.length === 0) return { image, scale };
  const drawn = await sharp(image)
    .composite([{ input: Buffer.from(marksSvg(page, { width, height }, marks, words)) }])
    .webp({ quality: 90, effort: 2 })
    .toBuffer();
  return { image: drawn, scale };
}
