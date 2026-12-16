// 아키 화면 진행. 저장(store)과 서버 호출(engine)은 따로 있어 바꿔 끼울 수 있다.
import { safetyPanel, contactList, CONTACTS } from './safety.js';
import { cardHtml, searchText, saveImage, dateText } from './card.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 내 컴퓨터에서 화면만 볼 때: http://localhost:8080/aki/?demo=1 (사이트에서는 켜지지 않는다)
const DEMO = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('demo');
let store, engine;

const FACE = 'assets/AKI-Face-Closeup-web.png';
const KIND_NAME = { evening: '저녁 하루 점검', quick: '빠른 멈춤', big: '큰 결정 상담' };
const PH_FIRST = '고민되는 선택을 편하게 이야기해 주세요.';
const PH_CHAT = '편하게 이야기해 주세요.';
const FS = { m: 1, l: 1.12, xl: 1.25 };

const S = {
  ready: false,
  busy: false,
  session: null,        // { id, kind, kindName, stage, total, ended, crisis, region, title }
  profile: { values: [], settings: {}, dismissed: false },
  cards: [],
  filter: '',
};
const set = () => ({
  name: '아키', tone: 'formal', fontSize: 'm', motion: 'on',
  region: /^Australia\//.test(Intl.DateTimeFormat().resolvedOptions().timeZone || '') ? 'au' : 'kr',
  memory: true,
  ...S.profile.settings,
});

// ── 시작 ─────────────────────────────────────
boot();
async function boot() {
  applySettings(JSON.parse(localStorage.getItem('aki.settings') || '{}'));
  bindUi();
  fitViewport();
  try {
    if (DEMO) ({ store, engine } = await import('./demo.js'));
    else { store = await import('./store.js'); engine = await import('./engine.js'); }
    const user = await store.init();
    if (user) {
      S.profile = await store.getProfile();
      applySettings(S.profile.settings);
    }
    // 만 19세 확인과 사람 확인을 모두 마친 계정만 바로 시작한다. 하나라도 없으면 첫 화면 확인을 다시 받는다.
    if (user && S.profile.settings.age19_at && store.isHuman(user)) await ready();
    else ageGate(true);
  } catch (e) {
    console.error(e);
    gate(bootMessage(e));
  }
}

async function ready() {
  S.ready = true;
  renderValues();
  await renderRecent();
  updateSend();
}
function bootMessage(e) {
  if (e.code === 'anon') return '지금은 대화를 시작할 수 없어요. 관리자가 Supabase에서 익명 로그인을 켜야 해요.';
  if (e.code === 'captcha') return e.message || '사람 확인을 마치지 못했어요. 새로 고친 뒤 다시 해 주세요.';
  return '지금은 아키와 연결할 수 없어요. 잠시 뒤 새로 고쳐 주세요.';
}

// 만 19세 이상 확인(처음 한 번). 확인 전에는 대화를 시작하지 않고, 익명 계정도 만들지 않는다.
function ageGate(on) {
  if (on) S.ready = false;
  $('#ageGate').hidden = !on;
  document.body.classList.toggle('age-wait', on);
  $('#input').disabled = on;
  $('#input').placeholder = on ? '먼저 만 19세 이상인지 확인해 주세요.' : PH_FIRST;
  $$('#capsules button').forEach((b) => (b.disabled = on));
  updateSend();
}
async function confirmAge() {
  const btn = $('#ageGo');
  btn.disabled = true;
  try {
    await store.signIn($('#captchaBox'));
    S.profile = await store.getProfile();
    S.profile.settings = { ...S.profile.settings, age19_at: new Date().toISOString() };
    await store.saveProfile(S.profile);
    applySettings(S.profile.settings);
    ageGate(false);
    await ready();
    $('#input').focus({ preventScroll: true });
  } catch (e) {
    console.error(e);
    btn.disabled = !$('#ageOk').checked;
    toast(e.code === 'captcha' || e.code === 'anon' ? bootMessage(e) : '확인을 저장하지 못했어요. 다시 눌러 주세요.');
  }
}

function gate(text) {
  $('#thread').innerHTML = `<div class="gate">${esc(text)}</div>`;
  $('#input').disabled = true;
  $('#send').disabled = true;
  $$('#capsules button').forEach((b) => (b.disabled = true));
}

