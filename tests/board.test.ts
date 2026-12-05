// Whiteboards (ADR 0003 increment 4): content rules, text extraction, change detection.
import assert from "node:assert/strict";
import { boardSignature, liveElements, isBoardContent } from "@/lib/board";
import { boardText, checkDocContent, contentMatchesKind, contentText, EMPTY_BOARD, EMPTY_DOC } from "@/lib/docs";

const els = [
  { id: "a", type: "rectangle", version: 1 },
  { id: "b", type: "text", text: "Idea: survey", version: 3 },
  { id: "c", type: "text", text: "deleted", version: 2, isDeleted: true },
  { id: "d", type: "text", text: "الخطة", version: 1 },
];
const board = { type: "board", elements: els };

// Content rules.
assert.equal(checkDocContent(board).ok, true);
assert.equal(checkDocContent(EMPTY_BOARD).ok, true);
assert.equal(checkDocContent({ type: "board" }).ok, false, "board needs an elements array");
assert.equal(checkDocContent(EMPTY_DOC).ok, true, "docs still accepted");
assert.equal(contentMatchesKind("BOARD", board), true);
assert.equal(contentMatchesKind("DOC", board), false, "a doc can't receive board content");
assert.equal(contentMatchesKind("BOARD", EMPTY_DOC), false, "a board can't receive rich text");
assert.equal(contentMatchesKind("NOTE", EMPTY_DOC), true);

// Text for search, previews and the AI: only live text elements.
assert.equal(boardText(board), "Idea: survey\nالخطة");
assert.equal(contentText(board), "Idea: survey\nالخطة");
assert.equal(contentText({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hi" }] }] }), "Hi");
assert.equal(boardText({ type: "board", elements: "nope" }), "");

// Change detection: pointer moves (same ids/versions) are not changes; edits and deletes are.
const sig = boardSignature(els);
assert.equal(boardSignature([...els]), sig);
assert.notEqual(boardSignature([{ ...els[0], version: 2 }, ...els.slice(1)]), sig, "edited element");
assert.notEqual(boardSignature(els.map((e) => (e.id === "a" ? { ...e, isDeleted: true } : e))), sig, "deleted element");
assert.deepEqual(liveElements(els).map((e) => (e as { id: string }).id), ["a", "b", "d"]);
assert.equal(isBoardContent(board), true);
assert.equal(isBoardContent(EMPTY_DOC), false);

console.log("board: ok");
