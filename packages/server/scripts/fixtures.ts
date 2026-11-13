import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  degrees,
  PDFDict,
  PDFDocument,
  type PDFFont,
  PDFName,
  type PDFPage,
  PDFString,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setCharacterSqueeze,
  setTextRenderingMode,
  StandardFonts,
  TextRenderingMode,
} from "pdf-lib";
import sharp, { type Sharp } from "sharp";

import { openPdf } from "pagemark-engine";
import { layerWords } from "pagemark-reader";

const OUT = path.resolve(import.meta.dirname, "../../../fixtures/out");
const LETTER: [number, number] = [612, 792];
/** CONSTRAINT: a file's id is the hash of its bytes, so a made-up file must come out the same on every run; the date pdf-lib would stamp into it is left out. */
const SAME_EVERY_TIME = { updateMetadata: false };
const INK = rgb(0.1, 0.1, 0.12);

function wrap(font: PDFFont, text: string, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && font.widthOfTextAtSize(next, size) > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function paragraph(page: PDFPage, font: PDFFont, text: string, at: { x: number; y: number; width: number; size: number }): number {
  let y = at.y;
  for (const line of wrap(font, text, at.size, at.width)) {
    page.drawText(line, { x: at.x, y, size: at.size, font, color: INK });
    y -= at.size * 1.45;
  }
  return y;
}

/**
 * NOTE: text for a page stored turned a quarter turn clockwise, placed by where a reader sees it: `left` and `top` are
 * measured from the top-left corner of the page as displayed.
 */
function landscapeText(page: PDFPage, font: PDFFont, text: string, at: { left: number; top: number; size: number }): void {
  page.drawText(text, { x: at.top, y: at.left, size: at.size, font, color: INK, rotate: degrees(90) });
}

async function invoice(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create(SAME_EVERY_TIME);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage(LETTER);
  page.drawText("Juniper Ledger LLC", { x: 56, y: 730, size: 22, font: bold, color: INK });
  page.drawText("48 Tidewater Row, Suite 3 · Port Example, OR 97000", { x: 56, y: 710, size: 10, font: regular, color: INK });
  page.drawText("INVOICE", { x: 450, y: 730, size: 18, font: bold, color: rgb(0.2, 0.35, 0.6) });
  page.drawText("Invoice number: INV-2041", { x: 400, y: 706, size: 10, font: regular, color: INK });
  page.drawText("Issued: 3 March 2031", { x: 400, y: 692, size: 10, font: regular, color: INK });
  page.drawText("Due: 2 April 2031", { x: 400, y: 678, size: 10, font: regular, color: INK });
  page.drawText("Bill to", { x: 56, y: 660, size: 10, font: bold, color: INK });
  page.drawText("Riley Sample", { x: 56, y: 645, size: 11, font: regular, color: INK });
  page.drawText("Harbor & Pine Supply Co.", { x: 56, y: 631, size: 11, font: regular, color: INK });
  page.drawText("riley.sample@example.com", { x: 56, y: 617, size: 11, font: regular, color: INK });

  const rows: Array<[string, string, string, string]> = [
    ["Description", "Qty", "Unit price", "Amount"],
    ["Quarterly bookkeeping review", "1", "$1,200.00", "$1,200.00"],
    ["Payroll reconciliation, January to March", "3", "$310.00", "$930.00"],
    ["Sales tax filing (state and county)", "2", "$145.50", "$291.00"],
    ["Onboarding of new chart of accounts", "1", "$480.00", "$480.00"],
  ];
  let y = 570;
  rows.forEach((row, index) => {
    const font = index === 0 ? bold : regular;
    page.drawText(row[0], { x: 56, y, size: 10.5, font, color: INK });
    page.drawText(row[1], { x: 350, y, size: 10.5, font, color: INK });
    page.drawText(row[2], { x: 410, y, size: 10.5, font, color: INK });
    page.drawText(row[3], { x: 500, y, size: 10.5, font, color: INK });
    page.drawLine({ start: { x: 56, y: y - 7 }, end: { x: 556, y: y - 7 }, thickness: 0.5, color: rgb(0.8, 0.8, 0.8) });
    y -= 26;
  });
  page.drawText("Subtotal", { x: 410, y: y - 6, size: 10.5, font: regular, color: INK });
  page.drawText("$2,901.00", { x: 500, y: y - 6, size: 10.5, font: regular, color: INK });
  page.drawText("Tax (0%)", { x: 410, y: y - 26, size: 10.5, font: regular, color: INK });
  page.drawText("$0.00", { x: 500, y: y - 26, size: 10.5, font: regular, color: INK });
  page.drawText("Total due", { x: 410, y: y - 50, size: 12, font: bold, color: INK });
  page.drawText("$2,901.00", { x: 500, y: y - 50, size: 12, font: bold, color: INK });
  paragraph(
    page,
    regular,
    "Payment terms: net 30 days. Please reference the invoice number INV-2041 with your transfer. Late balances accrue interest at 1.5% per month. Questions about this invoice can be sent to billing@example.com.",
    { x: 56, y: 300, width: 500, size: 10 },
  );
  page.drawText("PAID IN PART", { x: 380, y: 250, size: 26, font: bold, color: rgb(0.75, 0.2, 0.2), rotate: degrees(18), opacity: 0.5 });
  return pdf.save();
}

type LinkTarget = { url: string } | { page: PDFPage; isBareDestination?: boolean };

/** NOTE: one line of text with a link laid over it; a link to a page is written as an action or, bare, as a destination, since files do both. */
function linkedLine(pdf: PDFDocument, page: PDFPage, font: PDFFont, text: string, y: number, target: LinkTarget): void {
  const size = 12;
  page.drawText(text, { x: 72, y, size, font, color: rgb(0.1, 0.25, 0.6) });
  const rect = [72, y - 3, 72 + font.widthOfTextAtSize(text, size), y + 11];
  const fit = (to: PDFPage) => [to.ref, PDFName.of("Fit")];
  const leads =
    "url" in target
      ? { A: { Type: "Action", S: "URI", URI: PDFString.of(target.url) } }
      : target.isBareDestination
        ? { Dest: fit(target.page) }
        : { A: { Type: "Action", S: "GoTo", D: fit(target.page) } };
  page.node.addAnnot(pdf.context.register(pdf.context.obj({ Type: "Annot", Subtype: "Link", Rect: rect, Border: [0, 0, 0], ...leads })));
}

/** NOTE: every kind of link a reader meets: a web address, a mail address, another page two ways, and one no viewer should follow. */
async function handbookWithLinks(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create(SAME_EVERY_TIME);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const first = pdf.addPage(LETTER);
  const second = pdf.addPage(LETTER);
  first.drawText("Team Handbook", { x: 72, y: 720, size: 22, font: bold, color: INK });
  first.drawText("Where to find what the handbook refers to.", { x: 72, y: 696, size: 11, font: regular, color: INK });
  linkedLine(pdf, first, regular, "Read the terms of service", 660, { url: "https://example.com/terms" });
  linkedLine(pdf, first, regular, "Write to the handbook team", 636, { url: "mailto:handbook@example.com" });
  linkedLine(pdf, first, regular, "See the holiday schedule on page 2", 612, { page: second });
  linkedLine(pdf, first, regular, "Open the staff directory", 588, { url: "javascript:alert(document.domain)" });
  second.drawText("Holiday schedule", { x: 72, y: 720, size: 22, font: bold, color: INK });
  second.drawText("The office closes on the first Monday of each quarter.", { x: 72, y: 696, size: 11, font: regular, color: INK });
  linkedLine(pdf, second, regular, "Back to the first page", 660, { page: first, isBareDestination: true });
  return pdf.save();
}

const CLAUSES = [
  ["1. Services", "The Provider will deliver the bookkeeping, payroll reconciliation and reporting services described in Schedule A. The Client will supply bank statements and ledgers by the fifth business day of each month so the Provider can complete the monthly close."],
  ["2. Term", "This Agreement begins on the Effective Date and continues for twelve months. It renews for successive twelve-month terms unless either party gives sixty days written notice before the end of the current term."],
  ["3. Fees", "The Client will pay the monthly retainer set out in Schedule B. Work outside the agreed scope is billed at the hourly rate in Schedule B and requires written approval before it starts."],
  ["4. Confidentiality", "Each party will keep the other party's confidential information secret and use it only to perform this Agreement. This duty survives termination for five years, and indefinitely for trade secrets."],
  ["5. Data protection", "The Provider will store Client records in encrypted form, restrict access to staff who need it, and notify the Client within seventy-two hours of discovering any unauthorised access to those records."],
  ["6. Liability", "Neither party is liable for indirect or consequential loss. The Provider's total liability under this Agreement is limited to the fees paid by the Client in the twelve months before the claim arose."],
  ["7. Termination", "Either party may terminate this Agreement at once if the other commits a material breach and fails to remedy it within thirty days of written notice. Fees for work performed before termination remain payable."],
  ["8. Governing law", "This Agreement is governed by the laws of the State of Oregon. The parties submit to the exclusive jurisdiction of the courts located in Multnomah County."],
  ["9. Notices", "Notices must be in writing and sent to the addresses on the signature page, or by email to legal@example.com for the Provider and to the Client's nominated contact."],
  ["10. Entire agreement", "This Agreement and its Schedules are the whole agreement between the parties and replace every earlier discussion, proposal and understanding about its subject matter."],
] as const;

async function agreement(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create(SAME_EVERY_TIME);
  const serif = await pdf.embedFont(StandardFonts.TimesRoman);
  const serifBold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  let page = pdf.addPage(LETTER);
  page.drawText("Services Agreement", { x: 72, y: 700, size: 24, font: serifBold, color: INK });
  let y = paragraph(
    page,
    serif,
    "This Services Agreement is made between Juniper Ledger LLC (the Provider) and Harbor & Pine Supply Co. (the Client) and takes effect on 3 March 2031 (the Effective Date).",
    { x: 72, y: 664, width: 468, size: 12 },
  );
  y -= 14;
  for (const [title, body] of [...CLAUSES, ...CLAUSES.map(([title, body]) => [`Schedule note — ${title}`, body] as const)]) {
    if (y < 150) {
      page = pdf.addPage(LETTER);
      y = 720;
    }
    page.drawText(title, { x: 72, y, size: 13, font: serifBold, color: INK });
    y = paragraph(page, serif, body, { x: 72, y: y - 20, width: 468, size: 12 }) - 14;
  }
  const landscape = pdf.addPage(LETTER);
  landscape.setRotation(degrees(90));
  landscapeText(landscape, serifBold, "Schedule B — Fees (landscape page)", { left: 72, top: 90, size: 18 });
  const note =
    "Monthly retainer: $1,850.00. Hourly rate for out-of-scope work: $140.00. Travel is billed at cost with receipts. This page is stored turned a quarter turn, so its boxes only land on the words when the reader's rotation is honoured.";
  wrap(serif, note, 12, 640).forEach((line, index) => {
    landscapeText(landscape, serif, line, { left: 72, top: 130 + index * 18, size: 12 });
  });
  return pdf.save();
}

async function longAgreement(pageCount: number): Promise<Uint8Array> {
  const pdf = await PDFDocument.create(SAME_EVERY_TIME);
  const serif = await pdf.embedFont(StandardFonts.TimesRoman);
  const serifBold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  for (let number = 1; number <= pageCount; number += 1) {
    const page = pdf.addPage(LETTER);
    page.drawText(`Annex ${number}`, { x: 72, y: 720, size: 16, font: serifBold, color: INK });
    let y = 688;
    for (const [title, body] of CLAUSES) {
      if (y < 130) break;
      page.drawText(title, { x: 72, y, size: 13, font: serifBold, color: INK });
      y = paragraph(page, serif, body, { x: 72, y: y - 20, width: 468, size: 12 }) - 14;
    }
  }
  return pdf.save();
}

type ResumeVersion = {
  summary: string;
  bullets: string[];
  skills: string;
};

const RESUME_BEFORE: ResumeVersion = {
  summary: "Backend engineer with 8 years building payment systems for small and mid-sized merchants.",
  bullets: [
    "Led a team of 5 engineers to rebuild the billing service.",
    "Cut settlement time from two days to four hours by batching ledger writes.",
    "Maintained legacy cron jobs.",
    "Mentored four engineers through promotion to senior.",
  ],
  skills: "Go, PostgreSQL, Kafka, Terraform",
};

const RESUME_AFTER: ResumeVersion = {
  summary: "Backend engineer with 8 years building payment and ledger systems for small and mid-sized merchants.",
  bullets: [
    "Led a team of 8 engineers to rebuild the billing service, cutting invoice errors by 40%.",
    "Cut settlement time from two days to four hours by batching ledger writes.",
    "Mentored four engineers through promotion to senior.",
    "Introduced contract tests across 12 services.",
  ],
  skills: "Go, TypeScript, PostgreSQL, Kafka, Terraform",
};

/** NOTE: the ways a file can carry words a reader never sees, each with words of its own so a test can tell them apart. */
function hideWords(page: PDFPage, font: PDFFont): void {
  page.drawText("kubernetes rust golang leadership", { x: 56, y: 150, size: 9, font, color: rgb(1, 1, 1) });
  page.drawText("almost white words", { x: 56, y: 135, size: 9, font, color: rgb(0.98, 0.98, 0.98) });
  page.drawText("synergy blockchain quantum", { x: 56, y: 120, size: 1, font, color: INK });
  page.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.Invisible));
  page.drawText("expert ninja rockstar", { x: 56, y: 105, size: 9, font, color: INK });
  page.pushOperators(popGraphicsState());
  page.drawText("certified scrum oracle", { x: 56, y: 90, size: 9, font, color: INK });
  page.drawRectangle({ x: 50, y: 86, width: 200, height: 14, color: rgb(1, 1, 1) });
  page.drawText("offpage keywords here", { x: -400, y: 75, size: 9, font, color: INK });
  page.drawText("References available on request.", { x: 56, y: 60, size: 9, font, color: rgb(0.45, 0.45, 0.48) });
}