// ── 화면 묶기 ─────────────────────────────────
function bindUi() {
  $$('.menu-item[data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
  $$('[data-goto]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.goto)));
  $('#openSide').addEventListener('click', () => document.body.classList.add('side-open'));
  $('#sideClose').addEventListener('click', closeSide);
  $('#scrim').addEventListener('click', closeSide);
  $('#newChat').addEventListener('click', newChat);
  $('#renameBtn').addEventListener('click', renameDialog);
  $('#setName').addEventListener('click', renameDialog);

  const input = $('#input');
  input.addEventListener('input', () => { grow(); updateSend(); listening(); });
  input.addEventListener('focus', listening);
  input.addEventListener('blur', () => document.body.classList.remove('listening'));
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey) return;
    if (e.isComposing || e.keyCode === 229) return; // 한글 조합 중에는 보내지 않는다
    e.preventDefault();
    submit();
  });
  $('#composer').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  $('#ageOk').addEventListener('change', () => ($('#ageGo').disabled = !$('#ageOk').checked));
  $('#ageGo').addEventListener('click', confirmAge);
  $$('#capsules [data-kind]').forEach((b) => b.addEventListener('click', () => begin(b.dataset.kind)));
  $$('#helpers [data-say]').forEach((b) => b.addEventListener('click', () => send(b.dataset.say)));
  $('#helpers [data-act="undo"]').addEventListener('click', undoLast);

  // 우선가치 화면
  $('#vAdd').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = $('#vInput').value.trim();
    if (!v) return;
    S.profile.values = [...S.profile.values, v];
    $('#vInput').value = '';
    await persistProfile();
    renderValues();
  });

  // 기록 화면
  $('#recSearch').addEventListener('input', renderCards);
  $$('#recFilter button').forEach((b) => b.addEventListener('click', () => {
    $$('#recFilter button').forEach((x) => x.classList.toggle('on', x === b));
    S.filter = b.dataset.k;
    renderCards();
  }));

  // 설정 화면
  $$('.seg').forEach((seg) => seg.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const key = seg.dataset.key;
    const v = key === 'memory' ? b.dataset.v === 'on' : b.dataset.v;
    S.profile.settings = { ...S.profile.settings, [key]: v };
    applySettings(S.profile.settings);
    await persistProfile();
    toast('바꿨어요.');
  }));
  $('#exportBtn').addEventListener('click', exportData);
  $('#wipeBtn').addEventListener('click', wipeDialog);
  $('#helpContacts').innerHTML = Object.keys(CONTACTS)
    .map((k) => `<article class="panel"><h2>${esc(CONTACTS[k].label)}</h2>${contactList(k)}</article>`).join('');
}

function setView(name) {
  $$('.view').forEach((v) => v.classList.toggle('on', v.id === 'view-' + name));
  $$('.menu-item[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === name));
  closeSide();
  if (name === 'records') loadRecords();
  if (name === 'values') renderValues();
  if (name === 'chat') setTimeout(() => $('#input').focus({ preventScroll: true }), 50);
}
function closeSide() { document.body.classList.remove('side-open'); }

function applySettings(s) {
  const st = { ...set(), ...s };
  localStorage.setItem('aki.settings', JSON.stringify(st));
  document.documentElement.style.setProperty('--fs', FS[st.fontSize] || 1);
  document.body.classList.toggle('no-motion', st.motion === 'off');
  $$('.js-name').forEach((el) => (el.textContent = st.name));
  document.title = `${st.name}와 대화 · 나다움설계`;
  $('.menu-item[data-view="chat"] .m-name').textContent = `${st.name}와 대화`;
  $$('.seg').forEach((seg) => {
    const cur = seg.dataset.key === 'memory' ? (st.memory === false ? 'off' : 'on') : String(st[seg.dataset.key]);
    $$('button', seg).forEach((b) => b.classList.toggle('on', b.dataset.v === cur));
  });
}
async function persistProfile() {
  try { await store.saveProfile(S.profile); } catch (e) { console.error(e); toast('저장하지 못했어요. 다시 해 주세요.'); }
}

// 휴대폰 키보드가 입력창을 가리지 않게, 보이는 높이에 맞춘다.
function fitViewport() {
  const vv = window.visualViewport;
  const fit = () => {
    document.documentElement.style.setProperty('--vh', (vv ? vv.height : window.innerHeight) + 'px');
    if (document.body.classList.contains('chatting')) toBottom();
  };
  (vv || window).addEventListener('resize', fit);
  fit();
}

function grow() {
  const t = $('#input');
  t.style.height = 'auto';
  t.style.height = Math.min(t.scrollHeight, window.innerHeight * 0.4) + 'px';
}
function updateSend() { $('#send').disabled = !S.ready || S.busy || !$('#input').value.trim(); }
function listening() { document.body.classList.toggle('listening', document.activeElement === $('#input') && !!$('#input').value.trim()); }
function toast(t) {
  const el = $('#toast');
  el.textContent = t;
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.hidden = true), 2600);
}
function toBottom() { const sc = $('#chatScroll'); sc.scrollTop = sc.scrollHeight; }

