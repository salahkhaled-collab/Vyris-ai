// Project space connections (ADR 0002 phase 2): keys, undirected ends, visibility, minimap.
import assert from "node:assert/strict";
import { linkEnds, minimapProjector, neighbours, parseCardKey, visibleLinks } from "@/lib/spaces/links";

assert.deepEqual(parseCardKey("TASK:abc"), { kind: "TASK", refId: "abc" });
assert.equal(parseCardKey("USER:abc"), null);
assert.equal(parseCardKey("TASK:"), null);
assert.equal(parseCardKey(":abc"), null);
assert.equal(parseCardKey(42), null);

assert.deepEqual(linkEnds("TASK:b", "DOC:a"), ["DOC:a", "TASK:b"], "ends are sorted: a line has no direction");
assert.deepEqual(linkEnds("DOC:a", "TASK:b"), ["DOC:a", "TASK:b"]);
assert.equal(linkEnds("TASK:a", "TASK:a"), null, "no self-links");
assert.equal(linkEnds("TASK:a", "nope"), null);

const links = [
  { id: "1", fromKey: "DOC:a", toKey: "TASK:b" },
  { id: "2", fromKey: "FILE:c", toKey: "TASK:b" },
  { id: "3", fromKey: "TASK:b", toKey: "TASK:hidden" },
];
assert.deepEqual(visibleLinks(links, new Set(["DOC:a", "TASK:b", "FILE:c"])).map((l) => l.id), ["1", "2"], "a hidden end hides the line");
assert.deepEqual(neighbours(links, "TASK:b").sort(), ["DOC:a", "FILE:c", "TASK:hidden"]);

const at = minimapProjector([{ x: -10, y: 0 }, { x: 10, y: 5 }], 168, 112);
const p1 = at({ x: -10, y: 0 });
const p2 = at({ x: 10, y: 5 });
assert.ok(p1.x >= 8 && p2.x <= 160 && p1.y >= 0 && p2.y <= 112, "points fit inside the box");
assert.ok(p2.x > p1.x && p2.y > p1.y, "order kept");
assert.doesNotThrow(() => minimapProjector([], 100, 50)({ x: 0, y: 0 }));

console.log("space-links: ok");

// Review fixes: deleting an item removes its connections; the minimap fits the cards, not the origin.
import { linksTouching } from "@/lib/spaces/links";
assert.deepEqual(linksTouching(["TASK:a"]), { OR: [{ fromKey: { in: ["TASK:a"] } }, { toKey: { in: ["TASK:a"] } }] });
const far = minimapProjector([{ x: 100, y: 100 }, { x: 110, y: 104 }], 168, 112);
assert.ok(far({ x: 100, y: 100 }).x < 20 && far({ x: 110, y: 104 }).x > 148, "far-away cards use the whole minimap");
console.log("space-links review fixes: ok");