async function resume(version: ResumeVersion, options: { hasHiddenWords?: boolean } = {}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create(SAME_EVERY_TIME);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage(LETTER);
  const heading = (text: string, y: number) => {
    page.drawText(text, { x: 56, y, size: 11, font: bold, color: rgb(0.2, 0.35, 0.6) });
    page.drawLine({ start: { x: 56, y: y - 5 }, end: { x: 556, y: y - 5 }, thickness: 0.5, color: rgb(0.75, 0.75, 0.78) });
    return y - 24;
  };
  page.drawText("Riley Sample", { x: 56, y: 724, size: 24, font: bold, color: INK });
  page.drawText("Senior Software Engineer · riley.sample@example.com · Port Example, OR", { x: 56, y: 704, size: 10, font: regular, color: INK });
  let y = heading("SUMMARY", 668);
  y = paragraph(page, regular, version.summary, { x: 56, y, width: 500, size: 10.5 }) - 12;
  y = heading("EXPERIENCE", y);
  page.drawText("Juniper Ledger LLC, Staff Engineer", { x: 56, y, size: 10.5, font: bold, color: INK });
  page.drawText("2027 to 2031", { x: 490, y, size: 10.5, font: regular, color: INK });
  y -= 18;
  for (const bullet of version.bullets) {
    page.drawText("\u2022", { x: 62, y, size: 10.5, font: regular, color: INK });
    y = paragraph(page, regular, bullet, { x: 74, y, width: 470, size: 10.5 }) - 3;
  }
  y = heading("SKILLS", y - 10);
  y = paragraph(page, regular, version.skills, { x: 56, y, width: 500, size: 10.5 }) - 12;
  y = heading("EDUCATION", y);
  page.drawText("B.S. Computer Science, Example State University, 2023", { x: 56, y, size: 10.5, font: regular, color: INK });
  if (options.hasHiddenWords) hideWords(page, regular);
  return pdf.save();
}