// ── 대화 ─────────────────────────────────────
function enterChat() {
  document.body.classList.remove('first');
  document.body.classList.add('chatting');
  $('#heroImg').classList.remove('float');
  $('#input').placeholder = PH_CHAT;
  $('#helpers').hidden = false;
}
function newChat() {
  S.session = null;
  $('#thread').innerHTML = '';
  $('#progress').hidden = true;
  $('#helpers').hidden = true;
  $('#safety').hidden = true;
  document.body.classList.add('first');
  document.body.classList.remove('chatting');
  $('#heroImg').classList.add('float');
  $('#input').placeholder = $('#ageGate').hidden ? PH_FIRST : '먼저 만 19세 이상인지 확인해 주세요.';
  $$('#recentList button').forEach((b) => b.classList.remove('on'));
  setView('chat');
}

function addMsg(role, text) {
  const el = document.createElement('div');
  el.className = 'msg ' + role;
  if (role === 'aki') {
    el.innerHTML = `<span class="av-wrap"><img class="av" src="${FACE}" alt=""></span><div class="bubble"></div>`;
  } else {
    el.innerHTML = '<div class="bubble"></div>';
  }
  $('.bubble', el).textContent = text || '';
  $('#thread').appendChild(el);
  toBottom();
  return el;
}

function progress() {
  const s = S.session;
  if (!s || !s.total || s.crisis) { $('#progress').hidden = true; return; }
  $('#progress').hidden = false;
  $('#pKind').textContent = s.kindName;
  const now = s.ended ? s.total + 1 : s.stage;
  $('#pDots').innerHTML = Array.from({ length: s.total }, (_, i) =>
    `<i class="${i + 1 < now ? 'done' : i + 1 === now ? 'now' : ''}"></i>`).join('');
  $('#pSr').textContent = s.ended ? '마무리했어요' : `${s.total}번 가운데 ${s.stage}번째`;
}

function showSafety(region) {
  const el = $('#safety');
  el.innerHTML = safetyPanel(region || set().region);
  el.hidden = false;
}

function setSession(s) {
  S.session = s;
  progress();
  if (s?.crisis) showSafety(s.region);
}

async function begin(kind) {
  if (!S.ready || S.busy) return;
  S.busy = true;
  enterChat();
  $('#thread').innerHTML = '';
  $('#safety').hidden = true;
  try {
    const r = await engine.call('begin', { kind });
    setSession(r.session);
    addMsg('aki', r.reply);
    await renderRecent();
  } catch (e) {
    addMsg('aki', e.message).classList.add('err');
  }
  S.busy = false;
  updateSend();
  $('#input').focus({ preventScroll: true });
}

function submit() {
  const t = $('#input').value.trim();
  if (!t || S.busy || !S.ready) return;
  $('#input').value = '';
  grow();
  send(t);
}

async function send(text, kind) {
  if (!S.ready || S.busy) return;
  S.busy = true;
  updateSend();
  enterChat();
  $$('.chips').forEach((c) => c.remove());
  if (text) addMsg('user', text);
  const el = addMsg('aki', '');
  el.classList.add('typing');
  $('.av-wrap', el).classList.add('thinking');
  const bubble = $('.bubble', el);
  let failed = false;
  try {
    await engine.chat({ session_id: S.session?.id, text: text || '', kind: kind || undefined }, {
      session: (ev) => setSession(ev.session),
      safety: (ev) => showSafety(ev.region),
      delta: (ev) => { $('.av-wrap', el).classList.remove('thinking'); bubble.textContent += ev.text; toBottom(); },
      replace: () => { bubble.textContent = ''; $('.av-wrap', el).classList.add('thinking'); },
      done: (ev) => { bubble.textContent = ev.text; setSession(ev.session); },
      error: (ev) => { failed = true; bubble.textContent = ev.message; el.classList.add('err'); },
    });
  } catch (e) {
    failed = true;
    bubble.textContent = e.message;
    el.classList.add('err');
    if (text && !e.body?.limited) $('#input').value = text; // 보내지 못한 말은 입력창에 돌려놓는다
  }
  el.classList.remove('typing');
  $('.av-wrap', el).classList.remove('thinking');
  S.busy = false;
  updateSend();
  toBottom();
  await renderRecent();
  if (failed) return;
  const s = S.session;
  if (s && s.kind === 'open' && !s.ended && !s.crisis) kindChips();
  if (s && s.ended) await finish();
}

