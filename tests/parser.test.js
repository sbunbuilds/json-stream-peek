import test from "node:test";
import assert from "node:assert/strict";
import {
  parsePartialJson as parse,
  createJsonStreamParser,
} from "../dist/index.js";

const tails = [
  ["empty", "", undefined, ""],
  ["whitespace", " \n\t", undefined, ""],
  ["object open", "{", {}, "}"],
  ["array open", "[", [], "]"],
  ["string open", '"', "", '"'],
  ["unfinished string", '"abc', "abc", '"'],
  ["dangling slash", '"abc\\', "abc", '"'],
  ["dangling Unicode", '"A\\u00', "A", '"'],
  ["high surrogate", '"A\\uD83D', "A", '"'],
  ["high and partial low", '"A\\uD83D\\uDE', "A", '"'],
  ["paired escape", '"\\uD83D\\uDE80', "🚀", '"'],
  ["raw high", '"\uD83D', "", '"'],
  ["escaped slash", '"a\\\\', "a\\", '"'],
  ["escaped quote", '"a\\"', 'a"', '"'],
  ["initial key", '{"he', {}, "}"],
  ["quoted key", '{"hello"', {}, "}"],
  ["missing value", '{"hello":', {}, "}"],
  ["second key", '{"a":true,"b":', { a: true }, "}"],
  ["dangling comma", "[1,2,", [1, 2], "]"],
  ["inner comma", '{"a":[1,', { a: [1] }, "]}"],
  ["unfinished float", '{"a":19.', {}, "}"],
  ["unfinished exponent", "[3e-", [], "]"],
  ["missing literal", "[tr", [], "]"],
  ["open object in list", '[{"x":"y', [{ x: "y" }], '"}]'],
  ["held integer", "[23", [], "]"],
  ["delimited integer", "[23 ", [23], "]"],
  ["nested open", '{"a":[{"b":{', { a: [{ b: {} }] }, "}}]}"],
  ["broken escape", '["a\\q', ["a"], '"]'],
  ["bare minus", "-", undefined, ""],
  ["unfinished root number", "1e+", undefined, ""],
  ["malformed member", '{"x":]', {}, "}"],
];
for (const [name, input, expected, suffix] of tails)
  test("tail: " + name, () => {
    const r = parse(input);
    assert.deepEqual(r.value, expected);
    assert.equal(r.complete, false);
    assert.equal(r.repairedSuffix, suffix);
    if (expected !== undefined)
      assert.deepEqual(JSON.parse(r.retainedPrefix + suffix), expected);
  });
for (const input of [
  "{}",
  "[]",
  "true",
  "false",
  "null",
  '"s"',
  "-0",
  "0.125e-3",
  "[{}]",
  '{"k":1,"k":2}',
  '"\\uD83D"',
  '{"__proto__":17}',
]) {
  test("complete root " + input, () => {
    const r = parse(input);
    assert.deepEqual(r.value, JSON.parse(input));
    assert.equal(r.complete, true);
    assert.ok(r.closedPaths.includes(""));
    assert.equal(r.activePath, null);
  });
}
test("pointer paths escape object names", () => {
  const r = parse('{"a/b":[{"~":"ok"},{"~":"par');
  assert.deepEqual(r.closedPaths, ["/a~1b/0/~0", "/a~1b/0"]);
  assert.equal(r.activePath, "/a~1b/1/~0");
});
test("missing value shows its field", () =>
  assert.equal(parse('{"hello":').activePath, "/hello"));
test("trailing junk keeps completion false", () =>
  assert.equal(parse("true false").complete, false));
test("prose and partial fences", () => {
  for (const end of ["", "\n\x60", "\n\x60\x60", "\n\x60\x60\x60"]) {
    const r = parse('Here it is:\n\x60\x60\x60json\n{"x":1}' + end);
    assert.deepEqual(r.value, { x: 1 });
    assert.ok(r.complete && r.strippedWrapper);
  }
});
test("prose before array", () =>
  assert.deepEqual(parse("Answer: [1, 2]").value, [1, 2]));
test("fence inside a root string", () =>
  assert.equal(parse('"\x60\x60\x60json"').strippedWrapper, false));
for (const [input, value] of [
  ["tr", true],
  ["fa", false],
  ["nu", null],
  ["19.", 19],
  ["3e-", 3],
]) {
  test("opt-in partial primitive " + input, () => {
    const r = parse(input, { allowPartialPrimitives: true });
    assert.equal(r.value, value);
    assert.equal(r.complete, false);
  });
}
test("hold wins over preview", () =>
  assert.equal(
    parse("[tr", {
      allowPartialPrimitives: true,
      holdPartialNumbersAndLiterals: true,
    }).value.length,
    0,
  ));
test("finish and reset", () => {
  const p = createJsonStreamParser();
  p.feed("[");
  p.feed("]");
  assert.deepEqual(p.finish().value, []);
  assert.deepEqual(p.finish().value, []);
  assert.equal(p.peek().stats.chunksFed, 2);
  p.reset();
  assert.equal(p.peek().value, undefined);
  assert.equal(p.feed("1").stats.bytesProcessed, 1);
});
test("bytes and UTF-16 halves", () => {
  const p = createJsonStreamParser();
  p.feed('"\uD83D');
  const r = p.feed('\uDE80"');
  assert.equal(r.stats.bytesProcessed, 6);
  assert.equal(r.value, "🚀");
});
test("byte decode waits through all four UTF-8 bytes", () => {
  const p = createJsonStreamParser();
  p.feed('"');
  const bytes = new TextEncoder().encode("🚀");
  for (const byte of bytes.slice(0, 3))
    assert.equal(p.feed(Uint8Array.of(byte)).value, "");
  assert.equal(p.feed(bytes.slice(3)).value, "🚀");
  assert.equal(p.feed('"').complete, true);
});
test("deep mixed containers", () => {
  const open = '[{"x":'.repeat(600),
    close = "}]".repeat(600);
  const r = parse(open + "null");
  assert.equal(r.repairedSuffix, close);
  assert.ok(parse(open + "null" + close).complete);
});
const documents = [
  JSON.stringify({
    events: [{ id: 1, data: "rocket 🚀" }, null, true, ["/", "~", "\\", '"']],
    rate: 1.32e-8,
  }),
  '{"items":[{"a/b":{"~field":"\\uD83D\\uDE80"}}],"negative":-0.5,"dup":5,"dup":8}',
  JSON.stringify(
    Array.from({ length: 12 }, (_, i) => ({
      id: i,
      tags: ["radio", "cafe"],
      observed: i % 2 === 0,
    })),
  ),
];
for (const [index, document] of documents.entries())
  for (let seed = 1; seed <= 8; seed++) {
    test("random byte splits, document " + index + ", seed " + seed, () => {
      const bytes = new TextEncoder().encode(document),
        p = createJsonStreamParser();
      let offset = 0,
        state = seed;
      while (offset < bytes.length) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        const next = Math.min(bytes.length, offset + (state % 19) + 1);
        const r = p.feed(bytes.subarray(offset, next));
        assert.equal(r.stats.bytesProcessed, next);
        if (r.value !== undefined)
          assert.deepEqual(
            JSON.parse(r.retainedPrefix + r.repairedSuffix),
            r.value,
          );
        offset = next;
      }
      const r = p.finish();
      assert.ok(r.complete);
      assert.deepEqual(r.value, JSON.parse(document));
    });
  }
