# json-stream-peek

Inspect partial JSON from a language model, a file, or a network stream. Each snapshot includes a usable JavaScript value, the JSON Pointer currently in flight, the paths that have closed, and the closing tokens used for the preview. The ESM library has no runtime dependencies.

## Quick start

```js
import { createJsonStreamParser } from "json-stream-peek";

const parser = createJsonStreamParser();
const first = parser.feed('{"items":[{"name":"Eur');
console.log(first.value);          // { items: [{ name: "Eur" }] }
console.log(first.activePath);     // "/items/0/name"
console.log(first.repairedSuffix); // '"}]}'

parser.feed('opa"}]}');
console.log(parser.finish().complete); // true
```

Use `parsePartialJson<T>(text, options?)` for a single snapshot. Use `createJsonStreamParser<T>(options?)` for `feed(string | Uint8Array)`, `peek()`, `finish()`, and `reset()`. The generic type describes the caller's expected shape. Partial snapshots can lack required fields, so use a partial type or inspect `unknown` at application boundaries.

## Reading a snapshot

| Field | Meaning |
| --- | --- |
| `value` | Best recoverable value, or `undefined` before one is available. |
| `complete` | The unwrapped root is syntactically complete with only whitespace after it. |
| `closedPaths` | Closed values in parse order. The empty pointer identifies the root. Slashes and tildes use RFC 6901 escaping. |
| `activePath` | Current leaf, pending field, or its open container when the next field is unknown. A finished root has `null`. |
| `retainedPrefix` | Accepted text after wrapper removal and withholding an incomplete tail. |
| `repairedSuffix` | Minimal closing tokens for that retained prefix, including the remainder of a literal in opt-in preview mode. |
| `strippedWrapper` | Leading prose or a Markdown code fence was removed. |
| `stats` | Input bytes, feed count, and time in milliseconds spent building this snapshot. |

Whenever a value exists, parsing `retainedPrefix + repairedSuffix` reproduces it. For `[1,2,`, the prefix is `[1,2` and the suffix is `]`. Dangling keys, incomplete escapes and a trailing high surrogate are withheld until their continuation arrives. The decoder retains incomplete UTF-8 between byte feeds. Finishing or switching to text drops any pending incomplete byte sequence. Well-formed root numbers count as complete even though a subsequent chunk can extend them.

By default, numbers inside open containers wait for a delimiter. Truncated literals wait for their full spelling. Set `allowPartialPrimitives: true` (or `holdPartialNumbersAndLiterals: false`) to preview `19.` as `19` and `tr` as `true`. An explicit `holdPartialNumbersAndLiterals: true` takes precedence. Safe mode still publishes available string content. Malformed input stops at the recoverable prefix. This parser handles one root per stream.

## Server-sent events

```js
import { extractSseContent, createJsonStreamParser } from "json-stream-peek";

const state = {};
const parser = createJsonStreamParser();
function receive(decodedWireChunk) {
  const { deltas, done } = extractSseContent(decodedWireChunk, state);
  for (const delta of deltas) {
    if (delta.choice === 0 && delta.kind === "arguments" && delta.toolIndex === 0) {
      parser.feed(delta.text);
    }
  }
  return done ? parser.finish() : parser.peek();
}
```

Keep the same state across network chunks. A blank line dispatches an SSE event. The helper joins multiline data fields, ignores comments and malformed events, and stops at `[DONE]`. Results include `content`, `arguments`, and indexed `deltas` for routing independent choices and tool calls. Use a streaming UTF-8 decoder before passing binary SSE data. The Grok preset uses the tool-call argument shape from the OpenAI-compatible chat completions protocol.

## Playground

```sh
npm ci
npm test
npm run bench
python3 -m http.server 8000
```

Open http://localhost:8000. Choose a capture and chunk size, step one packet at a time, or drag the timeline. The trace window plots byte values, separates packets with vertical rules, and marks the current boundary in amber. Expand **Wire packet** for offsets and hexadecimal bytes. The Grok preset displays decoded tool arguments beside their parsed structure. The network-drop preset can end during a number or a key.

Live mode defaults to `https://api.x.ai/v1` and `grok-3-mini`. Enter an API base URL, model, and key to stream from that provider's `/chat/completions` endpoint. The key stays in page memory and travels only in the request to the chosen endpoint. The page uses no analytics, proxy, persistent storage, or remote fonts. Browser access requires the provider to allow cross-origin requests. Captures stop at 1 MiB and can be replayed after disconnecting.

The benchmark measures 48 independent documents in 64-byte feeds. Throughput includes parser creation and finalization. The p95 measures individual feed calls. Results depend on engine, machine, and timer resolution.

## Build and deployment

`npm run build` compiles `src/` to the checked-in `dist/` modules and declarations. The streaming scanner resumes at the last stable token. Each returned snapshot still materializes the visible value and path list, so repeatedly requesting large snapshots has a cumulative cost. For very large documents, batch small incoming chunks before feeding them.

The Pages workflow tests the package and deploys only `index.html`, `assets/`, and `dist/`. Select GitHub Actions as the Pages source when deploying. Relative asset paths support a project site at `/json-stream-peek/`.

MIT licensed. See [LICENSE](LICENSE).