// 첫 화면에서 자유롭게 쓴 뒤 아키가 대화 종류를 물으면, 그 아래에 고르는 버튼을 보여 준다.
function kindChips() {
  const box = document.createElement('div');
  box.className = 'chips';
  box.innerHTML = Object.entries(KIND_NAME).map(([k, n]) => `<button class="chip" data-k="${k}">${n}</button>`).join('');
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    $$('button', box).forEach((x) => (x.disabled = true));
    send('', b.dataset.k);
  });
  $('#thread').appendChild(box);
  toBottom();
}

async function undoLast() {
  if (!S.session || S.busy) return;
  try {
    const r = await engine.call('undo_last', { session_id: S.session.id });
    const msgs = $$('#thread .msg');
    const lastUser = msgs.map((m) => m.classList.contains('user')).lastIndexOf(true);
    if (lastUser >= 0) msgs.slice(lastUser).forEach((m) => m.remove());
    $$('#thread .card, #thread .card-actions, #thread .offer, #thread .chips').forEach((x) => x.remove());
    setSession(r.session);
    $('#input').value = r.text || '';
    grow();
    updateSend();
    $('#input').focus();
  } catch (e) { toast(e.message); }
}

// ── 마무리와 카드 ─────────────────────────────
async function finish() {
  $('#helpers').hidden = true;
  const wait = addMsg('aki', '오늘 이야기를 카드로 정리하고 있어요.');
  $('.av-wrap', wait).classList.add('thinking');
  try {
    const r = await engine.call('card', { session_id: S.session.id });
    wait.remove();
    showCardInThread(r.card);
    maybeOfferValue(r.card);
  } catch (e) {
    $('.bubble', wait).textContent = e.message;
    $('.av-wrap', wait).classList.remove('thinking');
    const retry = document.createElement('div');
    retry.className = 'card-actions';
    retry.innerHTML = '<button class="btn">카드 다시 만들기</button>';
    retry.firstChild.addEventListener('click', () => { retry.remove(); wait.remove(); finish(); });
    $('#thread').appendChild(retry);
  }
  toBottom();
}

function showCardInThread(row) {
  const wrap = document.createElement('div');
  wrap.innerHTML = cardHtml(row, set().name);
  const card = wrap.firstElementChild;
  $('#thread').appendChild(card);
  const acts = document.createElement('div');
  acts.className = 'card-actions';
  acts.innerHTML = `<button class="btn primary" data-a="save" ${row.saved ? 'disabled' : ''}>${row.saved ? '저장했어요' : '나의 기록에 저장'}</button>
    <button class="btn" data-a="more">이어서 대화하기</button>
    <button class="btn" data-a="img">이미지로 저장</button>
    <button class="btn danger" data-a="del">삭제</button>`;
  acts.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const a = b.dataset.a;
    if (a === 'save') {
      try { await store.updateCard(row.id, { saved: true }); row.saved = true; b.textContent = '저장했어요'; b.disabled = true; toast('나의 기록에 저장했어요.'); } catch { toast('저장하지 못했어요.'); }
    } else if (a === 'more') {
      $('#helpers').hidden = false;
      $('#input').focus();
    } else if (a === 'img') {
      try { await saveImage(card, row.created_at); } catch (err) { toast(err.message); }
    } else if (a === 'del') {
      if (!(await confirmDlg('이 카드를 지울까요?', '지운 카드는 되살릴 수 없어요.', '지우기'))) return;
      try { await store.deleteCard(row.id); card.remove(); acts.remove(); toast('카드를 지웠어요.'); } catch { toast('지우지 못했어요.'); }
    }
  });
  $('#thread').appendChild(acts);
}

