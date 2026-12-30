// check-asset-versions.mjs 자체를 확인한다: 저장소는 통과하고, 일부러 어긋낸 사본은 실패해야 한다.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkAssetVersions } from "../check-asset-versions.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function copyWith(edit) {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), "sound-draw-assets-"));
  for (const name of fs.readdirSync(ROOT)) {
    const source = path.join(ROOT, name);
    if (!fs.statSync(source).isFile() || !/\.(html|js|css|json|svg)$/.test(name)) continue;
    fs.writeFileSync(path.join(target, name), edit(name, fs.readFileSync(source, "utf8")));
  }
  return target;
}

test("저장소의 index.html·CSS·sw.js 버전이 일치한다", () => {
  assert.deepEqual(checkAssetVersions(ROOT).problems, []);
});

test("index.html의 ?v= 하나가 어긋나면 실패한다(issue #6과 같은 실수)", () => {
  const root = copyWith((name, text) => name === "index.html" ? text.replace(/practice-mode\.js\?v=\d+/, "practice-mode.js?v=29") : text);
  try {
    const { problems } = checkAssetVersions(root);
    assert.ok(problems.some(problem => problem.includes("./practice-mode.js?v=29")), problems.join("\n"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("CSS @import 버전과 ASSETS의 없는 파일도 잡는다", () => {
  const root = copyWith((name, text) => {
    if (name === "ranking.css") return text.replace(/design\.css\?v=\d+/, "design.css?v=1");
    if (name === "sw.js") return text.replace('"./icon.svg"', '"./icon.svg",\n  "./missing.js?v=1"');
    return text;
  });
  try {
    const { problems } = checkAssetVersions(root);
    assert.ok(problems.some(problem => problem.includes("./design.css?v=1")), problems.join("\n"));
    assert.ok(problems.some(problem => problem.includes("./missing.js?v=1") && problem.includes("파일이 없음")), problems.join("\n"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
