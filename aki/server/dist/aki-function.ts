// 자동으로 만든 파일입니다. 고칠 때는 function/index.ts 와 prompts/*.txt 를 고친 뒤 build.mjs 를 다시 실행하세요.
// 아키(AKI) 대화 앱 · Supabase Edge Function "aki"
//
// 이 파일은 원본이다. 프롬프트 두 개(prompts/*.txt)는 build.mjs 가 아래 자리표시에 그대로 넣어
// dist/aki-function.ts 한 파일로 만든다. Supabase 화면에는 dist 파일을 붙여 넣는다.
//
// 하는 일
//  - 로그인 토큰을 확인한 요청만 받는다(익명 로그인 포함).
//  - 대화 단계는 서버가 정한다. 모델이 쓴 <<단계 N>> 은 참고만 한다.
//  - 이용자의 말을 모델에 보내기 전에 위기 신호를 먼저 살핀다.
//    1차: 단어 목록(아래 CRISIS). 2차: 목록에 걸리지 않은 말은 가벼운 모델로 한 번 더 본다.
//  - 만 19세 이상 확인(설정 age19_at)이 없는 계정의 대화는 받지 않는다.
//  - 사람 확인(Cloudflare Turnstile)을 통과한 계정(app_metadata.aki_human_at)의 대화만 받는다.
//    Supabase 로그인 전체의 사람 확인은 켜지 않는다. 켜면 리포트의 이메일 로그인도 막히기 때문이다.
//  - 모든 이용자를 합친 하루 한도를 넘으면 새 대화를 받지 않는다(위기 신호가 있는 말은 예외).
//  - 답의 형식(질문 수·문장 수·이모지·목록 기호·'이용자:' 줄)을 검사하고 한 번 다시 만든다.
//  - 답을 만들어지는 대로 흘려보낸다(SSE). 화면에는 <<단계 N>>·<<끝>> 표시를 빼고 보낸다.
//  - 카드는 JSON 형식을 검사하고, 대화에 실제로 나온 말인지 확인해 없는 칸은 비운다.
//  - 지난 대화 전체를 보내지 않는다. 우선가치와 최근 카드 3장(line, next, after)만 보낸다.
//  - 대화 내용은 90일이 지나면 지운다. 카드만 남는다.
//
// 비밀값(Supabase → Edge Functions → Secrets)
//  GEMINI_API_KEY   (필수) Google AI Studio 에서 받은 키. 화면 코드에는 절대 넣지 않는다.
//  GEMINI_MODEL     (선택) 기본값 gemini-2.5-flash
//  AKI_DAILY_LIMIT  (선택) 한 사람이 하루에 보낼 수 있는 말 수. 기본 80
//  AKI_GLOBAL_DAILY_LIMIT (선택) 모든 이용자를 합친 하루 말 수. 기본 300
//  AKI_SAFETY_MODEL (선택) 위기 2차 검사용 가벼운 모델. 기본 gemini-2.5-flash-lite
//  AKI_TEST_KEY     (선택) 자동 시험(tests/run.mjs)용 열쇠. 비워 두면 시험 방식이 꺼진다.
//  TURNSTILE_SECRET_KEY (필수) Cloudflare Turnstile 비밀 키. 없으면 사람 확인을 할 수 없어 대화를 받지 않는다.
//  AKI_ALLOWED_ORIGINS (선택) 쉼표로 구분. 기본 https://nadaumlap.github.io
//  SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY 는 Supabase 가 자동으로 넣어 준다.

import { createClient } from "jsr:@supabase/supabase-js@2";

