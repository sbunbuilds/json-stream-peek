import { createJsonStreamParser } from "../dist/index.js";

export function benchmark(rounds = 48) {
  const document = {
    observations: Array.from({ length: 112 }, (_, i) => ({
      index: i,
      band: "X",
      samples: [2, 3, 5],
    })),
  };
  const bytes = new TextEncoder().encode(JSON.stringify(document));
  const times = [];
  const start = performance.now();
  for (let round = 0; round < rounds; round++) {
    const parser = createJsonStreamParser();
    for (let offset = 0; offset < bytes.length; offset += 64) {
      const before = performance.now();
      parser.feed(bytes.subarray(offset, offset + 64));
      times.push(performance.now() - before);
    }
    parser.finish();
  }
  const elapsed = performance.now() - start;
  times.sort((a, b) => a - b);
  return {
    mibPerSecond: (bytes.length * rounds) / 1048576 / (elapsed / 1000),
    p95Ms: times[Math.ceil(times.length * 0.95) - 1],
    chunks: times.length,
  };
}
