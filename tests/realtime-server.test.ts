// Realtime server pure parts (ADR 0003 increment 3): Tiptap JSON <-> Yjs keeps
// headings, lists, links, Arabic text and dir; text/version rules match the app.
import assert from "node:assert/strict";
import * as Y from "yjs";
import { contentToYdoc, docText, versionDue, ydocToContent, VERSION_EVERY_MS, YDOC_FIELD } from "../realtime/doc-state";
import * as app from "@/lib/docs";

const content = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1, dir: "auto" }, content: [{ type: "text", text: "خطة المشروع" }] },
    {
      type: "paragraph",
      attrs: { dir: "auto" },
      content: [
        { type: "text", text: "See " },
        { type: "text", text: "the spec", marks: [{ type: "link", attrs: { href: "https://example.com", target: "_blank", rel: "noopener noreferrer nofollow", class: null } }] },
        { type: "text", text: " and ", marks: [{ type: "bold" }] },
      ],
    },
    {
      type: "bulletList",
      attrs: { dir: "auto" },
      content: [
        { type: "listItem", attrs: { dir: "auto" }, content: [{ type: "paragraph", attrs: { dir: "auto" }, content: [{ type: "text", text: "أولا" }] }] },
        { type: "listItem", attrs: { dir: "auto" }, content: [{ type: "paragraph", attrs: { dir: "auto" }, content: [{ type: "text", text: "second" }] }] },
      ],
    },
    { type: "orderedList", attrs: { dir: "auto", start: 1, type: null }, content: [{ type: "listItem", attrs: { dir: "auto" }, content: [{ type: "paragraph", attrs: { dir: "auto" }, content: [{ type: "text", text: "one" }] }] }] },
  ],
};

// Round trip through a stored update, as the server does (fetch -> encode -> store).
const ydoc = contentToYdoc(content);
const reloaded = new Y.Doc();
Y.applyUpdate(reloaded, Y.encodeStateAsUpdate(ydoc));
const back = ydocToContent(reloaded);
assert.equal(back.type, "doc");
const json = JSON.stringify(back);
for (const s of ["خطة المشروع", "أولا", "https://example.com", '"bold"', '"bulletList"', '"orderedList"', '"level":1', '"dir":"auto"']) {
  assert.ok(json.includes(s), `round trip keeps ${s}`);
}
assert.equal(docText(back), docText(content), "same plain text after the round trip");
assert.ok(reloaded.getXmlFragment(YDOC_FIELD).length > 0, "content lives in the editor's field");

// Missing or invalid content still gives an editable empty doc.
for (const bad of [null, {}, "x", { type: "paragraph" }]) assert.equal(ydocToContent(contentToYdoc(bad)).type, "doc");

// Copies stay in step with src/lib/docs.ts.
assert.equal(docText(content), app.docText(content));
assert.equal(docText(content, 5), app.docText(content, 5));
assert.equal(VERSION_EVERY_MS, app.VERSION_EVERY_MS);
const now = new Date("2026-12-05T12:00:00Z");
for (const ago of [null, 0, VERSION_EVERY_MS - 1, VERSION_EVERY_MS, VERSION_EVERY_MS * 3]) {
  const last = ago === null ? null : new Date(now.getTime() - ago);
  assert.equal(versionDue(last, now), app.versionDue(last, now), `versionDue(${ago})`);
}
assert.equal(versionDue(null, now), true);
assert.equal(versionDue(new Date(now.getTime() - 60_000), now), false);

console.log("realtime-server: ok");