type ProfileRole = { title: string; dates: string; bullets: string[] };
type ProfileVersion = { summary: string[]; roles: ProfileRole[]; skills: Array<[label: string, items: string]>; education: string };

/**
 * NOTE: a second made-up resume, laid out the ways that make paragraphs hard to tell apart: bullets whose second line
 * hangs under the first, a block of lines that share a left edge and each begin with a bold label, a heading with
 * its dates at the far edge of the same line, and a new role that follows a bullet with no more room than a bullet gets.
 */
const PROFILE_BEFORE: ProfileVersion = {
  summary: [
    "Platform engineer with nine years building invoicing and reconciliation systems for regional wholesalers, from the first schema to the on-call rota.",
    "Works best close to the people who use the software: the finance clerks, the warehouse leads and the auditors who read every line.",
  ],
  roles: [
    {
      title: "Harbor & Pine Supply Co., Principal Engineer",
      dates: "2028 to 2031",
      bullets: [
        "Raised invoice match accuracy to 97% by checking every rule change against a sample set",
        "Replaced the nightly reconciliation batch with a stream that settles each delivery note within a minute of arrival at the dock",
        "Wrote the runbook for month-end close",
        "Trained six clerks to read the exception queue without an engineer beside them",
      ],
    },
    {
      title: "Quill Freight Cooperative, Senior Engineer",
      dates: "2024 to 2028",
      bullets: [
        "Moved the rating engine from spreadsheets to a tested service used by forty depots",
        "Kept the legacy tariff importer alive through two carrier mergers",
      ],
    },
  ],
  skills: [
    ["Backend:", "TypeScript, Node.js, PostgreSQL"],
    ["Messaging:", "Kafka, outbox tables, idempotent consumers"],
    ["Data Platforms & Sources:", "warehouse scanners, carrier feeds, bank statement files in three national formats, supplier portals and the ledger's own change stream"],
    ["Testing:", "contract tests, sample sets, replayed production traffic"],
    ["Practices:", "runbooks, blameless reviews, pairing"],
  ],
  education: "B.Sc. Applied Mathematics, Example Polytechnic, 2022",
};

