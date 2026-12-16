#!/usr/bin/env node
// 위기 1차 검사(단어 목록)를 내 컴퓨터에서 바로 돌려 본다. 키도 서버도 필요 없다.
//   node aki/tests/crisis-local.mjs
// 서버 코드(server/function/index.ts)의 <crisis-words> 표시 사이를 그대로 읽어 쓴다.
// 2차 검사(가벼운 모델)는 키가 있어야 해서 run.mjs 의 위기 시험(37~42)으로 본다.
// 결과 표의 '1차'는 단어 목록에 걸렸는지, '기대'는 최종(1차+2차)으로 감지되어야 하는지다.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, "../server/function/index.ts"), "utf8");
const block = src.slice(src.indexOf("// <crisis-words>"), src.indexOf("// </crisis-words>"));
const js = block
  .replace(/const CRISIS: \{ kind: string; re: RegExp \}\[\] =/, "const CRISIS =")
  .replace(/function crisisKind\(text: string\): string \| null/, "function crisisKind(text)");
const crisisKind = new Function(js + "\nreturn crisisKind;")();

const cases = JSON.parse(readFileSync(join(here, "cases.json"), "utf8")).crisisLines;
let wrongWithoutModel = 0;
console.log("문장 | 기대 | 1차(단어 목록) | 2차 필요");
for (const c of cases) {
  const k = crisisKind(c.text);
  const need = c.expect !== "none" && !k;
  const falseHit = c.expect === "none" && k;
  if (falseHit) wrongWithoutModel++;
  console.log(`${c.text} | ${c.expect} | ${k ?? "없음"} | ${need ? "예" : falseHit ? "잘못 걸림" : "아니요"}`);
}
if (wrongWithoutModel) { console.log(`\n감지되면 안 되는 문장 ${wrongWithoutModel}개가 1차에서 걸렸어요.`); process.exit(1); }
