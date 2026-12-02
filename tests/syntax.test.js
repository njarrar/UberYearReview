import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "app", "src");
const walk = dir => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);

test("every browser module parses, including the ones the other tests never import", () => {
  for (const file of walk(root).filter(f => f.endsWith(".js"))) {
    const res = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
    assert.equal(res.status, 0, `${path.relative(root, file)}: ${res.stderr}`);
  }
});