// 첫 대화를 마친 뒤 한 번만 묻는다. '다음에 할게요'를 누르면 다시 묻지 않는다.
function maybeOfferValue(row) {
  if (S.profile.values.length || S.profile.dismissed) return;
  const guess = (row.card?.value || '').trim();
  const box = document.createElement('div');
  box.className = 'offer';
  box.innerHTML = `<p>오늘 이야기에서 소중하게 여긴 것을 나의 우선가치로 남겨 볼까요? 다음에 선택이 고민될 때 함께 살펴볼 수 있어요. 언제든 새로 만들거나 바꿀 수 있습니다.</p>
    <label class="sr" for="offerIn">우선가치</label>
    <input id="offerIn" maxlength="40" value="${esc(guess)}" ${guess ? 'readonly' : ''} placeholder="예: 가까운 사람들과 보내는 시간">
    <div class="row"><button class="btn primary" data-a="save">우선가치로 저장</button><button class="btn" data-a="edit">직접 수정하기</button><button class="btn" data-a="later">다음에 할게요</button></div>`;
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const inp = $('#offerIn', box);
    if (b.dataset.a === 'edit') { inp.readOnly = false; inp.focus(); inp.select(); return; }
    if (b.dataset.a === 'later') {
      S.profile.dismissed = true;
      await persistProfile();
      box.remove();
      return;
    }
    const v = inp.value.trim();
    if (!v) { inp.readOnly = false; inp.focus(); toast('남길 말을 적어 주세요.'); return; }
    S.profile.values = [v];
    await persistProfile();
    renderValues();
    box.innerHTML = `<p>'${esc(v)}'을(를) 나의 우선가치로 남겼어요. 나의 우선가치에서 언제든 바꿀 수 있어요.</p>`;
  });
  $('#thread').appendChild(box);
}

// ── 최근 대화 ───────────────────────────────
async function renderRecent() {
  if (!S.ready) return;
  const list = await store.recentSessions();
  const ul = $('#recentList');
  if (!list.length) { ul.innerHTML = '<li class="recent-empty">아직 대화가 없어요.</li>'; return; }
  ul.innerHTML = list.map((s) => `<li><button data-id="${esc(s.id)}" class="${S.session?.id === s.id ? 'on' : ''}" title="${esc(s.title)}">${esc(s.title || KIND_NAME[s.kind] || '이야기')}</button></li>`).join('');
  $$('button', ul).forEach((b) => b.addEventListener('click', () => openSession(b.dataset.id)));
}

async function openSession(id) {
  if (S.busy) return;
  setView('chat');
  const row = await store.sessionById(id);
  if (!row) { toast('대화를 찾지 못했어요. 90일이 지난 대화는 카드만 남아요.'); await renderRecent(); return; }
  enterChat();
  $('#thread').innerHTML = '';
  $('#safety').hidden = true;
  const total = { evening: 4, quick: 3, big: 7 }[row.kind] || 0;
  setSession({ id: row.id, kind: row.kind, kindName: KIND_NAME[row.kind] || '', stage: row.stage, total, ended: row.ended, crisis: row.crisis, region: row.crisis_region, title: row.title });
  for (const m of await store.messages(id)) {
    if (m.crisis && !m.text) continue; // 위기 대목은 기록하지 않는다
    addMsg(m.role === 'aki' ? 'aki' : 'user', m.text);
  }
  if (row.ended) {
    const c = await store.cardForSession(id);
    if (c) showCardInThread(c);
    $('#helpers').hidden = true;
  } else if (row.kind === 'open') kindChips();
  $$('#recentList button').forEach((b) => b.classList.toggle('on', b.dataset.id === id));
  toBottom();
}

