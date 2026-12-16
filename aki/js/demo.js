// 화면 확인용 가짜 저장소·서버. localhost 에서 ?demo=1 을 붙였을 때만 쓰인다(배포 사이트에서는 켜지지 않는다).
// 답은 미리 적어 둔 예시(선우)이고 AI를 부르지 않는다.
const db = { profile: { values: [], settings: {}, dismissed: false }, sessions: [], msgs: [], cards: [] };
const KN = { evening: ['저녁 하루 점검', 4], quick: ['빠른 멈춤', 3], big: ['큰 결정 상담', 7] };
const FIRST = { evening: '오늘 하루를 한 줄로 적으면요?', quick: '지금 앞에 둔 결정이 뭐예요? 원하는 걸 한 문장으로 말해 주세요.', big: '어떤 결정을 앞두고 있어요? 원하는 쪽과 걱정되는 쪽을 따로 적어 볼까요?' };
const SCRIPT = [
  '친구의 새 차를 보고 마음이 가라앉으셨군요. 그 마음은 부러움에 가까워요, 초라함에 가까워요?',
  '부러움과 초라함이 같이 있었군요. 차를 갖고 싶은 마음은 언제 처음 생겼는지 기억나세요?',
  '두 쪽 다 이유가 있어서 쉽게 정해지지 않는 거예요. 오늘 정하지 않아도 돼요. 오늘은 여기까지 할게요.',
];
const id = () => Math.random().toString(36).slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const pub = (s) => ({ id: s.id, kind: s.kind, kindName: KN[s.kind]?.[0] || '', stage: s.stage, total: KN[s.kind]?.[1] || 0, ended: s.ended, crisis: s.crisis, region: s.crisis_region, title: s.title });

export const store = {
  init: async () => null,
  signIn: async () => ({ id: 'demo', app_metadata: { aki_human_at: 'demo' } }),
  isHuman: () => true,
  getProfile: async () => structuredClone(db.profile),
  saveProfile: async (p) => { db.profile = structuredClone(p); },
  recentSessions: async () => [...db.sessions].reverse(),
  sessionById: async (i) => db.sessions.find((s) => s.id === i),
  messages: async (i) => db.msgs.filter((m) => m.sid === i),
  savedCards: async () => db.cards.filter((c) => c.saved).reverse(),
  cardForSession: async (i) => db.cards.find((c) => c.session_id === i),
  updateCard: async (i, p) => Object.assign(db.cards.find((c) => c.id === i), p),
  deleteCard: async (i) => { db.cards = db.cards.filter((c) => c.id !== i); },
  exportAll: async () => structuredClone(db),
};

export const engine = {
  async call(action, p) {
    await wait(300);
    if (action === 'begin') {
      const s = { id: id(), kind: p.kind, stage: 1, ended: false, crisis: false, title: KN[p.kind][0], n: 0 };
      db.sessions.push(s);
      db.msgs.push({ sid: s.id, role: 'aki', text: FIRST[p.kind] });
      return { session: pub(s), reply: FIRST[p.kind] };
    }
    if (action === 'card') {
      const c = { id: id(), session_id: p.session_id, kind: 'quick', saved: false, safety: false, created_at: new Date().toISOString(), after_note: '',
        card: { line: '새 차를 보고 든 부러움과 초라함 사이', felt: '친구의 새 차를 보고 마음이 가라앉았다', pulls: [], fact: '친구가 새 차를 샀다', thought: '나만 뒤처진 것 같다', value: '', valueQ: '차가 생기면 나에게 정말 달라지는 건 무엇일까?', clearer: '', next: '이번 주말에 지금 차로 다녀 보고 불편한 점 적기', closing: '두 마음 다 이유가 있어서 쉽게 정해지지 않아요. 오늘 정하지 않아도 돼요.', closest: '', safety: false } };
      db.cards.push(c);
      return { card: c };
    }
    if (action === 'weekly') return { text: '이번 주에는 남과 나를 견주는 마음을 자주 꺼내신 것처럼 보여요.' };
    if (action === 'undo_last') return { text: '', session: pub(db.sessions.at(-1)) };
    return { ok: true };
  },
  async chat(p, on) {
    let s = db.sessions.find((x) => x.id === p.session_id);
    if (!s) { s = { id: id(), kind: 'quick', stage: 1, ended: false, crisis: false, title: (p.text || '').slice(0, 30), n: 0 }; db.sessions.push(s); }
    if (p.text) db.msgs.push({ sid: s.id, role: 'user', text: p.text });
    if (/죽고\s*싶/.test(p.text || '')) { s.crisis = true; s.crisis_region = 'kr'; on.safety?.({ region: 'kr' }); }
    on.session?.({ session: pub(s) });
    const text = s.crisis ? '그 말을 들으니 걱정돼요. 화면 위에 연락처를 띄워 두었어요. 지금 안전한 곳에 있어요?' : SCRIPT[Math.min(s.n, 2)];
    await wait(500);
    for (const ch of text.match(/.{1,3}/gs)) { on.delta?.({ text: ch }); await wait(25); }
    if (!s.crisis) { s.n++; s.stage = Math.min(3, s.stage + 1); if (s.n >= 3) s.ended = true; }
    db.msgs.push({ sid: s.id, role: 'aki', text });
    on.done?.({ text, session: pub(s) });
  },
};