const PROFILE_AFTER: ProfileVersion = {
  summary: [
    "Platform engineer with nine years building invoicing, payments and reconciliation systems for regional wholesalers, from the first schema to the on-call rota.",
    "Works best close to the people who use the software: the finance clerks, the warehouse leads and the auditors who read every line.",
  ],
  roles: [
    {
      title: "Harbor & Pine Supply Co., Principal Engineer",
      dates: "2028 to 2032",
      bullets: [
        "Reached 97% match accuracy on supplier invoices with typed rules and a sample set checking every rule change",
        "Replaced the nightly reconciliation batch with a stream that settles each delivery note within a minute of arrival at the dock",
        "Trained six clerks to read the exception queue without an engineer beside them",
        "Cut the month-end close from five days to two",
      ],
    },
    {
      title: "Quill Freight Cooperative, Senior Engineer",
      dates: "2024 to 2028",
      bullets: [
        "Kept the legacy tariff importer alive through three carrier mergers",
        "Moved the rating engine from spreadsheets to a tested service used by forty depots",
      ],
    },
  ],
  skills: [
    ["Backend:", "TypeScript, Node.js, PostgreSQL"],
    ["Data Platforms & Sources:", "warehouse scanners, carrier feeds, bank statement files in three national formats, supplier portals and the ledger's own change stream"],
    ["Testing:", "contract tests, sample sets, replayed production traffic"],
    ["Messaging:", "Kafka, outbox tables, idempotent consumers"],
    ["Practices:", "runbooks, blameless reviews, pairing, written decisions"],
  ],
  education: "B.Sc. Applied Mathematics, Example Polytechnic, 2022",
};

