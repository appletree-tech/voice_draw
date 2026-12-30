#!/usr/bin/env node
// 캐시 버전 일치 검사(의존성 없음). 사용법: node tests/check-asset-versions.mjs [저장소 루트]
//
// index.html의 <script src>, <link href>와 CSS의 @import가 요청하는 주소(?v= 포함)가
// sw.js ASSETS에 똑같이 들어 있는지, 반대로 ASSETS의 주소를 실제로 누가 요청하는지,
// 파일이 모두 있는지 확인한다. 하나라도 어긋나면 이유를 출력하고 exit 1로 끝난다.
// (버전 하나가 어긋나면 첫 방문 직후 오프라인에서 앱이 깨졌다: issue #6)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const VERSIONED = /\.(js|css|json)$/;

function normalize(url) {
  return "./" + url.replace(/^\.\//, "");
}

function fileOf(url) {
  return url.replace(/^\.\//, "").split(/[?#]/)[0];
}

export function checkAssetVersions(root) {
  const read = name => fs.readFileSync(path.join(root, name), "utf8");
  const problems = [];
  const requested = new Map();
  const request = (url, where) => {
    if (/^(?:[a-z]+:)?\/\//i.test(url) || url.startsWith("data:")) return;
    requested.set(normalize(url), where);
  };

  const html = read("index.html");
  for (const match of html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)\s*=\s*"([^"]+)"/g)) {
    request(match[1], "index.html");
  }
  for (const name of fs.readdirSync(root).filter(file => file.endsWith(".css"))) {
    for (const match of read(name).matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?/g)) {
      request(match[1], name);
    }
  }

  const sw = read("sw.js");
  const cache = sw.match(/const CACHE\s*=\s*["']([^"']+)["']/)?.[1];
  const block = sw.match(/const ASSETS\s*=\s*\[([\s\S]*?)\]/);
  if (!cache) problems.push("sw.js: CACHE 이름을 찾지 못함");
  if (!block) {
    problems.push("sw.js: ASSETS 목록을 찾지 못함");
    return { cache, requested: requested.size, precached: 0, problems };
  }
  const assets = [...block[1].matchAll(/["']([^"']+)["']/g)].map(match => normalize(match[1]));

  for (const [url, where] of requested) {
    if (!fs.existsSync(path.join(root, fileOf(url)))) problems.push(`${where}: ${url} 파일이 없음`);
    if (VERSIONED.test(fileOf(url)) && !/[?&]v=[^&]+/.test(url)) problems.push(`${where}: ${url} 주소에 ?v= 버전이 없음`);
    if (!assets.includes(url)) problems.push(`${where}: ${url} 요청, sw.js ASSETS에 같은 주소가 없음`);
  }
  for (const url of assets) {
    if (url === "./" || url === "./index.html") continue;
    if (!fs.existsSync(path.join(root, fileOf(url)))) problems.push(`sw.js ASSETS: ${url} 파일이 없음`);
    if (!requested.has(url)) problems.push(`sw.js ASSETS: ${url} 사전 캐시, 이 주소를 그대로 요청하는 곳이 없음(버전 어긋남)`);
  }
  for (const required of ["./", "./index.html"]) {
    if (!assets.includes(required)) problems.push(`sw.js ASSETS: ${required} 항목이 없음`);
  }
  return { cache, requested: requested.size, precached: assets.length, problems };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
  const result = checkAssetVersions(root);
  console.log(`CACHE=${result.cache} 요청 ${result.requested}개, 사전 캐시 ${result.precached}개`);
  if (result.problems.length) {
    for (const problem of result.problems) console.log(`FAIL ${problem}`);
    process.exit(1);
  }
  console.log("OK 자산 버전 일치");
}