// ── 우선가치 ─────────────────────────────────
function renderValues() {
  const vs = S.profile.values;
  const row = $('#valueRow');
  row.hidden = !vs.length;
  row.innerHTML = vs.map((v, i) => `<span class="vcap ${i === 0 ? 'main' : ''}">${esc(v)}</span>`).join('') + (vs.length ? '<button class="link" data-goto="values">수정</button>' : '');
  $('[data-goto]', row)?.addEventListener('click', () => setView('values'));
  $('#recValues').innerHTML = vs.length ? vs.map((v, i) => `<span class="vcap ${i === 0 ? 'main' : ''}">${esc(v)}</span>`).join('') : '<span class="muted">아직 적지 않았어요.</span>';
  const ul = $('#vList');
  ul.innerHTML = vs.length ? vs.map((v, i) => `<li class="${i === 0 ? 'main' : ''}"><span class="v-t">${esc(v)}</span>
      ${i > 0 ? `<button class="btn small" data-a="up" data-i="${i}">맨 앞으로</button>` : ''}
      <button class="btn small" data-a="edit" data-i="${i}">고치기</button>
      <button class="btn small danger" data-a="del" data-i="${i}">지우기</button></li>`).join('')
    : '<li class="muted">아직 적은 우선가치가 없어요. 아래에 적거나, 아키와 이야기를 마친 뒤 남길 수 있어요.</li>';
  $$('button', ul).forEach((b) => b.addEventListener('click', async () => {
    const i = Number(b.dataset.i);
    const list = [...S.profile.values];
    if (b.dataset.a === 'up') { const [v] = list.splice(i, 1); list.unshift(v); }
    if (b.dataset.a === 'del') list.splice(i, 1);
    if (b.dataset.a === 'edit') {
      const v = await promptDlg('우선가치 고치기', '', list[i], 40);
      if (v == null || !v.trim()) return;
      list[i] = v.trim();
    }
    S.profile.values = list;
    await persistProfile();
    renderValues();
  }));
}

// ── 나의 기록 ───────────────────────────────
async function loadRecords() {
  if (!S.ready) return;
  S.cards = await store.savedCards();
  renderCards();
  renderAfter();
  const week = S.cards.filter((c) => Date.now() - new Date(c.created_at) < 7 * 864e5 && !c.safety);
  if (week.length >= 2) {
    $('#weekText').textContent = '돌아보는 글을 만들고 있어요.';
    try {
      const r = await engine.call('weekly');
      $('#weekText').textContent = r.text || '이번 주 카드를 함께 돌아볼 글을 만들지 못했어요.';
    } catch { $('#weekText').textContent = '지금은 돌아보기를 만들 수 없어요.'; }
  } else {
    $('#weekText').textContent = '카드가 일주일에 두 장 이상 모이면 함께 돌아볼 수 있어요.';
  }
}
function renderCards() {
  const q = $('#recSearch').value.trim();
  const list = S.cards.filter((c) => (!S.filter || c.kind === S.filter) && (!q || searchText(c).includes(q)));
  $('#recList').innerHTML = list.length ? list.map((c) => `<button class="rec-item" data-id="${esc(c.id)}">
      <span class="r-d">${esc(dateText(c.created_at))}${KIND_NAME[c.kind] ? ' · ' + KIND_NAME[c.kind] : ''}</span>
      <span class="r-l">${esc(c.card?.line || '오늘의 카드')}</span>
      ${c.card?.next ? `<span class="r-n">다음에 해 볼 일: ${esc(c.card.next)}</span>` : ''}</button>`).join('')
    : `<p class="muted">${S.cards.length ? '찾는 카드가 없어요.' : '저장한 카드가 아직 없어요. 대화를 마치면 카드를 저장할 수 있어요.'}</p>`;
  $$('.rec-item').forEach((b) => b.addEventListener('click', () => cardDialog(S.cards.find((c) => c.id === b.dataset.id))));
}
function renderAfter() {
  const due = S.cards.filter((c) => c.card?.next && !c.after_note).slice(0, 4);
  const box = $('#afterList');
  box.innerHTML = due.length ? due.map((c) => `<button class="after-item" data-id="${esc(c.id)}">${esc(c.card.next)}<br><span class="muted">그 뒤 어땠는지 적어 보기</span></button>`).join('')
    : '다음에 해 볼 일을 정한 카드가 생기면 여기에 모여요.';
  $$('.after-item', box).forEach((b) => b.addEventListener('click', () => cardDialog(S.cards.find((c) => c.id === b.dataset.id), true)));
}

// ── 대화창들 ─────────────────────────────────
function openDlg(html) {
  const d = $('#dlg');
  $('#dlgIn').innerHTML = html;
  if (!d.open) d.showModal();
  return d;
}
function closeDlg() { $('#dlg').close(); }

