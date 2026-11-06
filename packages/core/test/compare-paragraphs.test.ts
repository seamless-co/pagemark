import assert from "node:assert/strict";
import { test } from "node:test";

import { compareParagraphs, compareReadings } from "../src/compare.ts";
import { pageOf, stacked } from "./layout.ts";

const told = (before: Parameters<typeof stacked>[0], after: Parameters<typeof stacked>[0]) => compareParagraphs([pageOf(stacked(before))], [pageOf(stacked(after))]);
const spanTexts = (spans: ReadonlyArray<{ text: string }>) => spans.map((span) => span.text);

test("a sentence reworded in several places is one difference, with both wordings whole", () => {
  const changes = told(
    ["Harbor Supply, Principal Engineer", [6, "• Raised match accuracy to 97% by checking"], [14, "every rule change against a sample set"], [6, "• Wrote the runbook"]],
    ["Harbor Supply, Principal Engineer", [6, "• Reached 97% match accuracy on supplier invoices with"], [14, "typed rules and a sample set checking every rule change"], [6, "• Wrote the runbook"]],
  );
  assert.equal(changes.length, 1);
  const [change] = changes;
  assert.equal(change?.kind, "changed");
  assert.equal(change?.before.text, "Raised match accuracy to 97% by checking every rule change against a sample set");
  assert.equal(change?.after.text, "Reached 97% match accuracy on supplier invoices with typed rules and a sample set checking every rule change");
  assert.ok((change?.before.spans.length ?? 0) > 1, "the words that differ are several runs");
  assert.ok(!spanTexts(change?.before.spans ?? []).join(" ").includes("•"), "and the list marker is not among them");
  assert.deepEqual([change?.before.paragraphs.length, change?.before.paragraphs[0]?.firstLine, change?.before.paragraphs[0]?.lastLine], [1, 1, 2], "the paragraph's own place comes with it");
  assert.equal(change?.after.paragraphs[0]?.rects.length, 2);
});

test("words only added leave the other side its paragraph, with no words that differ", () => {
  const [change, ...rest] = told(["Practices: runbooks, pairing and reviews", "Testing: sample sets"], ["Practices: runbooks, written decisions, pairing and reviews", "Testing: sample sets"]);
  assert.deepEqual(rest, []);
  assert.equal(change?.kind, "changed");
  assert.equal(change?.before.text, "Practices: runbooks, pairing and reviews");
  assert.equal(change?.before.paragraphs.length, 1, "so both sides can be shown and lit");
  assert.deepEqual([spanTexts(change?.before.spans ?? []), spanTexts(change?.after.spans ?? [])], [[], ["written decisions,"]]);
});

test("a heading of one word that gains a word is a change, not a new paragraph", () => {
  const [change, ...rest] = told(["SKILLS", null, "Backend: TypeScript"], ["SKILLS & TOOLS", null, "Backend: TypeScript"]);
  assert.deepEqual(rest, []);
  assert.deepEqual([change?.kind, change?.before.text, change?.after.text], ["changed", "SKILLS", "SKILLS & TOOLS"]);
});

test("a paragraph taken out and another put in are two differences", () => {
  const changes = told(
    [[6, "• Kept the importer alive through two mergers"], [6, "• Wrote the runbook for the close"], [6, "• Trained six clerks to read the queue"]],
    [[6, "• Kept the importer alive through two mergers"], [6, "• Trained six clerks to read the queue"], [6, "• Cut the close from five days to two"]],
  );
  assert.deepEqual(
    changes.map((change) => [change.kind, change.before.text, change.after.text]),
    [
      ["removed", "Wrote the runbook for the close", ""],
      ["added", "", "Cut the close from five days to two"],
    ],
  );
  assert.deepEqual([changes[0]?.after.paragraphs, changes[0]?.after.spans, changes[1]?.before.paragraphs], [[], [], []], "a side with nothing has no place and no words");
});