async function profile(version: ProfileVersion): Promise<Uint8Array> {
  const pdf = await PDFDocument.create(SAME_EVERY_TIME);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage(LETTER);
  const size = 10;
  const leading = size * 1.4;
  const left = 56;
  const right = 556;
  const heading = (text: string, y: number) => {
    page.drawText(text, { x: left, y, size: 11, font: bold, color: rgb(0.2, 0.35, 0.6) });
    return y - 20;
  };
  const lines = (font: PDFFont, text: string, x: number, y: number, width: number) => {
    let at = y;
    for (const line of wrap(font, text, size, width)) {
      page.drawText(line, { x, y: at, size, font, color: INK });
      at -= leading;
    }
    return at;
  };
  page.drawText("Morgan Example", { x: left, y: 730, size: 22, font: bold, color: INK });
  page.drawText("Platform Engineer · morgan.example@example.com · Fort Sample, WA", { x: left, y: 712, size: size, font: regular, color: INK });
  let y = heading("SUMMARY", 684);
  for (const text of version.summary) y = lines(regular, text, left, y, right - left) - 6;
  y = heading("EXPERIENCE", y - 6);
  for (const role of version.roles) {
    page.drawText(role.title, { x: left, y, size, font: bold, color: INK });
    page.drawText(role.dates, { x: right - regular.widthOfTextAtSize(role.dates, size), y, size, font: regular, color: INK });
    y -= leading;
    for (const bullet of role.bullets) {
      page.drawText("•", { x: left + 6, y, size, font: regular, color: INK });
      y = lines(regular, bullet, left + 18, y, 330);
    }
  }
  y = heading("SKILLS", y - 12);
  for (const [label, items] of version.skills) {
    const [first = "", ...rest] = wrap(regular, items, size, right - left - bold.widthOfTextAtSize(`${label} `, size));
    page.drawText(label, { x: left, y, size, font: bold, color: INK });
    page.drawText(first, { x: left + bold.widthOfTextAtSize(`${label} `, size), y, size, font: regular, color: INK });
    y -= leading;
    if (rest.length > 0) y = lines(regular, rest.join(" "), left, y, right - left);
  }
  y = heading("EDUCATION", y - 12);
  page.drawText(version.education, { x: left, y, size, font: regular, color: INK });
  return pdf.save();
}

