# 아키 서버 설정 (Supabase)

아키 화면(`/aki/`)은 GitHub Pages에 그대로 올라가지만, AI와 대화하는 부분은 Supabase의 Edge Function 하나(`aki`)가 맡습니다. Gemini 키와 비밀값은 이 기능의 비밀값(Secrets)에만 넣고, 화면 코드와 저장소에는 넣지 않습니다.

리포트가 쓰는 같은 Supabase 프로젝트를 씁니다. 리포트의 `profiles` 표와 로그인은 건드리지 않습니다.

아래 순서대로 한 단계씩 합니다. 각 단계가 끝나면 다음 단계로 넘어갑니다.

## 1단계. 익명 로그인 켜기

1. Supabase 대시보드에서 리포트가 쓰는 프로젝트를 엽니다.
2. 왼쪽 Authentication → Sign In / Providers로 갑니다.
3. "Allow anonymous sign-ins"를 켜고 저장합니다.
4. Authentication → Rate Limits로 가서 익명 로그인 한도(Anonymous users)가 시간당 30 이하인지 봅니다. 더 높으면 30으로 낮춥니다.

아키는 회원가입 없이 쓰도록, 첫 화면에서 만 19세 이상 확인을 마치면 익명 계정을 만듭니다. 리포트의 이메일 로그인은 그대로입니다.

## 2단계. 사람 확인(Cloudflare Turnstile) 키 받기

프로그램이 아키를 마구 부르지 못하게 막는 단계입니다. Turnstile은 무료입니다.

1. https://dash.cloudflare.com 에 로그인합니다. 계정이 없으면 무료로 만듭니다.
2. 왼쪽 메뉴에서 Turnstile을 엽니다.
3. "Add widget"(위젯 추가)을 누릅니다.
4. Widget name에 `aki`를 적습니다.
5. Hostname(도메인)에 `nadaumlap.github.io`를 넣습니다.
6. Widget Mode는 "Managed"(관리형)를 고릅니다.
7. 만들기를 누르면 두 개의 키가 나옵니다.
   - Site Key(사이트 키): 공개용입니다. 화면 코드에 넣어도 됩니다.
   - Secret Key(비밀 키): 저장소나 화면 코드에 넣지 않습니다. 5단계에서 Supabase 기능 비밀값에만 넣습니다.

주의: Supabase의 Authentication → Attack Protection에 있는 "Captcha protection"은 켜지 않습니다. 그것을 켜면 같은 프로젝트의 리포트 이메일 로그인도 사람 확인을 요구해 리포트 로그인이 막힙니다. 아키는 사람 확인을 아키 기능 안에서 따로 검사합니다.

## 3단계. 화면에 사이트 키 넣기

1. 저장소의 `aki/js/config.js`를 엽니다.
2. `turnstileSiteKey: ''`의 따옴표 안에 2단계의 Site Key를 넣습니다.
3. 저장하고 합치기 요청으로 올립니다.

Secret Key는 이 파일에 넣지 않습니다. 사이트 키가 비어 있으면 첫 화면에서 "사람 확인 설정이 아직 끝나지 않았어요."가 나오고 대화를 시작할 수 없습니다.

## 4단계. 표 만들기

1. Supabase 대시보드 → SQL Editor를 엽니다.
2. `setup.sql` 전체를 붙여 넣고 Run을 누릅니다. 여러 번 실행해도 됩니다.

만들어지는 표: `chat_sessions`, `aki_messages`, `aki_cards`, `aki_profile`, `aki_usage`, `aki_format_log`
모든 표에 보안 규칙(RLS)이 켜져 있어 본인 기록만 보입니다. 이번에 하루 사용 횟수 함수(`aki_bump_usage`)가 사람별 횟수와 전체 합계를 함께 돌려주도록 바뀌었으니, 이미 한 번 실행했어도 다시 실행합니다.

## 5단계. 기능 비밀값 넣기

1. Google AI Studio에서 API 키를 받습니다. 시험 기간에는 무료 키를 쓰고, 지어낸 시험 대화에만 씁니다.
2. 시험용 비밀 문자열을 하나 만듭니다. 길고 예측할 수 없는 문자열이면 됩니다(예: 비밀번호 관리 앱에서 40자 이상 무작위로 생성).
3. Supabase 대시보드 → Edge Functions → Secrets에 아래를 넣습니다.