test("a paragraph in another place with the same words has moved, and both places come with it", () => {
  const [change, ...rest] = told(
    ["Backend: TypeScript, Node.js", "Messaging: Kafka, outbox tables", "Data: PostgreSQL, bank files", "Testing: sample sets, contract tests"],
    ["Backend: TypeScript, Node.js", "Data: PostgreSQL, bank files", "Testing: sample sets, contract tests", "Messaging: Kafka, outbox tables"],
  );
  assert.deepEqual(rest, []);
  assert.equal(change?.kind, "moved");
  assert.deepEqual([change?.before.text, change?.after.text], ["Messaging: Kafka, outbox tables", "Messaging: Kafka, outbox tables"]);
  assert.deepEqual([change?.before.paragraphs[0]?.firstLine, change?.after.paragraphs[0]?.firstLine], [1, 3]);
  assert.deepEqual([change?.before.spans, change?.after.spans], [[], []], "no word inside it differs");
});

test("a paragraph that moved and changed is a change, with both places and the words that differ", () => {
  const [change, ...rest] = told(
    [[6, "• Moved the rating engine to a tested service"], [6, "• Kept the tariff importer alive through two carrier mergers"]],
    [[6, "• Kept the tariff importer alive through three carrier mergers"], [6, "• Moved the rating engine to a tested service"]],
  );
  assert.deepEqual(rest, []);
  assert.equal(change?.kind, "changed");
  assert.deepEqual([change?.before.paragraphs[0]?.firstLine, change?.after.paragraphs[0]?.firstLine], [1, 0]);
  assert.deepEqual([spanTexts(change?.before.spans ?? []), spanTexts(change?.after.spans ?? [])], [["two"], ["three"]]);
});

test("a change that runs from the end of one paragraph into the start of the next is told for each", () => {
  const changes = told(
    ["Harbor Supply, Principal Engineer 2028 to 2031", [6, "• Raised match accuracy by checking every rule"]],
    ["Harbor Supply, Principal Engineer 2028 to 2032", [6, "• Reached match accuracy by checking every rule"]],
  );
  assert.deepEqual(
    changes.map((change) => [change.kind, spanTexts(change.before.spans), spanTexts(change.after.spans)]),
    [
      ["changed", ["2031"], ["2032"]],
      ["changed", ["Raised"], ["Reached"]],
    ],
  );
});

test("paragraphs that are the same on both sides are not told, however they were wrapped", () => {
  assert.deepEqual(told(["One paragraph that is", "wrapped one way."], ["One paragraph", "that is wrapped", "one way."]), []);
});

test("by words, the same words taken out of one place and put in another are one move", () => {
  const before = [pageOf(stacked(["Backend: TypeScript, Node.js", "Messaging: Kafka, outbox tables", "Data: PostgreSQL, bank files", "Testing: sample sets"]))];
  const after = [pageOf(stacked(["Backend: TypeScript, Node.js", "Data: PostgreSQL, bank files", "Testing: sample sets", "Messaging: Kafka, outbox tables"]))];
  const changes = compareReadings(before, after);
  assert.deepEqual(
    changes.map((change) => [change.kind, change.beforeText, change.afterText]),
    [["moved", "Messaging: Kafka, outbox tables", "Messaging: Kafka, outbox tables"]],
  );
  assert.deepEqual([changes[0]?.before[0]?.firstWord, changes[0]?.after[0]?.firstWord], [3, 10], "with where it was and where it is");
});

test("by words, a word or two that left one place and turned up in another are not called a move", () => {
  const changes = compareReadings([pageOf(stacked(["Go, Kafka and Terraform", "PostgreSQL for the ledger"]))], [pageOf(stacked(["Go and Terraform", "PostgreSQL for the ledger, Kafka"]))]);
  assert.ok(changes.length > 0);
  assert.ok(changes.every((change) => change.kind !== "moved"));
});
