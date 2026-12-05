import test from "node:test";
import assert from "node:assert/strict";
import { extractSseContent } from "../dist/index.js";
import { fixtures, grokJson, packets } from "../assets/fixtures.js";

for (const size of [1, 4, 18, "burst"])
  test("Grok argument frames split at " + size, () => {
    const bytes = new TextEncoder().encode(fixtures[0].wire),
      ends = packets(bytes, size);
    let content = "";
    const state = {},
      decoder = new TextDecoder();
    for (let i = 1; i < ends.length; i++) {
      const r = extractSseContent(
        decoder.decode(bytes.slice(ends[i - 1], ends[i]), { stream: true }),
        state,
      );
      content += r.arguments;
    }
    assert.equal(content, grokJson);
    assert.ok(state.done);
  });
for (const line of ["\n", "\r\n", "\r"])
  test("content deltas using " + JSON.stringify(line), () => {
    const raw = [
      ": ping",
      "",
      'data: {"choices":[',
      'data: {"index":2,"delta":{"content":"red"}}]}',
      "",
      "data: [DONE]",
      "",
      "",
    ].join(line);
    const s = {},
      deltas = [];
    for (const c of raw) deltas.push(...extractSseContent(c, s).deltas);
    assert.deepEqual(deltas, [{ choice: 2, kind: "content", text: "red" }]);
    assert.ok(s.done);
  });
test("events after done ignored", () =>
  assert.equal(extractSseContent("data: [DONE]\n\n").done, true));
test("invalid choices and malformed events", () =>
  assert.deepEqual(
    extractSseContent("data: !\n\ndata: null\n\ndata: {}\n\n").deltas,
    [],
  ));
test("tool indices preserved", () => {
  const r = extractSseContent(
    'data: {"choices":[{"delta":{"tool_calls":[{"index":1,"function":{"arguments":"42"}}]}}]}\n\n',
  );
  assert.deepEqual(r.deltas, [
    { choice: 0, kind: "arguments", toolIndex: 1, text: "42" },
  ]);
});