| 이름 | 필요 | 설명 |
|---|---|---|
| `GEMINI_API_KEY` | 꼭 | Google AI Studio 키 |
| `TURNSTILE_SECRET_KEY` | 꼭 | 2단계의 Turnstile Secret Key. 없으면 사람 확인을 못 해 대화를 받지 않음 |
| `AKI_GLOBAL_DAILY_LIMIT` | 꼭 | 모든 이용자를 합친 하루 말 수 한도. 넣지 않으면 300 |
| `AKI_TEST_KEY` | 시험할 때 | 2번에서 만든 시험용 비밀 문자열. 시험 대화용 계정을 만드는 데만 씀 |
| `GEMINI_MODEL` | 선택 | 대화 모델. 기본 `gemini-2.5-flash` |
| `AKI_SAFETY_MODEL` | 선택 | 위기 2차 검사 모델. 기본 `gemini-2.5-flash-lite`. 안 되면 대화 모델로 검사 |
| `AKI_DAILY_LIMIT` | 선택 | 한 사람이 하루에 보낼 수 있는 말 수. 기본 80 |
| `AKI_ALLOWED_ORIGINS` | 선택 | 쉼표로 구분. 기본 `https://nadaumlap.github.io` |

`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`는 Supabase가 자동으로 넣어 줍니다. service_role 키를 다른 곳에 옮겨 적지 않습니다.

`AKI_TEST_KEY`를 넣지 않으면 시험용 계정 만들기는 꺼진 채로 있습니다. 시험이 끝나 쓰지 않을 때는 지워 두어도 됩니다.

## 6단계. 기능 올리기

1. Edge Functions → Deploy a new function → Via Editor를 고릅니다(이미 있으면 `aki`를 열어 코드를 바꿉니다).
2. 이름은 `aki`로 합니다.
3. `dist/aki-function.ts` 전체를 붙여 넣고 Deploy를 누릅니다.
4. 기능 설정에서 "Verify JWT with legacy secret"(또는 Enforce JWT verification)이 켜져 있으면 끕니다. 기능 안에서 로그인 토큰을 직접 확인하므로 꺼도 로그인 없는 요청은 받지 않습니다. 켜 둔 채로 대화가 "401 Invalid JWT"로 막히는 경우가 있어서입니다.

프롬프트(`prompts/*.txt`)나 `function/index.ts`를 고쳤다면 이 폴더에서 `node build.mjs`를 실행해 `dist/aki-function.ts`를 다시 만든 뒤 다시 붙여 넣습니다.

## 7단계. 시험 대화 돌리기 (GitHub Actions 버튼)

1. GitHub 저장소 → Settings → Secrets and variables → Actions로 갑니다.
2. "New repository secret"으로 `AKI_TEST_KEY`를 넣습니다. 값은 5단계 2번과 같은 문자열입니다. `SUPABASE_URL`, `SUPABASE_KEY`는 이미 들어 있으니 그대로 둡니다.
3. 저장소 → Actions → 왼쪽 "아키 시험 대화"를 고릅니다.
4. "Run workflow"를 누릅니다. 몇 개만 돌리려면 칸에 `37,38,39`처럼 번호를 적고, 비워 두면 42개를 모두 돌립니다.
5. 끝나면 그 실행 화면 아래 Artifacts의 `aki-test-results`를 받아 `results/<시각>.md`를 엽니다.
6. 결과를 `../tests/score-sheet.md`로 채점합니다.

이 버튼은 시험 설정 파일(`.github/workflows/aki-tests.yml`)이 `main`에 합쳐진 뒤에 보입니다. 시험은 대화마다 시험용 계정을 만들고 끝나면 지웁니다. 시험 계정은 사람 확인 없이 대화할 수 있지만, 하루 한도에는 함께 세어집니다. 42개를 돌릴 날은 `AKI_GLOBAL_DAILY_LIMIT`를 넉넉히(예: 600) 올려 두었다가 되돌립니다.

## 8단계. 화면에서 확인

`main`에 합친 뒤 `https://nadaumlap.github.io/nadaumneed/aki/`를 엽니다.
화면은 리포트 페이지(`../report/`)에 들어 있는 Supabase 주소와 공개용 키를 읽어 씁니다. 다른 곳에 올릴 때만 `js/config.js`에 주소와 공개용(publishable) 키를 넣습니다.

## 지키는 것

- `/aki/`는 사이트 메뉴와 다움이 앱에 연결하지 않습니다. 유료 AI 키로 바꾸기 전까지 그대로 둡니다.
- 화면 위 "시험용입니다" 안내는 지우지 않습니다.
- 무료 Gemini 키는 지어낸 시험 대화에만 씁니다. 실제 이용자를 받기 전에 결제 계정을 연결한 유료 등급으로 바꿉니다.
- Turnstile Secret Key, `AKI_TEST_KEY`, service_role 키는 저장소와 화면 코드에 넣지 않습니다.
