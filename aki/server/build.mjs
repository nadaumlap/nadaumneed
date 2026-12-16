// 프롬프트 원문 두 개를 Edge Function 코드에 그대로 넣어 한 파일로 만든다.
// 실행: node aki/server/build.mjs   →  aki/server/dist/aki-function.ts
// 만들어진 파일 전체를 Supabase → Edge Functions → aki 편집 화면에 붙여 넣는다.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), "utf8");
let src = read("function/index.ts");
for (const [mark, file] of [["__CONVERSATION_PROMPT__", "prompts/conversation.txt"], ["__CARD_PROMPT__", "prompts/card.txt"]]) {
  const needle = `"${mark}"`;
  if (!src.includes(needle)) throw new Error(mark + " 자리를 찾지 못했습니다.");
  src = src.replace(needle, () => JSON.stringify(read(file)));
}
mkdirSync(join(here, "dist"), { recursive: true });
writeFileSync(join(here, "dist", "aki-function.ts"),
  "// 자동으로 만든 파일입니다. 고칠 때는 function/index.ts 와 prompts/*.txt 를 고친 뒤 build.mjs 를 다시 실행하세요.\n" + src);
console.log("dist/aki-function.ts 를 만들었습니다.");