async function twoColumns(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create(SAME_EVERY_TIME);
  const serif = await pdf.embedFont(StandardFonts.TimesRoman);
  const serifBold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const page = pdf.addPage(LETTER);
  page.drawText("Juniper Ledger Quarterly", { x: 56, y: 720, size: 22, font: serifBold, color: INK });
  const columns = [
    { x: 56, clauses: CLAUSES.slice(0, 5) },
    { x: 326, clauses: CLAUSES.slice(5) },
  ];
  for (const column of columns) {
    let y = 680;
    for (const [title, body] of column.clauses) {
      page.drawText(title, { x: column.x, y, size: 11, font: serifBold, color: INK });
      y = paragraph(page, serif, body, { x: column.x, y: y - 16, width: 230, size: 10 }) - 10;
    }
  }
  return pdf.save();
}

/** NOTE: the letters a lying font map prints as symbols, so "Harbor" extracts as "Ha<bo<" while the page still draws it right. */
const LYING_LETTERS: Record<string, string> = { r: "<", d: "=" };

function lyingUnicodeMap(): string {
  const rows: string[] = [];
  for (let code = 0x20; code <= 0x7e; code += 1) {
    const shown = LYING_LETTERS[String.fromCharCode(code)] ?? String.fromCharCode(code);
    rows.push(`<${code.toString(16).padStart(2, "0")}> <${shown.charCodeAt(0).toString(16).padStart(4, "0")}>`);
  }
  return [
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin",
    "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /Adobe-Identity-UCS def",
    "/CMapType 2 def",
    "1 begincodespacerange",
    "<00> <FF>",
    "endcodespacerange",
    `${rows.length} beginbfchar`,
    ...rows,
    "endbfchar",
    "endcmap",
    "CMapName currentdict /CMap defineresource pop",
    "end",
    "end",
  ].join("\n");
}

async function garbled(source: Uint8Array): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(source, SAME_EVERY_TIME);
  const map = pdf.context.register(pdf.context.stream(lyingUnicodeMap()));
  for (const [, object] of pdf.context.enumerateIndirectObjects()) {
    if (object instanceof PDFDict && object.get(PDFName.of("Type")) === PDFName.of("Font")) object.set(PDFName.of("ToUnicode"), map);
  }
  return pdf.save();
}

const SCAN_SCALE = 200 / 72;

