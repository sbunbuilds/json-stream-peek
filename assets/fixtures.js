const target = {
  station: "North Ridge",
  instrument: "radio telescope",
  observation: { band: "X-band", frequencyGHz: 8.4, target: "Europa" },
  samples: [0.82, 0.91, 0.87],
  verified: true,
};
export const grokJson = JSON.stringify(target, null, 2);
const frame = (delta) =>
  "data: " + JSON.stringify({ choices: [{ index: 0, delta }] }) + "\n\n";
const grokWire =
  grokJson
    .match(/[\s\S]{1,14}/g)
    .map((args, i) =>
      frame({
        tool_calls: [
          {
            index: 0,
            ...(i === 0 ? { id: "call_01", type: "function" } : {}),
            function: {
              ...(i === 0 ? { name: "log_observation" } : {}),
              arguments: args,
            },
          },
        ],
      }),
    )
    .join("") + "data: [DONE]\n\n";

export const fixtures = [
  { name: "Grok tool call", protocol: "SSE", wire: grokWire },
  {
    name: "Fenced report",
    protocol: "Text",
    wire:
      "Here is the observation report.\n\x60\x60\x60json\n" +
      JSON.stringify(
        {
          report: {
            title: "Night survey",
            findings: ["Clear sky", "Steady signal"],
          },
        },
        null,
        2,
      ) +
      "\n\x60\x60\x60",
  },
  {
    name: "Unicode boundaries",
    protocol: "JSON",
    wire: '{"launch":"\\uD83D\\uDE80","message":"He said \\"go\\"","signal":"🚀"}',
  },
  {
    name: "Nested dashboard",
    protocol: "JSON",
    wire: JSON.stringify(
      {
        dashboard: {
          panels: [
            {
              table: {
                columns: ["time", "level"],
                rows: [
                  [0, 8],
                  [1, 11],
                  [2, 9],
                ],
              },
            },
          ],
        },
      },
      null,
      2,
    ),
  },
  {
    name: "Network drop",
    protocol: "JSON",
    wire: '{\n  "market": "spot",\n  "price": 19.',
  },
];

export function packets(bytes, mode) {
  const bursts = [9, 24, 7, 38, 11, 19, 32, 5];
  const ends = [0];
  while (ends.at(-1) < bytes.length) {
    const width = Number(mode) || bursts[(ends.length - 1) % bursts.length];
    ends.push(Math.min(bytes.length, ends.at(-1) + width));
  }
  return ends;
}
