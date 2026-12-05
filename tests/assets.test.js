import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { fixtures } from "../assets/fixtures.js";
import { parsePartialJson } from "../dist/index.js";
const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
test("static entry references relative existing assets", async () => {
  for (const [, url] of (await read("index.html")).matchAll(
    /(?:src|href)="([^"]+)"/g,
  )) {
    assert.ok(url.startsWith("./"));
    await access(new URL("../" + url, import.meta.url));
  }
});
test("every UI lookup matches a unique element", async () => {
  const html = await read("index.html");
  for (const [, id] of (await read("assets/app.js")).matchAll(
    /\$\("([^"]+)"\)/g,
  ))
    assert.equal(html.split('id="' + id + '"').length, 2, id);
});
test("public declarations shipped", async () =>
  assert.match(await read("dist/index.d.ts"), /PeekResult<T>/));
test("Pages workflow deploys selected public files", async () =>
  assert.match(
    await read(".github/workflows/pages.yml"),
    /actions\/deploy-pages/,
  ));
test("all five presets available", () => assert.equal(fixtures.length, 5));
for (const fixture of fixtures.slice(1))
  test("fixture: " + fixture.name, () => {
    const r = parsePartialJson(fixture.wire);
    assert.ok(r.value);
    assert.equal(r.complete, fixture.name !== "Network drop");
  });
