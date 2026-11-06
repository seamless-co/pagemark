import assert from "node:assert/strict";
import { test } from "node:test";

import { paragraphs } from "../src/paragraphs.ts";
import type { PageReading } from "../src/types.ts";
import { pageOf, stacked } from "./layout.ts";

const textsOf = (page: PageReading) => paragraphs(page).map((paragraph) => paragraph.text);

test("lines that follow at the usual pitch are one paragraph, and a wider gap starts the next", () => {
  const page = pageOf(stacked(["The first paragraph runs", "over three lines of", "even length.", null, "The second is", "two lines."]));
  assert.deepEqual(textsOf(page), ["The first paragraph runs over three lines of even length.", "The second is two lines."]);
  const [first, second] = paragraphs(page);
  assert.deepEqual([first?.firstLine, first?.lastLine, first?.firstWord, first?.lastWord], [0, 2, 0, 9]);
  assert.deepEqual([second?.firstLine, second?.lastLine], [3, 4]);
  assert.equal(first?.rects.length, 3, "one box for each line");
  assert.deepEqual(first?.box, { x: 56, y: 100, width: 114, height: 37 }, "and one around them all");
});

test("loosely set lines are still one paragraph, since the gap is judged against the page's own pitch", () => {
  const loose = stacked(["Lines set far apart", "are no less a paragraph", "than lines set close.", null, "Only a wider gap", "starts another."], 22);
  assert.deepEqual(textsOf(pageOf(loose)), ["Lines set far apart are no less a paragraph than lines set close.", "Only a wider gap starts another."]);
});

test("a list item begins at its marker and takes the lines that hang under it", () => {
  const page = pageOf(
    stacked([
      "Harbor Supply, Principal Engineer 2028 to 2031",
      [6, "• Raised match accuracy to 97% by checking"],
      [14, "every rule change against a sample set"],
      [6, "• Wrote the runbook"],
      [6, "2. Trained six clerks to read"],
      [18, "the exception queue"],
      "Quill Freight, Senior Engineer 2024 to 2028",
      [6, "- Kept the importer alive"],
    ]),
  );
  assert.deepEqual(textsOf(page), [
    "Harbor Supply, Principal Engineer 2028 to 2031",
    "Raised match accuracy to 97% by checking every rule change against a sample set",
    "Wrote the runbook",
    "Trained six clerks to read the exception queue",
    "Quill Freight, Senior Engineer 2024 to 2028",
    "Kept the importer alive",
  ]);
  assert.deepEqual(
    paragraphs(page).map((paragraph) => paragraph.marker),
    [undefined, "•", "•", "2.", undefined, "-"],
  );
  const second = paragraphs(page)[1];
  assert.equal(page.words[second?.firstWord ?? 0]?.text, "•", "the marker is among the paragraph's words, though not in its text");
});

test("a list item that wraps back to its marker's edge is still one item", () => {
  const page = pageOf(stacked([[6, "• A long item that wraps to a second line"], [6, "at the same left edge as its marker"], [6, "• The next item"]]));
  assert.deepEqual(textsOf(page), ["A long item that wraps to a second line at the same left edge as its marker", "The next item"]);
});

test("lines that each begin with a label are each a paragraph, and a wrapped one keeps its second line", () => {
  const page = pageOf(
    stacked([
      "Backend: TypeScript, Node.js, PostgreSQL",
      "Data Platforms & Sources: scanners, carrier feeds, bank files,",
      "supplier portals and the ledger's change stream",
      "Testing: contract tests, sample sets",
    ]),
  );
  assert.deepEqual(textsOf(page), [
    "Backend: TypeScript, Node.js, PostgreSQL",
    "Data Platforms & Sources: scanners, carrier feeds, bank files, supplier portals and the ledger's change stream",
    "Testing: contract tests, sample sets",
  ]);
});

test("a colon further along a line, or after a small letter, does not start a paragraph", () => {
  const page = pageOf(stacked(["Works best close to the people who use it", "in the software every day: the clerks", "and auditors: all of them"]));
  assert.deepEqual(textsOf(page), ["Works best close to the people who use it in the software every day: the clerks and auditors: all of them"]);
});

test("a first line set in from the margin begins a paragraph of prose", () => {
  const page = pageOf(stacked([[12, "The first line is set in"], "and the rest run from", "the margin.", [12, "So is the first line of"], "the next one."]));
  assert.deepEqual(textsOf(page), ["The first line is set in and the rest run from the margin.", "So is the first line of the next one."]);
});

test("a line in larger or smaller print is a paragraph of its own", () => {
  const page = pageOf([
    { x: 56, y: 100, text: "Morgan Example", height: 20 },
    { x: 56, y: 126, text: "Platform Engineer in Fort Sample" },
    { x: 56, y: 140, text: "with nine years behind her" },
  ]);
  assert.deepEqual(textsOf(page), ["Morgan Example", "Platform Engineer in Fort Sample with nine years behind her"]);
});