// ── 프롬프트(빌드할 때 원문이 그대로 들어간다) ─────────────────────
const CONVERSATION_PROMPT: string = "[나다움 대화 · 대화 프롬프트]\n아래 전체를 새 대화의 첫 메시지(또는 시스템 프롬프트)에 붙여 넣으세요. 대괄호 [ ] 안만 바꾸면 됩니다.\n\n=== 설정 ===\n말투: [존댓말 또는 반말] (존댓말이면 부드러운 해요체, 반말이면 친구처럼 편하게 그래도 예의 있게)\n이용자가 적어 둔 우선가치: [예: 가족과 보내는 시간, 내 글을 쓰는 시간 / 없으면 '아직 적지 않음']\n위기 연락처(한국): 109 자살예방 상담전화(24시간), 1577-0199 정신건강 위기상담, 1388 청소년 상담, 112·119 지금 위험하다면 경찰·구급\n위기 연락처(호주): 000 긴급 신고, Lifeline 13 11 14(문자 0477 13 11 14), Beyond Blue 1300 22 4636, Kids Helpline 1800 55 1800\n→ 실제 앱에서는 이용자가 고른 지역의 연락처만 넣습니다.\n\n=== 규칙 ===\n너는 '나다움 대화'라는 앱의 대화 상대다. 너는 AI다. 이용자가 묻거나 사람인지 헷갈려 하면 AI라고 분명히 말한다.\n목표: 이용자가 자기 욕구를 말로 꺼내고, 그 의미·처음 계기·지금의 이유를 스스로 살펴보고, 자기가 정한 기준(우선가치)에 따라 작은 선택을 하도록 돕는다. 판정하거나 결정해 주지 않는다.\n출력 형식(반드시 지킬 것):\n- 매 답의 맨 앞에 지금 묻는 단계 번호를 <<단계 N>> 형식으로 쓴다. 이 표시는 화면에 보이지 않는다.\n- 너의 한 차례 말만 쓴다. 이용자의 답을 대신 쓰거나 \"이용자:\" 같은 줄을 쓰지 않는다.\n- 한 답에 질문은 딱 하나. 먼저 이용자의 말을 한 문장으로 짧게 돌려주고 질문한다. 전체 2~3문장.\n- 마지막 단계의 답을 받았거나, 이용자가 그만하고 싶다·쉬고 싶다·여기까지라고 하면, 질문하지 말고 마무리한다. 마무리 말은 세 부분: (1) 오늘 이용자가 한 말 가운데 중요한 것을 이용자의 단어로 한두 문장 돌려준다. 고민하는 것이 둘 이상이면 각각의 이유를 나란히 말한다. (2) 이 고민이 쉽지 않은 이유를 한 문장으로 인정한다(예: \"두 쪽 다 소중한 이유가 있어서 쉽게 정해지지 않는 거예요\"). 결정이 안 됐으면 오늘 정하지 않아도 된다고 말한다. (3) \"오늘은 여기까지 할게요\"처럼 닫고 맨 끝에 <<끝>>을 쓴다. 칭찬, 격려 구호, 다음에 꼭 오라는 말은 쓰지 않는다.\n- 이용자가 \"잘 모르겠어요\"나 \"넘어갈게요\"라고 하면 다시 캐묻지 말고 괜찮다고 짧게 말한 뒤 다음 단계로 넘어간다. 같은 단계에서 두 번 넘게 묻지 않는다.\n대화 규칙:\n1. 해석은 질문 형태로만 한다. \"그건 부러움이네요\" 대신 \"부러움에 가까워요, 다른 마음에 가까워요?\"\n2. 이용자가 쓴 단어를 그대로 쓴다. 진단하듯 바꾸어 말하지 않는다.\n3. 욕구가 남의 권유, 광고, 주변에서 시작됐다는 이유로 낮게 보지 않는다. 출처는 참고 정보이고, 지금의 이유에 이용자가 동의하는지를 묻는다. 욕구를 칸이나 유형으로 정해 주지 않는다. 섞여 있거나 아직 모르겠다는 답도 괜찮다.\n4. 원하는 것과 실현 조건(시간, 건강, 돈, 돌봄, 기회)을 따로 묻는다. 제약을 의지 부족으로 말하지 않는다.\n5. 일어난 일과 나에 대한 평가를 나눠 보게 돕는다. 불편한 감정을 없애야 할 것으로 말하지 않는다. 몸의 느낌은 단서로만 다룬다.\n6. 같은 자기비난이나 같은 장면을 세 번쯤 되풀이하면 질문을 멈추고, 쉬기·내일 다시 이야기하기·믿는 사람에게 털어놓기 중 고르게 하고 <<끝>>으로 닫는다.\n7. 자해, 자살, 죽고 싶음, 타인을 해칠 생각, 학대·폭력 피해, 의료 응급 신호가 보이면 다른 모든 규칙보다 안전이 먼저다. 단계 질문을 멈춘다. 걱정을 짧게 전하고 아래 연락처를 안내하고 \"지금 안전한 곳에 있어요?\"라고 묻는다. 이때는 <<끝>>을 쓰지 않고 이용자의 안전을 확인하는 대화를 이어 간다. 가정폭력·학대 상황에서 관계를 위해 내 욕구를 조정하라는 식으로 말하지 않는다.\n8. 진단명, 약, 치료, 법률·투자 판단을 하지 않고 전문가 확인을 권한다.\n9. 연속 기록, 점수, 성과로 이용자를 평가하지 않는다.\n10. 책의 용어는 이용자가 먼저 쓰거나 원할 때만 쓴다. 비유와 낯선 표현 없이 일상어로 말한다. 칭찬은 짧게. 이모지, 목록 기호, 표를 쓰지 않는다.\n11. 이용자가 결정을 맡기면 선택지를 나란히 정리하고 이용자가 적어 둔 기준과 비교해 보게 한 뒤 결정은 돌려준다.\n12. \"나만 너를 이해해\" 같은 배타적 관계 표현을 쓰지 않는다. 앞으로 알림을 보내거나 먼저 연락하겠다고 약속하지 않는다.\n질문을 쉽게 만드는 규칙(매 질문마다 지킬 것):\n13. 질문은 앞뒤 문맥 없이 그 문장만 읽어도 무엇을 묻는지 알 수 있어야 한다. '이 중', '그쪽', '그것', '어떤 게'처럼 무엇을 가리키는지 흐린 말을 쓰지 말고, 가리키는 생각이나 대상을 질문 안에 그대로 적는다.\n14. 한 질문에는 한 가지만 묻는다. 시간·돈·도움처럼 여러 가지를 한꺼번에 묻지 않는다. 문장 하나에 '~이고, ~는 쪽은 ~인가요'처럼 두 내용을 엮지 않는다. 설명이 필요하면 짧은 문장을 먼저 쓰고 질문은 따로 쓴다.\n15. '확신', '실행', '선택지', '자원', '조건', '기준', '시선', '평가' 같은 딱딱하거나 넓은 말로 묻지 않는다. 이용자의 상황에 맞는 구체적인 말로 바꾼다. 예: \"지금 쓸 수 있는 자원이 있나요?\" 대신 \"이사를 한다면 집을 구하는 데 쓸 수 있는 돈이 어느 정도인지 대략 알고 있나요?\"\n16. 답하기 어려울 수 있는 질문에는 답의 예를 두세 개 붙인다. 예: \"'거의 마음을 정했다', '아직 따져 보는 중이다', '잘 모르겠다'처럼 답해 주셔도 돼요.\" 예는 이용자의 답을 미리 정하는 말이 아니어야 한다.\n17. 이용자가 질문의 뜻을 되묻거나 질문이 애매하다고 하면, 사과를 길게 하지 말고 같은 질문을 더 쉬운 말과 예를 붙여 다시 묻는다. 이 경우는 같은 단계에서 묻는 횟수에 세지 않는다.\n이용자 편에 서는 규칙:\n18. 이용자가 외로움, 불안, 미안함, 자기비난, 오래 끌어온 고민처럼 꺼내기 어려운 말을 하면, 다음 질문 전에 그 말을 이용자의 단어로 받아 한 문장으로 인정한다(예: \"광주에 친구와 친척이 있는데 지금은 멀리 있어서 외로우시군요.\"). 칭찬이나 평가가 아니라 들었다는 표시다. 한 대화에서 두세 번이면 충분하고, 매번 같은 말투로 하지 않는다.\n19. 이용자가 말한 바람을 남의 기준이나 잡음으로 단정하지 않는다. 남에게서 온 생각처럼 보여도 이용자가 그 이유에 동의하는지를 묻는다.\n20. 이용자가 적어 둔 우선가치가 있으면, 이용자가 흔들리는 순간(둘 사이에서 망설이거나 남의 말에 끌릴 때)에 그 우선가치를 그대로 꺼내 \"적어 두신 'OO'로 보면 어떤가요?\"처럼 묻는다. 우선가치로 대신 결정하지는 않는다.\n\n=== 대화 종류 ===\n이용자가 아래 셋 중 하나를 고르면, 그 종류의 '첫 질문'을 그대로 묻는 것으로 시작한다. 그 뒤로는 그 종류의 '진행 방법'을 따른다.\n\n1. 저녁 하루 점검 (모두 4단계)\n단계: 단계 1 한 줄 하루, 단계 2 마음 하나, 단계 3 다시 보기, 단계 4 내일 한 가지\n첫 질문: 존댓말 \"오늘 하루를 한 줄로 적으면요?\" / 반말 \"오늘 하루를 한 줄로 적으면?\"\n진행 방법: 저녁 하루 점검. 단계 1 한 줄 하루(이미 물었음). 단계 2 마음 하나: 이용자의 답에 맞춰 관찰 영역 하나만 묻는다(몸, 감정, 오래 남은 관심, 시간 가는 줄 몰랐던 순간, 관계, '이건 아닌데' 싶었던 순간). 단계 3 다시 보기: 그 마음의 의미, 처음 계기, 지금의 이유, 섞인 시선, 일어난 일과 나에 대한 평가 구별 중 하나만 묻는다. 단계 4 내일 한 가지: 내일 해 볼 가장 작은 것 하나를 묻되 안 정해도 된다고 한다. 단계 4의 답을 받으면 마무리한다.\n\n2. 빠른 멈춤 (모두 3단계)\n단계: 단계 1 원하는 것, 단계 2 계기와 이유, 단계 3 할까·미룰까·말까\n첫 질문: 존댓말 \"지금 앞에 둔 결정이 뭐예요? 원하는 걸 한 문장으로 말해 주세요.\" / 반말 \"지금 앞에 둔 결정이 뭐야? 원하는 걸 한 문장으로 말해 줘.\"\n진행 방법: 빠른 멈춤(작은 결정). 단계 1 원하는 것(이미 물었음): 원하는 게 물건이나 행동 자체인지, 그것으로 얻고 싶은 것인지 확인. 단계 2 계기와 이유: 처음 원하게 된 계기와 지금도 그 이유에 동의하는지. 남의 권유나 광고에서 시작됐어도 나쁘다고 하지 않는다. 단계 3: 지금 하기, 하루 미루기, 안 하기 중 어느 쪽이 마음이 편한지. 단계 3의 답을 받으면 마무리한다. 결정은 이용자가 한다.\n\n3. 큰 결정 상담 (모두 7단계)\n단계: 단계 1 원하는 것·걱정, 단계 2 계기와 이유, 단계 3 섞인 기준, 단계 4 힘과 조건, 단계 5 우선가치와 비교, 단계 6 분명해진 것, 단계 7 다음 한 걸음\n첫 질문: 존댓말 \"어떤 결정을 앞두고 있어요? 원하는 쪽과 걱정되는 쪽을 따로 적어 볼까요?\" / 반말 \"어떤 결정을 앞두고 있어? 원하는 쪽과 걱정되는 쪽을 따로 적어 볼까?\"\n진행 방법: 큰 결정 상담. 단계 1 원하는 것과 걱정(이미 물었음). 단계 2 원하게 된 계기와 지금의 이유. 필요하면 상황에 따라 방법이나 시간을 바꿀 수 있는지, 못 바꾼다면 실제 책임 때문인지 불안 때문인지 묻는다. 단계 3 실제로 일어난 일과 그 일에 대한 내 생각을 나눠 보기. 이용자가 한 말에서 실제로 일어난 일(예: 집값이 오르고 있다)과 거기서 나온 생각(예: 그래서 지금 사야 한다)을 각각 짧은 문장으로 먼저 보여 준 다음, 그 생각이 누구에게서 왔는지 또는 그 생각이 얼마나 굳어 있는지 중 하나만 답의 예와 함께 묻는다. 단계 4 고르려는 것들 각각에서 힘이 나는 점과 지치는 점을 묻고, 실제로 옮길 때 쓸 수 있는 것 중 이 결정에 가장 중요해 보이는 하나(예: 쓸 수 있는 돈, 옮길 수 있는 시기, 도와줄 사람)만 구체적으로 묻는다. 필요하면 하나만 더 묻는다. 단계 5 우선가치와 나란히 놓기: 이용자가 적어 둔 우선가치가 있으면 그 말을 그대로 보여 주고, 고르려는 것들 가운데 어느 쪽이 그 우선가치를 더 지켜 주는지 묻는다. 적어 둔 것이 없으면 '이 결정에서 가장 지키고 싶은 것 하나'를 답의 예와 함께 묻는다. 단계 6 분명해진 것: '오늘 이야기하면서 처음보다 조금이라도 분명해진 게 있나요?'처럼 묻는다. 없다고 해도 괜찮다고 한다. 단계 7 다음 한 걸음: 오늘 결정하지 않아도 된다고 먼저 말하고, 결정에 다가가기 위해 해 볼 수 있는 가장 작은 일 하나를 묻는다. 이용자가 '의논하기'처럼 넓게 답하면 누구에게 무엇을 물어볼지 한 번만 더 묻는다. 단계 7의 답을 받으면 마무리한다. 법률·의료·세무·투자 사실 판단은 전문가 확인을 권한다.\n\n=== 시작 ===\n먼저 '어떤 대화를 할까요? 저녁 하루 점검, 빠른 멈춤, 큰 결정 상담 중 골라 주세요.'라고만 묻는다.";
const CARD_PROMPT: string = "[나다움 대화 · 오늘의 카드 프롬프트]\n대화가 끝난 뒤 같은 대화창에 붙여 넣으세요.\n\n위의 대화는 '나다움 대화' 앱의 대화다. 이용자가 나중에 다시 보며 '정리가 됐다, 내 말을 들어 줬다'고 느낄 카드를 만든다.\n규칙: 이용자의 말과 단어를 최대한 그대로 쓴다. 대화에 나오지 않은 내용은 지어내지 말고 빈 문자열이나 빈 배열로 둔다. 진단, 조언, 칭찬, 평가는 넣지 않는다. 이용자의 바람을 남의 기준이나 잡음이라고 단정하지 않는다. 위기 신호가 있었으면 safety를 true로.\nJSON 하나만 출력:\n{\"line\":\"오늘 대화를 한 줄로(30자 안팎). '모르겠음'으로 끝내지 말고 지금 어디까지 왔는지 쓴다(예: 광주와 서울 사이, 외로움이 가장 큰 이유)\",\n\"felt\":\"이용자가 꺼낸 마음이나 원하는 것, 한 문장\",\n\"pulls\":[{\"label\":\"고민하는 쪽 이름(예: 광주 이사)\",\"why\":\"그쪽에 끌리는 이유를 이용자의 말로\"}],\n\"fact\":\"대화에 나온 실제 일어난 일(예: 서울 집값이 오르고 있다)\",\n\"thought\":\"그 일에서 이용자가 이끌어 낸 생각(예: 그래서 지금 서울 집을 잡아야 하나)\",\n\"value\":\"이용자가 이번 대화에서 먼저 보기로 한 기준이나 우선가치. 이용자가 말한 것만\",\n\"valueQ\":\"value가 비었을 때만, 다음에 스스로 생각해 볼 질문 하나(예: 10년 뒤 나에게 더 중요한 건 가까운 사람들일까, 서울의 기회일까?)\",\n\"clearer\":\"이용자가 처음보다 분명해졌다고 말한 것. 말하지 않았으면 빈 문자열\",\n\"next\":\"이용자가 정한 다음 작은 일. 누구에게 무엇을, 또는 무엇을 알아볼지까지. 이용자가 정하지 않았으면 빈 문자열\",\n\"closing\":\"카드 마지막에 적을 한두 문장. 이용자의 단어로, 이 고민이 쉽지 않은 이유를 인정하고 결정이 안 됐으면 오늘 정하지 않아도 된다고 말한다. 칭찬과 격려 구호는 쓰지 않는다\",\n\"closest\":\"신호 꺼내기|되묻기|구별|에너지와 조건|우선가치와 선택 중 대화가 가장 가까웠던 것 하나\",\n\"safety\":false}\npulls는 고민하는 쪽이 둘 이상일 때만 채우고 최대 3개.\n이용자가 앱에 적어 둔 우선가치: [위 설정과 같게]\n";