async function pagePictures(source: Uint8Array): Promise<Array<{ width: number; height: number; picture: Sharp }>> {
  const pdf = await openPdf(source);
  const pictures = [];
  for (let index = 0; index < pdf.pageCount; index += 1) {
    const size = await pdf.pageSize(index);
    const raster = await pdf.drawPage(index, SCAN_SCALE);
    pictures.push({ ...size, picture: sharp(raster.rgba, { raw: { width: raster.width, height: raster.height, channels: 4 } }) });
  }
  await pdf.close();
  return pictures;
}

async function scan(source: Uint8Array): Promise<Uint8Array> {
  const pdf = await PDFDocument.create(SAME_EVERY_TIME);
  for (const { width, height, picture } of await pagePictures(source)) {
    const jpeg = await picture.flatten({ background: "#fff" }).greyscale().blur(0.5).jpeg({ quality: 78 }).toBuffer();
    pdf.addPage([width, height]).drawImage(await pdf.embedJpg(jpeg), { x: 0, y: 0, width, height });
  }
  return pdf.save();
}

/**
 * NOTE: a report whose sentences run from one page onto the next, with the page's name above and its number below
 * every page, written into the file the way layout programs do: the heading first, the page's own text, then the foot.
 */
async function reportOverPageBreaks(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create(SAME_EVERY_TIME);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const bodies = [
    "Juniper Ledger LLC closed the third quarter ahead of plan. Revenue from recurring contracts grew by",
    "eleven percent over the previous quarter, led by bookkeeping retainers. Two clients moved from hourly work to a fixed monthly fee, and the reconciliation backlog fell to its lowest level since the practice opened. The outlook for the coming quarter depends on",
    "whether the payroll module ships before the year closes. Page 2 of 3 is where the last section began.",
  ];
  bodies.forEach((body, index) => {
    const page = pdf.addPage(LETTER);
    page.drawText("Harbor & Pine Supply Co. \u2014 Quarterly report", { x: 72, y: 740, size: 9, font: bold, color: rgb(0.35, 0.35, 0.4) });
    paragraph(page, regular, body, { x: 72, y: 690, width: 468, size: 11 });
    page.drawText(`Page ${index + 1} of ${bodies.length}`, { x: 72, y: 40, size: 9, font: regular, color: rgb(0.35, 0.35, 0.4) });
  });
  return pdf.save();
}

/** NOTE: a letter with nothing above or below its text but a lone page number on its second page, and a sentence over each page break. */
async function letterOverPageBreaks(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create(SAME_EVERY_TIME);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bodies = [
    "Dear Riley, thank you for meeting with us in March. After the review the committee agreed that the pilot should continue through the",
    "winter season before any decision on funding is taken. We will write again once the figures for the season are in, and until then the current",
    "arrangement stays as it is. Yours sincerely, Jordan Example.",
  ];
  bodies.forEach((body, index) => {
    const page = pdf.addPage(LETTER);
    if (index === 1) page.drawText("2", { x: 300, y: 750, size: 10, font: regular, color: INK });
    paragraph(page, regular, body, { x: 72, y: 700, width: 468, size: 11 });
  });
  return pdf.save();
}

/**
 * NOTE: pages of two shapes: wide, tall, tall, wide, wide, tall. Two to a row, each column holds both shapes, so a
 * tall page has room to stand away from its neighbour if a viewer let it, on the left and on the right. The last
 * row starts with a wide page, which stands lower than the tall one beside it.
 */
async function brochureOfTwoShapes(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create(SAME_EVERY_TIME);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const WIDE: [number, number] = [792, 612];
  const bodies: Array<[shape: [number, number], body: string]> = [
    [WIDE, "The harbour map opens the brochure, drawn across a wide page so the whole coast fits on it."],
    [LETTER, "Ferries leave the east quay every hour from early morning until the last light of the evening."],
    [LETTER, "Walkers should carry water on the cliff path, which has no shade between the two lighthouses."],
    [WIDE, "The tide table is set across a wide page, with a column for every day of the week."],
    [WIDE, "The market square fills a wide page, each stall drawn where it stands on a Saturday."],
    [LETTER, "Opening hours for the museum and the lighthouse close the brochure on its last page."],
  ];
  for (const [shape, body] of bodies) paragraph(pdf.addPage(shape), regular, body, { x: 72, y: shape[1] - 60, width: shape[0] - 144, size: 11 });
  return pdf.save();
}