test("a second column begins a paragraph, however its first line sits against the last of the first", () => {
  const page = pageOf([
    { x: 56, y: 100, text: "The first column" },
    { x: 56, y: 114, text: "ends here." },
    { x: 320, y: 100, text: "The second column" },
    { x: 320, y: 114, text: "starts at the top." },
  ]);
  assert.deepEqual(textsOf(page), ["The first column ends here.", "The second column starts at the top."]);
});

test("a page with no lines has no paragraphs, and one line is one paragraph", () => {
  assert.deepEqual(paragraphs(pageOf([])), []);
  assert.deepEqual(textsOf(pageOf([{ x: 56, y: 100, text: "Alone" }])), ["Alone"]);
});

test("a short line is a paragraph of its own when the next line's first word had room beside it, however close the two are set", () => {
  const tight = stacked(["Summary", "Staff engineer with seven years building products from job queues to", "access control and evaluation sets", "Skills", "Backend: TypeScript, Node.js"], 13);
  assert.deepEqual(textsOf(pageOf(tight)), [
    "Summary",
    "Staff engineer with seven years building products from job queues to access control and evaluation sets",
    "Skills",
    "Backend: TypeScript, Node.js",
  ]);
});

test("a line left a little short is still followed by the rest of its paragraph", () => {
  const page = pageOf(stacked(["A paragraph set by a program that evens out", "its lines may leave one a word short of the edge and", "carry on below."]));
  assert.equal(paragraphs(page).length, 1, "a short word would have fitted on the first line, and it is one paragraph all the same");
});

test("a short line set nearer to what follows than to what came before is a heading", () => {
  const laid = [
    { x: 56, y: 100, text: "Morgan Example", height: 20 },
    { x: 56, y: 130, text: "Platform Engineer, morgan@example.com, Fort Sample, Washington, United States of America" },
    { x: 56, y: 158, text: "Summary" },
    { x: 56, y: 175, text: "Platform engineer with nine years building invoicing and reconciliation systems for" },
    { x: 56, y: 188, text: "regional wholesalers." },
    { x: 56, y: 208, text: "Experience" },
    { x: 56, y: 225, text: "Harbor Supply, Principal Engineer, Fort Sample, Washington 2028 to 2031" },
    { x: 62, y: 238, text: "• Wrote the runbook" },
    { x: 62, y: 251, text: "• Trained six clerks" },
    { x: 56, y: 271, text: "Skills" },
    { x: 56, y: 288, text: "Backend: TypeScript" },
    { x: 56, y: 308, text: "Thanks for reading." },
    { x: 62, y: 321, text: "• One more item" },
    { x: 56, y: 334, text: "References on request" },
  ];
  assert.deepEqual(
    paragraphs(pageOf(laid)).map((paragraph) => [paragraph.text.slice(0, 22), paragraph.heading ?? false]),
    [
      ["Morgan Example", true],
      ["Platform Engineer, mor", false],
      ["Summary", true],
      ["Platform engineer with", false],
      ["Experience", true],
      ["Harbor Supply, Princip", false],
      ["Wrote the runbook", false],
      ["Trained six clerks", false],
      ["Skills", true],
      ["Backend: TypeScript", false],
      ["Thanks for reading.", false],
      ["One more item", false],
      ["References on request", false],
    ],
    "a title and section headings are; a wide line, a list item, a labelled line, a sentence and the last line are not",
  );
});

test("a short line in capitals is a heading even when it stands midway between its neighbours", () => {
  const page = pageOf([
    { x: 56, y: 100, text: "Backend engineer with eight years building payment" },
    { x: 56, y: 114, text: "systems for merchants." },
    { x: 56, y: 138, text: "EXPERIENCE" },
    { x: 56, y: 162, text: "Juniper Ledger, Staff Engineer, Port Example, Oregon 2027 to 2031" },
    { x: 62, y: 176, text: "• Led a team" },
    { x: 62, y: 190, text: "• Cut settlement time" },
    { x: 56, y: 214, text: "Usa" },
    { x: 56, y: 238, text: "Go, PostgreSQL, Kafka and Terraform on most days of the working week" },
    { x: 56, y: 252, text: "and more besides." },
  ]);
  assert.deepEqual(
    paragraphs(page).map((paragraph) => [paragraph.text.slice(0, 10), paragraph.heading ?? false]),
    [
      ["Backend en", false],
      ["EXPERIENCE", true],
      ["Juniper Le", false],
      ["Led a team", false],
      ["Cut settle", false],
      ["Usa", false],
      ["Go, Postgr", false],
    ],
    "capitals make the heading; a short line in small letters, just as far from both neighbours, is not one",
  );
});
