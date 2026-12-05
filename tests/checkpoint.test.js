import test from "node:test";
import assert from "node:assert/strict";
import { createJsonStreamParser, parsePartialJson } from "../dist/index.js";
for (const document of [
  "-1.23e-12",
  '{"a":[2,3.1],"b":"\\uD83D\\uDE80"}',
  "Report:\n\x60\x60\x60json\n[2]\n\x60\x60\x60",
  '{"x":false,"y":{"draft":"ab\\\\cd',
  "[null,12.3,]",
  "42\ninvalid",
  '["\\uDFFF"]',
]) {
  test("checkpoints match a fresh scan: " + document, () => {
    const p = createJsonStreamParser();
    let text = "";
    for (const c of document) {
      text += c;
      const { stats, ...stream } = p.feed(c);
      const { stats: single, ...snapshot } = parsePartialJson(text);
      assert.deepEqual(stream, snapshot);
    }
  });
}
test("a later feed preserves older snapshots", () => {
  const p = createJsonStreamParser(),
    old = p.feed('["x"');
  p.feed(',"y"]');
  assert.deepEqual(old.closedPaths, ["/0"]);
  assert.deepEqual(old.value, ["x"]);
});
test("truncated wire code point never becomes replacement text", () => {
  const p = createJsonStreamParser();
  p.feed('"');
  p.feed(Uint8Array.of(0xf0, 0x9f));
  assert.equal(p.finish().value, "");
});
test("compact trailing partial fence", () => {
  assert.equal(
    parsePartialJson('\x60\x60\x60json\n{"a":1}\x60\x60').complete,
    true,
  );
});

test("duplicate fields retire earlier committed descendants", () => {
  const r = parsePartialJson('{"item":{"a":1},"item":"par');
  assert.deepEqual(r.closedPaths, []);
  assert.equal(r.activePath, "/item");
});