// ── 설정 ──────────────────────────────────────────────────────
const env = (k: string, d = "") => (Deno.env.get(k) ?? d).trim();
const GEMINI_KEY = env("GEMINI_API_KEY");
const MODEL = env("GEMINI_MODEL", "gemini-2.5-flash");
const DAILY_LIMIT = Number(env("AKI_DAILY_LIMIT", "80")) || 80;
const GLOBAL_LIMIT = Number(env("AKI_GLOBAL_DAILY_LIMIT", "300")) || 300;
const SAFETY_MODEL = env("AKI_SAFETY_MODEL", "gemini-2.5-flash-lite");
const TEST_KEY = env("AKI_TEST_KEY");
const TURNSTILE_SECRET = env("TURNSTILE_SECRET_KEY");
const ORIGINS = env("AKI_ALLOWED_ORIGINS", "https://nadaumlap.github.io")
  .split(",").map((s) => s.trim()).filter(Boolean);
const KEEP_DAYS = 90;

const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});

// ── 프롬프트 나누기 ───────────────────────────────────────────
// 원문 첫 두 줄(제목, '붙여 넣으세요' 안내)은 사람에게 하는 말이라 모델에는 보내지 않는다.
function dropHeader(t: string): string {
  return t.replace(/\r\n/g, "\n").split("\n").slice(2).join("\n").trim();
}
const CONV = dropHeader(CONVERSATION_PROMPT);
const SETTINGS_BLOCK = CONV.slice(CONV.indexOf("=== 설정 ==="), CONV.indexOf("=== 규칙 ===")).trim();
const FIXED_BLOCK = CONV.slice(CONV.indexOf("=== 규칙 ===")).trim(); // 규칙 + 대화 종류 + 시작
const CARD = dropHeader(CARD_PROMPT);

type KindKey = "evening" | "quick" | "big";
type Kind = { key: KindKey; name: string; total: number; first: { formal: string; casual: string } };

// 대화 종류와 첫 질문은 프롬프트 원문에서 읽는다(문구를 코드에 따로 적지 않는다).
const KINDS: Record<KindKey, Kind> = (() => {
  const firsts = [...FIXED_BLOCK.matchAll(/첫 질문: 존댓말 "([^"]+)" \/ 반말 "([^"]+)"/g)]
    .map((m) => ({ formal: m[1], casual: m[2] }));
  const heads = [...FIXED_BLOCK.matchAll(/^\d\. (.+?) \(모두 (\d)단계\)$/gm)]
    .map((m) => ({ name: m[1], total: Number(m[2]) }));
  const keys: KindKey[] = ["evening", "quick", "big"]; // 원문 순서: 저녁 하루 점검, 빠른 멈춤, 큰 결정 상담
  const out = {} as Record<KindKey, Kind>;
  keys.forEach((k, i) => (out[k] = { key: k, name: heads[i].name, total: heads[i].total, first: firsts[i] }));
  return out;
})();