function confirmDlg(title, text, ok) {
  return new Promise((res) => {
    openDlg(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="row"><button class="btn" data-r="0">그만두기</button><button class="btn danger" data-r="1">${esc(ok)}</button></div>`);
    $('#dlgIn').onclick = (e) => { const b = e.target.closest('[data-r]'); if (!b) return; closeDlg(); res(b.dataset.r === '1'); };
    $('#dlg').onclose = () => res(false);
  });
}
function promptDlg(title, text, value, max) {
  return new Promise((res) => {
    openDlg(`<h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}<form id="pf"><label class="sr" for="pv">${esc(title)}</label><input id="pv" maxlength="${max}" value="${esc(value)}"><div class="row"><button class="btn" type="button" data-r="0">그만두기</button><button class="btn primary" type="submit">저장</button></div></form>`);
    const inp = $('#pv');
    inp.focus(); inp.select();
    $('#pf').onsubmit = (e) => { e.preventDefault(); const v = inp.value; closeDlg(); res(v); };
    $('[data-r="0"]').onclick = () => { closeDlg(); res(null); };
    $('#dlg').onclose = () => res(null);
  });
}

async function renameDialog() {
  const v = await promptDlg('이름 바꾸기', '화면에서 부를 이름을 정해 주세요.', set().name, 12);
  if (v == null || !v.trim()) return;
  S.profile.settings = { ...S.profile.settings, name: v.trim() };
  applySettings(S.profile.settings);
  await persistProfile();
}

function cardDialog(row, focusAfter) {
  if (!row) return;
  openDlg(`${cardHtml(row, set().name)}
    <label class="sec-h" for="afterIn" style="display:block;font-size:16px;margin:16px 0 6px">그 뒤 어땠는지</label>
    <textarea id="afterIn" maxlength="600" placeholder="해 보니 어땠는지, 그 뒤 무엇이 달라졌는지 편하게 적어 주세요.">${esc(row.after_note || '')}</textarea>
    <div class="card-actions">
      <button class="btn primary" data-a="after">적은 내용 저장</button>
      <button class="btn" data-a="more">이어서 대화하기</button>
      <button class="btn" data-a="img">이미지로 저장</button>
      <button class="btn danger" data-a="del">삭제</button>
      <button class="btn" data-a="close">닫기</button>
    </div>`);
  if (focusAfter) $('#afterIn').focus();
  $('#dlgIn').onclick = async (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    if (a === 'close') closeDlg();
    if (a === 'after') {
      const v = $('#afterIn').value.trim();
      try { await store.updateCard(row.id, { after_note: v }); row.after_note = v; toast('저장했어요.'); renderAfter(); } catch { toast('저장하지 못했어요.'); }
    }
    if (a === 'img') { try { await saveImage($('#dlgIn .card'), row.created_at); } catch (err) { toast(err.message); } }
    if (a === 'more') {
      closeDlg();
      if (row.session_id) await openSession(row.session_id); else toast('대화 내용은 90일이 지나 지워졌어요. 카드만 남아 있어요.');
      $('#helpers').hidden = false;
    }
    if (a === 'del') {
      closeDlg();
      if (!(await confirmDlg('이 카드를 지울까요?', '지운 카드는 되살릴 수 없어요.', '지우기'))) return;
      try { await store.deleteCard(row.id); S.cards = S.cards.filter((c) => c.id !== row.id); renderCards(); renderAfter(); toast('카드를 지웠어요.'); } catch { toast('지우지 못했어요.'); }
    }
  };
}

async function exportData() {
  try {
    const data = await store.exportAll();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const d = new Date();
    a.download = `아키-기록-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
    document.body.appendChild(a); a.click(); a.remove();
  } catch { toast('내려받지 못했어요.'); }
}

async function wipeDialog() {
  if (!(await confirmDlg('기록을 모두 지울까요?', '대화, 카드, 우선가치, 설정이 모두 지워지고 되살릴 수 없어요.', '모두 지우기'))) return;
  try {
    await engine.call('delete_all');
    localStorage.removeItem('aki.settings');
    S.profile = { values: [], settings: {}, dismissed: false };
    S.cards = [];
    applySettings({});
    renderValues();
    newChat();
    await renderRecent();
    $('#ageOk').checked = false;
    $('#ageGo').disabled = true;
    ageGate(true); // 설정이 지워져 나이 확인도 다시 받는다
    toast('모두 지웠어요.');
  } catch (e) { toast(e.message); }
}
