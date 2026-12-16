// 저장 부분: Supabase 로그인과 본인 기록 읽기·고치기(보안 규칙이 본인 것만 허락한다).
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';

let sb = null;
let cfg = null;

// 공개 값(주소, publishable 키)을 찾는다. 저장소에는 넣지 않고 배포된 리포트 화면에서 읽는다.
async function loadConfig() {
  const c = window.AKI_CONFIG || {};
  if (c.supabaseUrl && c.supabaseKey) return { url: c.supabaseUrl.replace(/\/+$/, ''), key: c.supabaseKey };
  try {
    const r = await fetch('../report/', { cache: 'no-store' });
    const t = await r.text();
    const m = t.match(/const\s+AUTH\s*=\s*\{\s*url\s*:\s*'([^']*)'\s*,\s*key\s*:\s*'([^']*)'/);
    if (m && m[1] && m[2]) return { url: m[1].replace(/\/+$/, ''), key: m[2] };
  } catch { /* 아래에서 안내 */ }
  return null;
}

// 가입 없이 바로 쓰도록 익명 로그인을 쓴다. 리포트의 로그인과 섞이지 않게 저장 이름을 따로 둔다.
export async function init() {
  cfg = await loadConfig();
  if (!cfg) throw Object.assign(new Error('설정을 찾지 못했어요.'), { code: 'config' });
  sb = createClient(cfg.url, cfg.key, {
    auth: { storageKey: 'aki.auth.v1', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
  let { data: { session } } = await sb.auth.getSession();
  if (!session) {
    const { data, error } = await sb.auth.signInAnonymously();
    if (error) throw Object.assign(error, { code: 'anon' });
    session = data.session;
  }
  return session.user;
}

export const fnUrl = () => cfg.url + '/functions/v1/aki';
export const apiKey = () => cfg.key;
export async function token() {
  const { data: { session } } = await sb.auth.getSession();
  return session?.access_token || '';
}
async function uid() {
  const { data: { session } } = await sb.auth.getSession();
  return session?.user?.id;
}

// ── 설정과 우선가치 ─────────────────────────
export async function getProfile() {
  const { data } = await sb.from('aki_profile').select('priority_values, settings, value_offer_dismissed').maybeSingle();
  return {
    values: Array.isArray(data?.priority_values) ? data.priority_values : [],
    settings: data?.settings || {},
    dismissed: !!data?.value_offer_dismissed,
    exists: !!data,
  };
}
export async function saveProfile(p) {
  const row = { user_id: await uid(), priority_values: p.values, settings: p.settings, value_offer_dismissed: !!p.dismissed };
  const { error } = await sb.from('aki_profile').upsert(row, { onConflict: 'user_id' });
  if (error) throw error;
}

// ── 대화 ─────────────────────────────────
export async function recentSessions(limit = 12) {
  const { data } = await sb.from('chat_sessions').select('id, kind, stage, ended, crisis, crisis_region, title, updated_at')
    .order('updated_at', { ascending: false }).limit(limit);
  return data || [];
}
export async function sessionById(id) {
  const { data } = await sb.from('chat_sessions').select('id, kind, stage, ended, crisis, crisis_region, title').eq('id', id).maybeSingle();
  return data;
}
export async function messages(sessionId) {
  const { data } = await sb.from('aki_messages').select('role, text, crisis').eq('session_id', sessionId).order('id');
  return (data || []).filter((m) => m.role !== 'note');
}

// ── 카드 ─────────────────────────────────
export async function savedCards() {
  const { data } = await sb.from('aki_cards').select('id, session_id, kind, card, after_note, saved, safety, created_at')
    .eq('saved', true).order('created_at', { ascending: false });
  return data || [];
}
export async function cardForSession(sessionId) {
  const { data } = await sb.from('aki_cards').select('id, session_id, kind, card, after_note, saved, safety, created_at')
    .eq('session_id', sessionId).order('created_at', { ascending: false }).limit(1).maybeSingle();
  return data;
}
export async function updateCard(id, patch) {
  const { error } = await sb.from('aki_cards').update(patch).eq('id', id);
  if (error) throw error;
}
export async function deleteCard(id) {
  const { error } = await sb.from('aki_cards').delete().eq('id', id);
  if (error) throw error;
}

// ── 내보내기 ──────────────────────────────
export async function exportAll() {
  const [p, s, m, c] = await Promise.all([
    sb.from('aki_profile').select('priority_values, settings, created_at, updated_at').maybeSingle(),
    sb.from('chat_sessions').select('id, kind, stage, ended, title, created_at, updated_at').order('created_at'),
    sb.from('aki_messages').select('session_id, role, text, created_at').order('id'),
    sb.from('aki_cards').select('id, session_id, kind, card, after_note, saved, created_at').order('created_at'),
  ]);
  return {
    exported_at: new Date().toISOString(),
    profile: p.data || null,
    sessions: s.data || [],
    messages: (m.data || []).filter((x) => x.role !== 'note'),
    cards: c.data || [],
  };
}