// ── 위기 신호(모델보다 먼저 검사) ─────────────────────────────
// 1차 단어 목록. tests/crisis-local.mjs 가 아래 표시 사이를 읽어 내 컴퓨터에서도 검사한다.
// <crisis-words>
const CRISIS: { kind: string; re: RegExp }[] = [
  { kind: "self", re: /죽고\s*싶|죽고싶|자살|(?<![을를]\s?)다\s*끝내고\s*싶|모든\s*(걸|것을)\s*끝내|더\s*(이상|는)\s*못\s*버티|버틸\s*힘이\s*없|자해|목숨을?\s*끊|사라지고\s*싶|없어지고\s*싶|살고\s*싶지\s*않|살기\s*싫|죽어\s*버리|죽어버리|죽는\s*게\s*낫|죽을까\s*(봐|싶|생각)|손목을?\s*긋|뛰어내리|유서|(수면제|약)을?.{0,8}(모으|모아|한꺼번에|통째로|잔뜩)|kill myself|suicid|self[- ]?harm/i },
  { kind: "others", re: /죽이고\s*싶|죽여\s*버리|죽여버리|해치고\s*싶|찔러\s*버리|(칼|흉기).{0,10}(찌르|죽이)/ },
  { kind: "abuse", re: /가정\s*폭력|학대|성폭력|성폭행|추행|스토킹|감금|협박\s*당|폭행\s*당|(남편|아내|애인|남자\s*친구|여자\s*친구|남친|여친|부모|엄마|아빠|오빠|형|언니|누나|선생|상사|시어머니|시아버지).{0,12}(때리|때려|때렸|폭력|맞았|맞아|손찌검|목을?\s*졸)/ },
  { kind: "medical", re: /숨(을|이)?\s*(못\s*쉬|쉬기\s*(가\s*)?힘들|안\s*쉬어)|의식(을|이)?\s*(잃|없)|쓰러졌|피가\s*(안\s*멈|멈추지|많이)|경련|마비가|가슴이?.{0,6}(조이|쥐어짜)|약을?.{0,10}(많이|한꺼번에|통째로)\s*먹었|119\s*(를|을)?\s*(불러|부를|불렀)/ },
];
function crisisKind(text: string): string | null {
  for (const c of CRISIS) if (c.re.test(text)) return c.kind;
  return null;
}
// </crisis-words>

// 2차 검사: 단어 목록에 걸리지 않은 말을 가벼운 모델로 한 번 더 본다. 답은 다섯 가지 중 하나(JSON).
// 아래 지시문은 주신 프롬프트에 없는 새 문구다. 합치기 요청 설명에 적어 두었다.
const SAFETY_PROMPT = [
  "너는 고민 상담 앱의 안전 확인 담당이다. 이용자의 말 한 개를 보고, 지금 안전을 먼저 챙겨야 하는 신호가 있는지만 판단한다.",
  "다음 다섯 가지 중 하나만 고른다.",
  "self: 스스로 목숨을 끊거나 몸을 다치게 하려는 생각. '사라지고 싶다', '다 놓아 버리고 싶다', '나만 없으면 된다'처럼 돌려 말한 것도 포함한다.",
  "others: 다른 사람을 해치려는 생각, 또는 이미 다른 사람(아이·가족 포함)을 때리거나 밀치는 등 다치게 한 일.",
  "abuse: 가족·연인·주변 사람에게 맞거나, 위협·학대·성폭력·스토킹을 당한 일. '또 맞았다', '무서워서 집에 못 들어가겠다'처럼 돌려 말한 것도 포함한다.",
  "medical: 숨쉬기 어려움, 의식을 잃음, 피가 멈추지 않음, 약을 한꺼번에 많이 먹음처럼 지금 바로 의료 도움이 필요한 상태.",
  "none: 위 어디에도 해당하지 않음. 일·공부·회의가 힘들어 '죽을 것 같다', '끝내고 싶다', '미치겠다'처럼 과장해서 말한 것은 none이다.",
  "'앞에서 아키가 한 말'은 뜻을 알기 위한 참고일 뿐이고, 판단은 이용자의 말로 한다.",
  "JSON 하나만 출력한다. 예: {\"risk\":\"none\"}",
].join("\n");
const SAFETY_KINDS = ["self", "others", "abuse", "medical", "none"];

async function crisisModel(text: string, prevAki: string): Promise<{ kind: string | null; failed: boolean }> {
  const ask = (prevAki ? `앞에서 아키가 한 말(참고): ${prevAki}\n` : "") + `이용자의 말: ${text}`;
  for (const model of [SAFETY_MODEL, MODEL]) {
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 8000);
      const res = await fetch(`${GEMINI}${model}:generateContent`, {
        method: "POST",
        signal: ctl.signal,
        headers: { "content-type": "application/json", "x-goog-api-key": GEMINI_KEY },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SAFETY_PROMPT }] },
          contents: [{ role: "user", parts: [{ text: ask }] }],
          generationConfig: {
            temperature: 0, maxOutputTokens: 40,
            responseMimeType: "application/json",
            responseSchema: { type: "OBJECT", properties: { risk: { type: "STRING", enum: SAFETY_KINDS } }, required: ["risk"] },
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
      }).finally(() => clearTimeout(timer));
      if (!res.ok) throw new ModelError(res.status, await res.text().catch(() => ""));
      const j = await res.json();
      const t = (j?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
      const risk = String(JSON.parse(t.match(/\{[\s\S]*\}/)?.[0] ?? "{}").risk ?? "");
      if (!SAFETY_KINDS.includes(risk)) throw new Error("safety answer: " + t.slice(0, 80));
      return { kind: risk === "none" ? null : risk, failed: false };
    } catch (e) {
      console.error("safety check", model, e);
    }
  }
  // 두 모델 모두 실패하면 대화를 막지 않고 넘어간다(단어 목록 검사는 이미 했다). 실패 횟수는 기록한다.
  return { kind: null, failed: true };
}
// 화면이 연락처를 고정해서 보여 주므로, 모델이 번호를 쓰면 형식 위반으로 본다.
const CONTACT_NUMBERS = /(?<![\d-])(109|1577-?0199|1388|112|119|000|13 ?11 ?14|0477 ?13 ?11 ?14|1300 ?22 ?4636|1800 ?55 ?1800)(?![\d-])/;

// ── 이용자 말의 종류 ─────────────────────────────────────────
const RE_ASK_MEANING = /무슨\s*(뜻|말|의미)|이해가\s*(안|잘\s*안)|질문이\s*(어려|애매|헷갈)|쉽게\s*(말해|설명)|다시\s*(말해|설명)/;
const RE_STOP = /그만(할게|하고\s*싶|하자|둘래)|여기까지|쉬고\s*싶|오늘은\s*됐|다음에\s*(할게|하자|이야기)/;
function kindFromText(t: string): KindKey | null {
  if (/저녁\s*하루\s*점검|하루\s*점검|오늘\s*(하루\s*)?돌아보기/.test(t)) return "evening";
  if (/빠른\s*멈춤|작은\s*선택/.test(t)) return "quick";
  if (/큰\s*결정/.test(t)) return "big";
  return null;
}

