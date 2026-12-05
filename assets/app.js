import { createJsonStreamParser, extractSseContent } from "../dist/index.js";
import { fixtures, packets } from "./fixtures.js";
import { benchmark } from "./benchmark.js";

const $ = (id) => document.getElementById(id);
const encoder = new TextEncoder();
let captures = [...fixtures],
  chunks = [],
  ends = [],
  at = 0,
  timer,
  controller;
let parser, wireDecoder, sse, payload, result, kind;
const selected = () => captures[Number($("source").value)];
for (const [i, f] of fixtures.entries()) $("source").add(new Option(f.name, i));
function rewind() {
  parser = createJsonStreamParser();
  wireDecoder = new TextDecoder();
  sse = {};
  payload = "";
  kind = null;
  result = parser.peek();
  at = 0;
}
function advance() {
  const bytes = chunks[at++];
  const wire = wireDecoder.decode(bytes, { stream: true });
  if (selected().protocol === "SSE") {
    for (const delta of extractSseContent(wire, sse).deltas) {
      if (delta.choice !== 0 || (delta.toolIndex ?? 0) !== 0 || !delta.text)
        continue;
      kind ??= delta.kind;
      if (delta.kind === kind) {
        payload += delta.text;
        result = parser.feed(delta.text);
      }
    }
  } else {
    payload += wire;
    result = parser.feed(bytes);
  }
}
function stop() {
  clearInterval(timer);
  timer = undefined;
  $("play").textContent = "Play";
}
function seek(index) {
  if (index < at) rewind();
  while (at < index && at < chunks.length) advance();
  render();
}
function load(fraction = 0.43) {
  stop();
  const f = selected();
  $("dropLabel").hidden = f !== fixtures[4];
  const wire =
    f === fixtures[4] && $("drop").value === "key"
      ? f.wire.replace('"price": 19.', '"pri')
      : f.wire;
  const bytes = f.bytes ?? encoder.encode(wire);
  ends = packets(bytes, $("size").value);
  chunks = ends.slice(1).map((end, i) => bytes.subarray(ends[i], end));
  rewind();
  seek(Math.round(chunks.length * fraction));
}
function draw() {
  const canvas = $("trace"),
    width = canvas.clientWidth,
    height = canvas.clientHeight;
  const scale = devicePixelRatio || 1;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  const styles = getComputedStyle(document.documentElement);
  const color = (key) => styles.getPropertyValue("--" + key).trim();
  const start = Math.max(0, Math.min(at - 12, chunks.length - 24));
  const end = Math.min(chunks.length, start + 24);
  const left = ends[start] ?? 0,
    right = ends[end] ?? 0;
  const x = (offset) =>
    ((offset - left) / Math.max(1, right - left)) * (width - 2) + 1;
  function line(x1, y1, x2, y2, stroke) {
    ctx.strokeStyle = stroke;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  for (let y = 4; y < height; y += 20) line(0, y, width, y, color("line"));
  for (let i = start; i < end; i++) {
    const chunk = chunks[i],
      received = i < at;
    line(x(ends[i]), 0, x(ends[i]), height, color("line"));
    ctx.fillStyle = color(i === at - 1 ? "amber" : received ? "mint" : "line");
    ctx.fillRect(
      x(ends[i]) + 1,
      height - 10,
      Math.max(1, x(ends[i + 1]) - x(ends[i]) - 2),
      7,
    );
    ctx.strokeStyle = color(received ? "mint" : "muted");
    ctx.globalAlpha = received ? 1 : 0.45;
    ctx.beginPath();
    for (let j = 0; j < chunk.length; j++) {
      const px = x(ends[i] + j),
        y = height - 19 - (chunk[j] / 255) * (height - 26);
      if (!j) ctx.moveTo(px, y);
      else ctx.lineTo(px, y);
      ctx.lineTo(x(ends[i] + j + 1), y);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  line(x(ends[at]), 0, x(ends[at]), height, color("amber"));
  $("axis").replaceChildren(
    ...[left + " B", "Byte offset", right + " B"].map((t) => {
      const span = document.createElement("span");
      span.textContent = t;
      return span;
    }),
  );
}
function tree() {
  const root = $("tree"),
    closed = new Set(result.closedPaths);
  root.replaceChildren();
  function visit(value, path, name, depth) {
    const row = document.createElement("div");
    const active = path === result.activePath,
      locked = closed.has(path);
    row.className = "row " + (active ? "flight" : locked ? "locked" : "");
    row.style.setProperty("--depth", depth);
    const key = document.createElement("span");
    key.className = "key";
    key.textContent = name === null ? "" : name + ": ";
    const nested = value !== null && typeof value === "object";
    row.append(
      key,
      nested ? (Array.isArray(value) ? "[ ]" : "{ }") : JSON.stringify(value),
    );
    if (active) row.append(" <");
    else if (locked) row.title = "Committed";
    root.append(row);
    if (nested)
      for (const [k, v] of Object.entries(value)) {
        visit(
          v,
          path + "/" + k.replaceAll("~", "~0").replaceAll("/", "~1"),
          k,
          depth + 1,
        );
      }
  }
  if (result.value !== undefined) visit(result.value, "", null, 0);
  else root.textContent = "Waiting for a JSON value.";
}
function render() {
  $("position").max = chunks.length;
  $("position").value = at;
  $("position").setAttribute(
    "aria-valuetext",
    "Chunk " + at + " of " + chunks.length,
  );
  $("count").textContent = String(at).padStart(2, "0");
  $("extent").textContent = "of " + chunks.length + " chunks";
  $("prev").disabled = !at || !!controller;
  $("next").disabled = at === chunks.length || !!controller;
  $("bytes").textContent = ends[at] + " B on wire";
  $("status").textContent = result.complete ? "Complete" : "Partial";
  $("path").textContent =
    result.activePath === "" ? "(root)" : (result.activePath ?? "None");
  const mark = document.createElement("mark");
  mark.textContent = result.repairedSuffix;
  const retained = result.retainedPrefix,
    start = payload.indexOf(retained);
  const tail = start < 0 ? payload.length : start + retained.length;
  const held = document.createElement("del");
  held.textContent = payload.slice(tail);
  held.title = "Held outside the preview";
  if (result.repairedSuffix && tail < payload.length) {
    $("raw").replaceChildren(
      document.createTextNode(payload.slice(0, tail)),
      held,
      mark,
    );
  } else
    $("raw").replaceChildren(
      document.createTextNode(payload || "Waiting for payload."),
      mark,
    );
  if (
    result.repairedSuffix &&
    !payload.trimEnd().endsWith(result.retainedPrefix)
  ) {
    mark.title = "Applied after retaining: " + result.retainedPrefix;
  }
  $("raw").scrollTop = $("raw").scrollHeight;
  const bytes = chunks[at - 1];
  $("packet").textContent = bytes
    ? "Bytes [" +
      ends[at - 1] +
      ", " +
      ends[at] +
      ")\n" +
      Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(" ")
    : "No packet selected.";
  tree();
  draw();
}
$("prev").onclick = () => {
  stop();
  seek(at - 1);
};
$("next").onclick = () => {
  stop();
  seek(at + 1);
};
$("play").onclick = () => {
  if (timer) return stop();
  if (at === chunks.length) seek(0);
  $("play").textContent = "Pause";
  timer = setInterval(() => {
    seek(at + 1);
    if (at === chunks.length) stop();
  }, 100);
};
$("position").oninput = (e) => {
  stop();
  seek(Number(e.target.value));
};
$("source").onchange = () => load();
$("drop").onchange = () => load(1);
$("size").onchange = () => load(at / (chunks.length || 1));
$("theme").onclick = () => {
  const light = document.documentElement.classList.toggle("light");
  $("theme").textContent = light ? "Dark theme" : "Light theme";
  draw();
};
$("bench").onclick = async () => {
  $("bench").disabled = true;
  $("score").textContent = "Measuring...";
  await new Promise((resolve) => setTimeout(resolve, 20));
  try {
    const b = benchmark();
    const latency = b.p95Ms
      ? b.p95Ms.toFixed(3) + " ms"
      : "below timer resolution";
    $("score").textContent =
      b.mibPerSecond.toFixed(2) +
      " MiB/s   |   p95 " +
      latency +
      "   |   " +
      b.chunks +
      " chunks";
  } finally {
    $("bench").disabled = false;
  }
};
$("liveOpen").onclick = () =>
  controller ? controller.abort() : $("live").showModal();
$("close").onclick = () => $("live").close();
$("live").onclose = () => {
  $("key").value = "";
};
$("liveForm").onsubmit = async (event) => {
  event.preventDefault();
  const endpoint = new URL($("endpoint").value);
  if (
    endpoint.protocol !== "https:" &&
    !(
      endpoint.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname)
    )
  ) {
    $("endpoint").setCustomValidity("Use HTTPS or a local endpoint.");
    $("endpoint").reportValidity();
    return;
  }
  endpoint.pathname =
    endpoint.pathname.replace(/\/$/, "") + "/chat/completions";
  const key = $("key").value;
  $("live").close();
  stop();
  controller = new AbortController();
  $("liveOpen").textContent = "Stop live stream";
  const controls = [
    "source",
    "size",
    "drop",
    "prev",
    "next",
    "play",
    "position",
  ];
  for (const id of controls) $(id).disabled = true;
  $("liveStatus").textContent = "Connecting to " + endpoint.host + "...";
  let captured = false;
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      signal: controller.signal,
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: $("model").value,
        stream: true,
        messages: [
          {
            role: "user",
            content:
              "Return only JSON describing a radio telescope observation with three samples.",
          },
        ],
      }),
    });
    if (!response.ok || !response.body)
      throw new Error("Endpoint returned HTTP " + response.status);
    captures[fixtures.length] = { name: "Live capture", protocol: "SSE" };
    if (!$("source").options[fixtures.length])
      $("source").add(new Option("Live capture", fixtures.length));
    $("source").value = fixtures.length;
    chunks = [];
    ends = [0];
    rewind();
    captured = true;
    render();
    $("liveStatus").textContent = "Receiving from " + endpoint.host;
    const reader = response.body.getReader();
    try {
      while (!sse.done) {
        const { value, done } = await reader.read();
        if (done) break;
        if (ends.at(-1) + value.length > 1024 * 1024)
          throw new Error("Capture reached the 1 MiB limit");
        chunks.push(value);
        ends.push(ends.at(-1) + value.length);
        advance();
        render();
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    $("liveStatus").textContent = sse.done
      ? "Live capture complete."
      : "Connection closed before [DONE].";
  } catch (error) {
    $("liveStatus").textContent = controller.signal.aborted
      ? "Live stream stopped."
      : "Stream failed: " + error.message;
  } finally {
    if (captured) {
      const bytes = new Uint8Array(ends.at(-1));
      chunks.forEach((chunk, i) => bytes.set(chunk, ends[i]));
      selected().bytes = bytes;
    }
    controller = undefined;
    for (const id of controls) $(id).disabled = false;
    $("liveOpen").textContent = "Connect live stream";
    render();
  }
};
$("endpoint").oninput = () => $("endpoint").setCustomValidity("");
load();
new ResizeObserver(draw).observe($("trace"));