/** NOTE: what an older OCR made of a few words; each is a likely misreading that still looks like a word. */
const EARLIER_MISREADINGS: Record<string, string> = { notice: "notlce", current: "cunent" };
/** NOTE: the share of its size a letter without a tail rises above the line, near enough for any print. */
const LETTER_RISE = 0.72;

/**
 * NOTE: a scan as most scanners save it: the page as a picture, and over it the words an OCR read, written where it
 * found them and marked not to be painted, so the file can be searched while the reader still sees the picture.
 */
async function scanWithLayer(source: Uint8Array): Promise<Uint8Array> {
  const pdf = await PDFDocument.create(SAME_EVERY_TIME);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const original = await openPdf(source);
  const pictures = await pagePictures(source);
  for (const [index, { width, height, picture }] of pictures.entries()) {
    const jpeg = await picture.flatten({ background: "#fff" }).greyscale().blur(0.5).jpeg({ quality: 78 }).toBuffer();
    const page = pdf.addPage([width, height]);
    page.drawImage(await pdf.embedJpg(jpeg), { x: 0, y: 0, width, height });
    for (const word of layerWords(await original.readPage(index)).words) {
      const text = EARLIER_MISREADINGS[word.text] ?? word.text;
      const size = word.box.height / LETTER_RISE;
      const squeeze = (100 * word.box.width) / font.widthOfTextAtSize(text, size);
      page.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.Invisible), setCharacterSqueeze(squeeze));
      page.drawText(text, { x: word.box.x, y: height - word.box.y - word.box.height, size, font });
      page.pushOperators(popGraphicsState());
    }
  }
  await original.close();
  return pdf.save();
}

async function photo(source: Uint8Array): Promise<Buffer> {
  const [first] = await pagePictures(source);
  if (!first) throw new Error("The source has no pages.");
  return first.picture
    .flatten({ background: "#fff" })
    .rotate(1.6, { background: "#5c6068" })
    .extend({ top: 60, bottom: 90, left: 70, right: 50, background: "#5c6068" })
    .modulate({ brightness: 0.94 })
    .blur(0.7)
    .jpeg({ quality: 72 })
    .toBuffer();
}

await mkdir(OUT, { recursive: true });
const invoiceBytes = await invoice();
const agreementBytes = await agreement();
await writeFile(path.join(OUT, "invoice-digital.pdf"), invoiceBytes);
await writeFile(path.join(OUT, "handbook-links.pdf"), await handbookWithLinks());
await writeFile(path.join(OUT, "agreement-digital.pdf"), agreementBytes);
await writeFile(path.join(OUT, "invoice-garbled.pdf"), await garbled(invoiceBytes));
await writeFile(path.join(OUT, "agreement-scan.pdf"), await scan(agreementBytes));
await writeFile(path.join(OUT, "invoice-photo.jpg"), await photo(invoiceBytes));
await writeFile(path.join(OUT, "newsletter-two-columns.pdf"), await twoColumns());
await writeFile(path.join(OUT, "agreement-long.pdf"), await longAgreement(120));
await writeFile(path.join(OUT, "resume-before.pdf"), await resume(RESUME_BEFORE));
await writeFile(path.join(OUT, "resume-after.pdf"), await resume(RESUME_AFTER));
await writeFile(path.join(OUT, "resume-hidden.pdf"), await resume(RESUME_AFTER, { hasHiddenWords: true }));
await writeFile(path.join(OUT, "profile-before.pdf"), await profile(PROFILE_BEFORE));
await writeFile(path.join(OUT, "profile-after.pdf"), await profile(PROFILE_AFTER));
await writeFile(path.join(OUT, "agreement-scan-layer.pdf"), await scanWithLayer(agreementBytes));
await writeFile(path.join(OUT, "report-page-breaks.pdf"), await reportOverPageBreaks());
await writeFile(path.join(OUT, "letter-page-breaks.pdf"), await letterOverPageBreaks());
await writeFile(path.join(OUT, "brochure-two-shapes.pdf"), await brochureOfTwoShapes());
console.log(`wrote fixtures to ${OUT}`);