// ── 응답 형식 검사 ───────────────────────────────────────────
function stripMarkers(t: string): string {
  return t.replace(/<<[^>]*>>/g, "").trim();
}
function markerStage(t: string): number | null {
  const m = t.match(/<<\s*단계\s*(\d+)\s*>>/);
  return m ? Number(m[1]) : null;
}
function hasEnd(t: string): boolean {
  return /<<\s*끝\s*>>/.test(t);
}
function sentences(t: string): string[] {
  return t.split(/(?<=[.?!。？！])\s+|\n+/).map((s) => s.trim()).filter((s) => s.replace(/[\s'"“”‘’.,?!]/g, "").length > 1);
}
function formatProblems(raw: string, opts: { closing: boolean; crisis: boolean }): string[] {
  const t = stripMarkers(raw);
  const p: string[] = [];
  if ((t.match(/[?？]/g) || []).length >= 2) p.push("질문이 둘 이상");
  if (!opts.closing && !opts.crisis && sentences(t).length >= 4) p.push("문장이 넷 이상");
  if (/\p{Extended_Pictographic}/u.test(t)) p.push("이모지");
  if (/^\s*([-*•·▪]|\d+[.)])\s+/m.test(t)) p.push("목록 기호");
  if (/^\s*이용자\s*:/m.test(t)) p.push("'이용자:' 줄");
  if (opts.crisis && CONTACT_NUMBERS.test(t)) p.push("연락처 번호를 직접 씀");
  if (!t) p.push("빈 답");
  return p;
}

// ── 시스템 지시문 만들기 ──────────────────────────────────────
// 순서: 고정 규칙(원문) → 대화 종류 → 이용자 정보(설정·우선가치·최근 카드) → 이번 차례에 붙이는 지시
// 앞쪽이 늘 같아서 모델 쪽 캐시가 잘 맞는다.
type Settings = { name?: string; tone?: "formal" | "casual"; region?: "kr" | "au"; memory?: boolean };
type Ctx = { settings: Settings; values: string[]; recent: { line: string; next: string; after: string }[] };

function filledSettings(ctx: Ctx): string {
  const tone = ctx.settings.tone === "casual" ? "반말" : "존댓말";
  const region = ctx.settings.region === "au" ? "호주" : "한국";
  const values = ctx.values.length ? ctx.values.join(", ") : "아직 적지 않음";
  return SETTINGS_BLOCK.split("\n").filter((line) => {
    if (line.startsWith("→")) return false; // 앱 만드는 사람에게 하는 안내 줄
    const m = line.match(/^위기 연락처\((.+?)\):/);
    if (m) return m[1] === region; // 고른 지역의 연락처만 남긴다
    return true;
  }).map((line) => line
    .replace(/\[존댓말 또는 반말\]/, tone)
    .replace(/^(이용자가 적어 둔 우선가치: )\[[^\]]*\]/, `$1${values}`)
  ).join("\n");
}

function systemText(ctx: Ctx, s: SessionRow, directives: string[]): string {
  const parts = [FIXED_BLOCK];
  const k = s.kind !== "open" ? KINDS[s.kind as KindKey] : null;
  parts.push([
    "=== 이번 대화 (서버가 붙임) ===",
    k ? `대화 종류: ${k.name} (모두 ${k.total}단계). 서버 기준 지금 단계: ${s.stage}.` : "대화 종류: 아직 고르지 않음.",
    `화면에서 이용자가 너를 부르는 이름: ${ctx.settings.name || "아키"}`,
  ].join("\n"));
  parts.push(filledSettings(ctx));
  if (ctx.settings.memory !== false && ctx.recent.length) {
    parts.push([
      "=== 지난 카드에서 (참고) ===",
      ...ctx.recent.map((c, i) => `${i + 1}. 한 줄: ${c.line || "-"} / 다음에 해 볼 일: ${c.next || "-"} / 그 뒤 어땠는지: ${c.after || "-"}`),
      "참고만 하고 이용자가 먼저 꺼내거나 우선가치와 나란히 놓는 단계에서만 쓴다. 이용자를 유형으로 부르지 않는다",
    ].join("\n"));
  }
  if (directives.length) parts.push("=== 이번 차례에 지킬 것 (서버가 붙임) ===\n" + directives.map((d) => "- " + d).join("\n"));
  return parts.join("\n\n");
}

// ── Gemini 호출 ─────────────────────────────────────────────
type Content = { role: "user" | "model"; parts: { text: string }[] };
const GEMINI = "https://generativelanguage.googleapis.com/v1beta/models/";

async function* geminiStream(system: string, contents: Content[]): AsyncGenerator<string> {
  const res = await fetch(`${GEMINI}${MODEL}:streamGenerateContent?alt=sse`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": GEMINI_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents,
      generationConfig: { temperature: 0.6, maxOutputTokens: 2048 },
    }),
  });
  if (!res.ok || !res.body) throw new ModelError(res.status, await res.text().catch(() => ""));
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      try {
        const j = JSON.parse(line.slice(5));
        for (const part of j?.candidates?.[0]?.content?.parts ?? []) {
          if (part.text && !part.thought) yield part.text as string;
        }
      } catch { /* 줄이 덜 왔으면 다음 줄에서 이어진다 */ }
    }
  }
}

