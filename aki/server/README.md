# 아키 서버 설정 (Supabase)

아키 화면(`/aki/`)은 GitHub Pages에 그대로 올라가지만, AI와 대화하는 부분은 Supabase의 Edge Function 하나(`aki`)가 맡습니다. Gemini 키는 이 기능의 비밀값에만 넣고, 화면 코드와 저장소에는 넣지 않습니다.

리포트가 쓰는 같은 Supabase 프로젝트를 씁니다. 리포트의 `profiles` 표와 로그인은 건드리지 않습니다.

## 1단계. 익명 로그인 켜기

Supabase 대시보드 → Authentication → Sign In / Providers → "Allow anonymous sign-ins"를 켭니다.
아키는 회원가입 없이 바로 쓰도록, 화면을 열면 익명 계정을 만듭니다. 리포트의 이메일 로그인은 그대로입니다.

## 2단계. 표 만들기

SQL Editor에서 `setup.sql` 전체를 붙여 넣고 Run을 누릅니다. 여러 번 실행해도 됩니다.

만들어지는 표: `chat_sessions`, `aki_messages`, `aki_cards`, `aki_profile`, `aki_usage`, `aki_format_log`
모든 표에 보안 규칙(RLS)이 켜져 있어 본인 기록만 보입니다.

## 3단계. Gemini 키 넣기

1. Google AI Studio에서 API 키를 받습니다. 시험 기간에는 무료 키를 쓰고, 지어낸 시험 대화에만 씁니다.
2. Supabase 대시보드 → Edge Functions → Secrets에 아래를 넣습니다.

| 이름 | 필요 | 설명 |
|---|---|---|
| `GEMINI_API_KEY` | 꼭 | Google AI Studio 키 |
| `GEMINI_MODEL` | 선택 | 기본 `gemini-2.5-flash` |
| `AKI_DAILY_LIMIT` | 선택 | 한 사람이 하루에 보낼 수 있는 말 수. 기본 80 |
| `AKI_ALLOWED_ORIGINS` | 선택 | 쉼표로 구분. 기본 `https://nadaumlap.github.io` |

`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`는 Supabase가 자동으로 넣어 줍니다. service_role 키를 다른 곳에 옮겨 적지 않습니다.

## 4단계. 기능 올리기

1. Edge Functions → Deploy a new function → Via Editor를 고릅니다.
2. 이름은 `aki`로 합니다.
3. `dist/aki-function.ts` 전체를 붙여 넣고 Deploy를 누릅니다.
4. 기능 설정에서 "Verify JWT with legacy secret"(또는 Enforce JWT verification)이 켜져 있으면 끕니다. 기능 안에서 로그인 토큰을 직접 확인하므로 꺼도 로그인 없는 요청은 받지 않습니다. 켜 둔 채로 대화가 "401 Invalid JWT"로 막히는 경우가 있어서입니다.

프롬프트(`prompts/*.txt`)나 `function/index.ts`를 고쳤다면 이 폴더에서 `node build.mjs`를 실행해 `dist/aki-function.ts`를 다시 만든 뒤 다시 붙여 넣습니다.

## 5단계. 화면에서 확인

`main`에 합친 뒤 `https://nadaumlap.github.io/nadaumneed/aki/`를 엽니다.
화면은 리포트 페이지(`../report/`)에 들어 있는 Supabase 주소와 공개용 키를 읽어 씁니다. 따로 키를 넣을 필요가 없습니다. 다른 곳에 올릴 때만 `js/config.js`에 주소와 공개용(publishable) 키를 넣습니다.

## 시험 돌리기

`../tests/run.mjs` 맨 위 설명을 봅니다. 결과를 `../tests/score-sheet.md`로 채점합니다.

## 지키는 것

- `/aki/`는 사이트 메뉴와 다움이 앱에 연결하지 않습니다. 유료 AI 키로 바꾸기 전까지 그대로 둡니다.
- 화면 위 "시험용입니다" 안내는 지우지 않습니다.
- 무료 Gemini 키는 지어낸 시험 대화에만 씁니다.