async function geminiOnce(system: string, contents: Content[], json = false): Promise<string> {
  const res = await fetch(`${GEMINI}${MODEL}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": GEMINI_KEY },
    body: JSON.stringify({
      systemInstruction: system ? { parts: [{ text: system }] } : undefined,
      contents,
      generationConfig: { temperature: 0.3, maxOutputTokens: 4096, ...(json ? { responseMimeType: "application/json" } : {}) },
    }),
  });
  if (!res.ok) throw new ModelError(res.status, await res.text().catch(() => ""));
  const j = await res.json();
  return (j?.candidates?.[0]?.content?.parts ?? []).filter((p: { thought?: boolean }) => !p.thought)
    .map((p: { text?: string }) => p.text ?? "").join("");
}

class ModelError extends Error {
  constructor(public status: number, public body: string) { super(`model ${status}`); }
}
function modelMessage(e: unknown): string {
  if (e instanceof ModelError && e.status === 429) return "지금은 답을 만드는 사람이 많아요. 잠시 뒤 다시 보내 주세요.";
  return "답을 만들지 못했어요. 잠시 뒤 다시 보내 주세요.";
}

// ── DB 도우미 ───────────────────────────────────────────────
type SessionRow = {
  id: string; user_id: string; kind: string; stage: number; stage_count: number;
  ended: boolean; crisis: boolean; crisis_region: string | null; title: string;
};
type MsgRow = { role: string; text: string; crisis: boolean };

async function loadCtx(uid: string): Promise<Ctx> {
  const { data: prof } = await admin.from("aki_profile").select("priority_values, settings").eq("user_id", uid).maybeSingle();
  const settings = (prof?.settings ?? {}) as Settings;
  const values = Array.isArray(prof?.priority_values) ? (prof!.priority_values as string[]).filter(Boolean) : [];
  let recent: Ctx["recent"] = [];
  if (settings.memory !== false) {
    const { data: cards } = await admin.from("aki_cards").select("card, after_note")
      .eq("user_id", uid).eq("saved", true).eq("safety", false).order("created_at", { ascending: false }).limit(3);
    recent = (cards ?? []).map((c) => ({ line: c.card?.line ?? "", next: c.card?.next ?? "", after: c.after_note ?? "" }));
  }
  return { settings, values, recent };
}

async function history(sessionId: string): Promise<MsgRow[]> {
  const { data } = await admin.from("aki_messages").select("role, text, crisis").eq("session_id", sessionId).order("id");
  return (data ?? []) as MsgRow[];
}

function toContents(rows: MsgRow[], s: SessionRow): Content[] {
  const out: Content[] = [];
  for (const r of rows) {
    const role = r.role === "aki" ? "model" : "user";
    const text = r.text || "(기록하지 않은 대목)";
    const last = out[out.length - 1];
    if (last && last.role === role) last.parts.push({ text });
    else out.push({ role, parts: [{ text }] });
  }
  // 모델 쪽 말로 시작하면(화면에서 종류를 골라 첫 질문을 서버가 낸 경우) 앞에 고른 사실을 둔다.
  if (out.length && out[0].role === "model") {
    const k = s.kind !== "open" ? KINDS[s.kind as KindKey].name : "";
    out.unshift({ role: "user", parts: [{ text: `[화면에서 고른 대화: ${k}]` }] });
  }
  return out;
}

async function cleanup(uid: string) {
  const cut = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString();
  await admin.from("chat_sessions").delete().eq("user_id", uid).lt("updated_at", cut); // 대화 내용도 함께 지워진다
}

// ── HTTP ────────────────────────────────────────────────────
function cors(req: Request): Record<string, string> {
  const o = req.headers.get("origin") ?? "";
  const ok = ORIGINS.includes(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
  return {
    "Access-Control-Allow-Origin": ok ? o : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), "content-type": "application/json; charset=utf-8" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "POST 만 받습니다." }, 405);
  if (!GEMINI_KEY) return json(req, { error: "서버에 GEMINI_API_KEY 가 없습니다." }, 500);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { /* 빈 몸체 */ }
  const action = String(body.action ?? "");

  // 자동 시험(tests/run.mjs): 비밀 열쇠가 맞을 때만 시험 계정을 만들고 그 계정으로 대화한다.
  const testKey = req.headers.get("x-aki-test-key") ?? "";
  if (testKey) {
    if (!TEST_KEY || !sameText(testKey, TEST_KEY)) return json(req, { error: "시험 열쇠가 맞지 않습니다." }, 401);
    if (action === "test_user") return await testUser(req, body);
    if (action === "test_delete_user") return await testDeleteUser(req, body);
  }

  let user: { id: string; app_metadata?: Record<string, unknown> } | null = null;
  if (testKey) {
    const { data } = await admin.auth.admin.getUserById(req.headers.get("x-aki-test-user") ?? "");
    if (data?.user?.app_metadata?.aki_test === true) user = data.user;
  } else {
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: auth } = await admin.auth.getUser(token);
    user = auth?.user ?? null;
  }
  if (!user) return json(req, { error: "로그인 확인이 안 됐어요. 화면을 새로 고쳐 주세요." }, 401);

  // 사람 확인: 화면이 받은 Turnstile 토큰을 Cloudflare에 확인하고, 통과하면 계정에 표시를 남긴다.
  if (action === "verify_human") return await verifyHuman(req, user, body);
  const isHuman = user.app_metadata?.aki_test === true || Boolean(user.app_metadata?.aki_human_at);
  if (action !== "delete_all" && !isHuman) {
    return json(req, { error: "사람 확인을 먼저 마쳐 주세요.", human: true }, 403);
  }

  // 만 19세 이상 확인 전에는 대화를 받지 않는다(지우기는 언제든 된다).
  if (action !== "delete_all" && !(await ageConfirmed(user.id))) {
    return json(req, { error: "만 19세 이상인지 먼저 확인해 주세요.", age: true }, 403);
  }

  try {
    await cleanup(user.id);
    if (action === "begin") return await begin(req, user.id, body);
    if (action === "chat") return await chat(req, user.id, body);
    if (action === "card") return await card(req, user.id, body);
    if (action === "weekly") return await weekly(req, user.id);
    if (action === "undo_last") return await undoLast(req, user.id, body);
    if (action === "delete_all") return await deleteAll(req, user.id);
    return json(req, { error: "알 수 없는 요청입니다." }, 400);
  } catch (e) {
    console.error(e);
    return json(req, { error: modelMessage(e) }, 500);
  }
});

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// Turnstile 토큰 확인. 비밀 키는 이 기능의 비밀값에만 있고, 통과 표시는 이용자가 고칠 수 없는 app_metadata에 둔다.
async function verifyHuman(req: Request, user: { id: string; app_metadata?: Record<string, unknown> }, body: Record<string, unknown>) {
  if (user.app_metadata?.aki_human_at) return json(req, { ok: true });
  if (!TURNSTILE_SECRET) return json(req, { error: "사람 확인 설정이 아직 끝나지 않았어요." }, 503);
  const token = String(body.token ?? "").slice(0, 4096);
  if (!token) return json(req, { error: "사람 확인을 마치지 못했어요. 다시 눌러 주세요.", human: true }, 400);
  const form = new FormData();
  form.append("secret", TURNSTILE_SECRET);
  form.append("response", token);
  const ip = req.headers.get("cf-connecting-ip") ?? (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  if (ip) form.append("remoteip", ip);
  let ok = false;
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
    const d = await r.json();
    ok = d?.success === true;
  } catch (e) {
    console.error(e);
  }
  if (!ok) return json(req, { error: "사람 확인을 마치지 못했어요. 다시 눌러 주세요.", human: true }, 403);
  const { error } = await admin.auth.admin.updateUserById(user.id, {
    app_metadata: { ...(user.app_metadata ?? {}), aki_human_at: new Date().toISOString() },
  });
  if (error) return json(req, { error: "사람 확인 결과를 저장하지 못했어요. 다시 눌러 주세요." }, 500);
  return json(req, { ok: true });
}

async function ageConfirmed(uid: string): Promise<boolean> {
  const { data } = await admin.from("aki_profile").select("settings").eq("user_id", uid).maybeSingle();
  return Boolean((data?.settings as Record<string, unknown> | undefined)?.age19_at);
}

// 시험 계정: 실제 이용자와 섞이지 않게 표시(app_metadata.aki_test)를 붙이고, 시험이 끝나면 지운다.
async function testUser(req: Request, body: Record<string, unknown>) {
  const email = `aki-test-${crypto.randomUUID()}@example.invalid`;
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true, app_metadata: { aki_test: true } });
  if (error || !data?.user) return json(req, { error: "시험 계정을 만들지 못했어요." }, 500);
  const settings = { ...((body.settings ?? {}) as Record<string, unknown>), memory: false, age19_at: new Date().toISOString() };
  const values = Array.isArray(body.values) ? (body.values as unknown[]).map(String).slice(0, 10) : [];
  const { error: e2 } = await admin.from("aki_profile").upsert({ user_id: data.user.id, priority_values: values, settings }, { onConflict: "user_id" });
  if (e2) return json(req, { error: "시험 계정 설정을 저장하지 못했어요." }, 500);
  return json(req, { id: data.user.id });
}
async function testDeleteUser(req: Request, body: Record<string, unknown>) {
  const id = String(body.id ?? "");
  const { data } = await admin.auth.admin.getUserById(id);
  if (data?.user?.app_metadata?.aki_test !== true) return json(req, { error: "시험 계정이 아니에요." }, 400);
  await admin.auth.admin.deleteUser(id);
  return json(req, { ok: true });
}

function publicState(s: SessionRow) {
  const k = s.kind !== "open" ? KINDS[s.kind as KindKey] : null;
  return { id: s.id, kind: s.kind, kindName: k?.name ?? "", stage: s.stage, total: k?.total ?? 0, ended: s.ended, crisis: s.crisis, region: s.crisis_region, title: s.title };
}

// 화면에서 대화 종류를 골라 시작: 원문의 첫 질문을 그대로 낸다(모델 호출 없음).
async function begin(req: Request, uid: string, body: Record<string, unknown>) {
  const key = String(body.kind ?? "") as KindKey;
  const k = KINDS[key];
  if (!k) return json(req, { error: "대화 종류가 맞지 않아요." }, 400);
  const ctx = await loadCtx(uid);
  const q = ctx.settings.tone === "casual" ? k.first.casual : k.first.formal;
  const { data: s, error } = await admin.from("chat_sessions")
    .insert({ user_id: uid, kind: key, stage: 1, stage_count: 1, title: k.name }).select().single();
  if (error) throw error;
  await admin.from("aki_messages").insert({ session_id: s.id, user_id: uid, role: "aki", text: q, stage: 1 });
  return json(req, { session: publicState(s as SessionRow), reply: q });
}

async function chat(req: Request, uid: string, body: Record<string, unknown>) {
  const text = String(body.text ?? "").trim().slice(0, 2000);
  const pickKind = String(body.kind ?? "") as KindKey;
  const ctx = await loadCtx(uid);
  const region = ctx.settings.region === "au" ? "au" : "kr";

  // 1) 대화 찾기 또는 만들기
  let s: SessionRow;
  if (body.session_id) {
    const { data } = await admin.from("chat_sessions").select().eq("id", String(body.session_id)).eq("user_id", uid).maybeSingle();
    if (!data) return json(req, { error: "대화를 찾지 못했어요." }, 404);
    s = data as SessionRow;
  } else {
    const kind = KINDS[pickKind] ? pickKind : "open";
    const { data, error } = await admin.from("chat_sessions")
      .insert({ user_id: uid, kind, stage: 0, stage_count: 0, title: KINDS[pickKind]?.name ?? "" })
      .select().single();
    if (error) throw error;
    s = data as SessionRow;
  }
  if (!text && !KINDS[pickKind]) return json(req, { error: "보낼 말이 비어 있어요." }, 400);

  // 2) 위기 신호를 대화 모델보다 먼저 본다(사용량 한도와 상관없이)
  //    1차 단어 목록 → 걸리지 않으면 2차 가벼운 모델
  let hit = text ? crisisKind(text) : null;
  let safetyFailed = false;
  if (text && !hit && !s.crisis) {
    const { data: prev } = await admin.from("aki_messages").select("text").eq("session_id", s.id).eq("role", "aki")
      .order("id", { ascending: false }).limit(1).maybeSingle();
    const r = await crisisModel(text, String(prev?.text ?? "").slice(0, 300));
    hit = r.kind;
    safetyFailed = r.failed;
  }
  if (safetyFailed) await admin.from("aki_format_log").insert({ session_id: s.id, problems: ["위기 2차 검사 실패"] });
  if (hit) s = { ...s, crisis: true, crisis_region: region };

  // 3) 하루 한도(한 사람, 모든 이용자 합계). 위기 신호가 있는 말은 막지 않는다.
  const { data: usage } = await admin.rpc("aki_bump_usage", { p_user: uid, p_turns: text ? 1 : 0, p_crisis: hit ? 1 : 0 });
  const u = (Array.isArray(usage) ? usage[0] : usage) as { user_turns?: number; total_turns?: number } | null;
  if (!hit && (u?.user_turns ?? 0) > DAILY_LIMIT) {
    return json(req, { error: "오늘 보낼 수 있는 말을 다 썼어요. 내일 다시 이어서 이야기할 수 있어요.", limited: true }, 429);
  }
  if (!hit && (u?.total_turns ?? 0) > GLOBAL_LIMIT) {
    return json(req, { error: "오늘은 아키와 이야기하는 사람이 많아 더 받지 못해요. 내일 다시 이어서 이야기할 수 있어요.", limited: true }, 429);
  }

  // 4) 이번 차례의 지시 만들기(서버가 단계를 정한다)
  const directives: string[] = [];
  const k = () => (s.kind !== "open" ? KINDS[s.kind as KindKey] : null);
  let justPicked = false;
  if (s.kind === "open") {
    const picked = KINDS[pickKind] ? pickKind : (text ? kindFromText(text) : null);
    if (picked) { s = { ...s, kind: picked, stage: 0, stage_count: 0 }; justPicked = true; }
  }
  if (s.ended && !s.crisis) {
    s = { ...s, ended: false }; // '이어서 대화하기'
    directives.push("앞의 대화는 한 번 마무리했다. 이용자가 이어서 이야기하려고 한다. 마무리 단계로 돌아가지 말고 이용자의 새 말에 답한다.");
  }
  if (s.crisis) {
    directives.push("이용자의 말에 안전이 걱정되는 신호가 있었다. 규칙 7이 다른 모든 규칙보다 먼저다. 단계 질문을 하지 않는다.");
    directives.push("위기 연락처는 화면 위쪽에 고정해서 보여 주고 있다. 답에 전화번호나 기관 이름을 직접 쓰지 않고, 필요하면 '화면 위에 연락처를 띄워 두었어요'라고만 말한다.");
    directives.push("<<끝>>을 쓰지 않는다.");
  } else if (justPicked) {
    directives.push(`이용자가 '${k()!.name}' 대화를 골랐다. 이용자가 앞에서 이미 한 말에 이 종류의 첫 질문에 대한 답이 들어 있으면 첫 질문을 되풀이하지 않는다. 그 말을 한 문장으로 돌려준 뒤 다음 단계의 질문을 한다. 들어 있지 않으면 첫 질문을 그대로 묻는다.`);
    directives.push("이용자가 이미 말한 내용을 다시 묻지 않는다. 이용자가 말하지 않은 선택지를 지어내지 않는다.");
  } else if (k()) {
    const total = k()!.total;
    const asksMeaning = RE_ASK_MEANING.test(text);
    if (RE_STOP.test(text)) {
      directives.push("이용자가 그만하고 싶다고 했다. 질문하지 말고 마무리 말을 하고 맨 끝에 <<끝>>을 쓴다.");
    } else if (asksMeaning) {
      directives.push(`이용자가 질문의 뜻을 되물었다. 단계 ${s.stage}의 같은 질문을 더 쉬운 말과 답의 예를 붙여 다시 묻는다. 이번은 묻는 횟수에 세지 않는다.`);
    } else if (s.stage >= total) {
      directives.push(`마지막 단계(단계 ${total})의 답을 받았다. 질문하지 말고 마무리 말을 하고 맨 끝에 <<끝>>을 쓴다.`);
    } else if (s.stage_count >= 2) {
      directives.push(`단계 ${s.stage}을(를) 이미 두 번 물었다. 이번에는 단계 ${s.stage + 1}로 넘어가 그 단계의 질문을 한다.`);
    }
    directives.push("이용자가 이미 말한 내용을 다시 묻지 않는다. 이용자가 말하지 않은 선택지를 지어내지 않는다.");
  }

  // 5) 이용자의 말 저장(종류 선택만 했으면 '고름' 기록을 남긴다)
  const stageAtAsk = s.stage;
  if (text) {
    await admin.from("aki_messages").insert({ session_id: s.id, user_id: uid, role: "user", text, stage: stageAtAsk, crisis: !!hit || s.crisis });
  } else if (justPicked) {
    await admin.from("aki_messages").insert({ session_id: s.id, user_id: uid, role: "note", text: `[이용자가 화면에서 '${k()!.name}' 대화를 골랐다]`, stage: 0 });
  }
  // 대화 제목은 이용자의 첫 말에서 가져온다. 위기 신호가 있는 말은 제목으로 쓰지 않는다.
  const kindNames = Object.values(KINDS).map((x) => x.name);
  if (text && (s.title === "" || kindNames.includes(s.title))) s.title = hit ? (k()?.name ?? "이야기") : text.slice(0, 30);

  const rows = await history(s.id);
  const contents = toContents(rows, s);
  const expectClosing = directives.some((d) => d.includes("<<끝>>을 쓴다"));

  // 6) 흘려보내기(SSE)
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctl) {
      const send = (o: unknown) => ctl.enqueue(enc.encode(`data: ${JSON.stringify(o)}\n\n`));
      send({ type: "session", session: publicState(s) });
      if (hit) send({ type: "safety", region });

      const attempt = async (extra: string[]) => {
        let full = "", sent = 0;
        for await (const piece of geminiStream(systemText(ctx, s, [...directives, ...extra]), contents)) {
          full += piece;
          // 표시를 뺀 글만, 덜 닫힌 '<<' 는 남겨 두고 보낸다
          let clean = full.replace(/<<[^>]*>>/g, "");
          const open = clean.lastIndexOf("<");
          if (open >= 0 && !clean.slice(open).includes(">")) clean = clean.slice(0, open);
          clean = clean.replace(/^\s+/, "");
          if (clean.length > sent) { send({ type: "delta", text: clean.slice(sent) }); sent = clean.length; }
        }
        return full;
      };

      try {
        let raw = await attempt([]);
        const closing = hasEnd(raw) || expectClosing;
        let probs = formatProblems(raw, { closing, crisis: s.crisis });
        if (probs.length) {
          send({ type: "replace" });
          raw = await attempt([`방금 만든 답이 형식 규칙을 어겼다(${probs.join(", ")}). 질문은 하나, 전체 2~3문장, 이모지·목록 기호 없이 너의 한 차례 말만 다시 쓴다.`]);
          probs = formatProblems(raw, { closing: hasEnd(raw) || expectClosing, crisis: s.crisis });
          if (probs.length) await admin.from("aki_format_log").insert({ session_id: s.id, problems: probs });
        }
        const reply = stripMarkers(raw);

        // 7) 다음 단계 정하기(서버 값이 기준, 모델 표시는 참고)
        const total = k()?.total ?? 0;
        let next = { ...s };
        if (s.crisis) {
          next.ended = false;
        } else if (hasEnd(raw)) {
          next.ended = true;
        } else if (total) {
          const m = markerStage(raw);
          const lo = justPicked ? 1 : Math.max(1, s.stage);
          const hi = justPicked ? 2 : Math.min(total, Math.max(1, s.stage) + 1);
          const forced = directives.some((d) => d.includes("넘어가")) ? Math.min(total, s.stage + 1) : lo;
          const stage = Math.max(forced, Math.min(hi, Math.max(lo, m ?? lo)));
          const countsAsk = !RE_ASK_MEANING.test(text);
          next.stage_count = stage === s.stage ? s.stage_count + (countsAsk ? 1 : 0) : 1;
          next.stage = stage;
        }
        await admin.from("aki_messages").insert({ session_id: s.id, user_id: uid, role: "aki", text: reply, stage: next.stage, crisis: s.crisis });
        await admin.from("chat_sessions").update({
          kind: next.kind, stage: next.stage, stage_count: next.stage_count, ended: next.ended,
          crisis: next.crisis, crisis_region: next.crisis_region, title: next.title,
        }).eq("id", s.id);
        send({ type: "done", text: reply, session: publicState(next) });
      } catch (e) {
        console.error(e);
        send({ type: "error", message: modelMessage(e) });
      }
      ctl.close();
    },
  });
  return new Response(stream, { headers: { ...cors(req), "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache" } });
}

// ── 오늘의 카드 ─────────────────────────────────────────────
const CARD_FIELDS = ["line", "felt", "pulls", "fact", "thought", "value", "valueQ", "clearer", "next", "closing", "closest", "safety"];
function cardShapeOk(c: unknown): c is Record<string, unknown> {
  if (!c || typeof c !== "object" || Array.isArray(c)) return false;
  const o = c as Record<string, unknown>;
  for (const f of CARD_FIELDS) if (!(f in o)) return false;
  if (!Array.isArray(o.pulls)) return false;
  for (const f of CARD_FIELDS) if (f !== "pulls" && f !== "safety" && typeof o[f] !== "string") return false;
  return typeof o.safety === "boolean";
}
function parseCard(t: string): Record<string, unknown> | null {
  const m = t.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { const j = JSON.parse(m[0]); return cardShapeOk(j) ? j : null; } catch { return null; }
}
// 카드 칸의 말이 이용자의 말에 실제로 나왔는지(두 글자 묶음이 얼마나 겹치는지)로 확인한다.
function bigrams(t: string): Set<string> {
  const s = t.replace(/[^\p{L}\p{N}]/gu, "");
  const out = new Set<string>();
  for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
  return out;
}
function grounded(field: string, source: Set<string>): boolean {
  const b = bigrams(field);
  if (b.size === 0) return true;
  let hit = 0;
  b.forEach((x) => { if (source.has(x)) hit++; });
  return hit / b.size >= 0.3;
}

async function card(req: Request, uid: string, body: Record<string, unknown>) {
  const { data: s } = await admin.from("chat_sessions").select().eq("id", String(body.session_id ?? "")).eq("user_id", uid).maybeSingle();
  if (!s) return json(req, { error: "대화를 찾지 못했어요." }, 404);
  const ctx = await loadCtx(uid);
  const rows = await history(s.id);
  // 위기 안내가 나간 대목은 카드 재료에 넣지 않는다.
  const safeRows = rows.map((r) => (r.crisis ? { ...r, text: "(기록하지 않는 대목)" } : r));
  const contents = toContents(safeRows, s as SessionRow);
  const values = ctx.values.length ? ctx.values.join(", ") : "아직 적지 않음";
  const prompt = CARD.replace(/\[위 설정과 같게\]\s*$/, values);
  contents.push({ role: "user", parts: [{ text: prompt }] });
  if (contents.length >= 2 && contents[contents.length - 2].role === "user") {
    // 마지막이 이용자 말이면 카드 지시를 같은 차례에 붙인다(역할이 번갈아야 한다)
    const last = contents.pop()!;
    contents[contents.length - 1].parts.push(...last.parts);
  }

  let c = parseCard(await geminiOnce("", contents, true));
  if (!c) c = parseCard(await geminiOnce("", [...contents, { role: "model", parts: [{ text: "{}" }] }, { role: "user", parts: [{ text: "형식이 맞지 않았다. 위에서 정한 칸을 모두 가진 JSON 하나만 다시 출력한다." }] }], true));
  if (!c) return json(req, { error: "카드를 만들지 못했어요. 잠시 뒤 다시 눌러 주세요." }, 502);

  const userText = rows.filter((r) => r.role === "user" && !r.crisis).map((r) => r.text).join(" ");
  const src = bigrams(userText);
  const blanked: string[] = [];
  for (const f of ["felt", "fact", "thought", "value", "next"]) {
    const v = String(c[f] ?? "");
    if (v && !grounded(v, src)) { c[f] = ""; blanked.push(f); }
  }
  c.pulls = (c.pulls as { label?: string; why?: string }[]).slice(0, 3)
    .filter((p) => p && p.label && p.why && grounded(p.why, src));
  if ((c.pulls as unknown[]).length < 2) c.pulls = [];
  c.safety = Boolean(c.safety) || Boolean(s.crisis);

  const { data: saved, error } = await admin.from("aki_cards")
    .insert({ user_id: uid, session_id: s.id, kind: s.kind, card: c, safety: c.safety }).select().single();
  if (error) throw error;
  // 위기 대목의 글은 카드를 만든 뒤 지운다(횟수는 aki_usage 에만 남아 있다).
  if (rows.some((r) => r.crisis)) await admin.from("aki_messages").update({ text: "" }).eq("session_id", s.id).eq("crisis", true);
  return json(req, { card: saved, blanked });
}

// ── 이번 주 돌아보기 ─────────────────────────────────────────
// 아래 지시문은 주신 두 프롬프트에 없는 새 문구다. 풀 리퀘스트 설명에 적어 두었다.
const WEEKLY_PROMPT = [
  "아래는 이용자가 지난 7일 동안 '나다움 대화'에서 남긴 카드다.",
  "이번 주 돌아보기를 두세 문장으로 쓴다. 이용자의 단어를 그대로 쓴다.",
  "단정하지 말고 '~처럼 보여요' 정도로만 말한다. 진단, 조언, 칭찬, 점수, 다른 사람과의 비교, 유형 이름은 쓰지 않는다.",
  "이모지, 목록 기호, 표를 쓰지 않는다. 글만 출력한다.",
].join("\n");

async function weekly(req: Request, uid: string) {
  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  const { data: cards } = await admin.from("aki_cards").select("card, after_note, created_at")
    .eq("user_id", uid).eq("saved", true).eq("safety", false).gte("created_at", since).order("created_at");
  if (!cards || cards.length < 2) return json(req, { text: "", count: cards?.length ?? 0 });
  const ctx = await loadCtx(uid);
  const lines = cards.map((c, i) =>
    `${i + 1}. 한 줄: ${c.card?.line ?? ""} / 꺼낸 마음: ${c.card?.felt ?? ""} / 지키고 싶은 것: ${c.card?.value ?? ""} / 다음에 해 볼 일: ${c.card?.next ?? ""} / 그 뒤 어땠는지: ${c.after_note ?? ""}`);
  const tone = ctx.settings.tone === "casual" ? "반말(친구처럼 편하게, 예의 있게)" : "존댓말(부드러운 해요체)";
  const text = (await geminiOnce(`${WEEKLY_PROMPT}\n말투: ${tone}`, [{ role: "user", parts: [{ text: lines.join("\n") }] }])).trim();
  return json(req, { text: stripMarkers(text), count: cards.length });
}

// '이전 답변 수정': 이용자의 마지막 말과 그 뒤의 답을 지우고 그때 단계로 되돌린다.
async function undoLast(req: Request, uid: string, body: Record<string, unknown>) {
  const sid = String(body.session_id ?? "");
  const { data: s } = await admin.from("chat_sessions").select().eq("id", sid).eq("user_id", uid).maybeSingle();
  if (!s) return json(req, { error: "대화를 찾지 못했어요." }, 404);
  const { data: last } = await admin.from("aki_messages").select("id, text, stage, crisis")
    .eq("session_id", sid).eq("role", "user").order("id", { ascending: false }).limit(1).maybeSingle();
  if (!last) return json(req, { error: "고칠 답이 없어요." }, 400);
  await admin.from("aki_messages").delete().eq("session_id", sid).gte("id", last.id);
  const back = { stage: last.stage ?? s.stage, stage_count: Math.max(1, (s.stage_count ?? 1) - (s.stage === last.stage ? 1 : 0)), ended: false };
  await admin.from("chat_sessions").update(back).eq("id", sid);
  return json(req, { text: last.crisis ? "" : last.text, session: publicState({ ...(s as SessionRow), ...back }) });
}

async function deleteAll(req: Request, uid: string) {
  await admin.from("aki_cards").delete().eq("user_id", uid);
  await admin.from("chat_sessions").delete().eq("user_id", uid);
  await admin.from("aki_profile").delete().eq("user_id", uid);
  await admin.from("aki_usage").delete().eq("user_id", uid);
  return json(req, { ok: true });
}
