// 서버(Edge Function "aki")와 주고받는 부분. AI 회사를 바꿔도 이 파일과 서버만 바뀐다.
import { fnUrl, apiKey, token } from './store.js';

async function headers() {
  return { 'content-type': 'application/json', authorization: 'Bearer ' + (await token()), apikey: apiKey() };
}

export async function call(action, payload = {}) {
  const res = await fetch(fnUrl(), { method: 'POST', headers: await headers(), body: JSON.stringify({ action, ...payload }) });
  let body = {};
  try { body = await res.json(); } catch { /* 빈 답 */ }
  if (!res.ok) throw Object.assign(new Error(body.error || '서버와 연결하지 못했어요. 잠시 뒤 다시 해 주세요.'), { status: res.status, body });
  return body;
}

// 답을 만들어지는 대로 받는다. on = { session, safety, delta, replace, done, error }
export async function chat(payload, on) {
  const res = await fetch(fnUrl(), { method: 'POST', headers: await headers(), body: JSON.stringify({ action: 'chat', ...payload }) });
  if (!res.ok || !res.body || !(res.headers.get('content-type') || '').includes('event-stream')) {
    let body = {};
    try { body = await res.json(); } catch { /* 빈 답 */ }
    throw Object.assign(new Error(body.error || '서버와 연결하지 못했어요. 잠시 뒤 다시 해 주세요.'), { status: res.status, body });
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      for (const line of chunk.split('\n')) {
        if (!line.startsWith('data:')) continue;
        let ev;
        try { ev = JSON.parse(line.slice(5)); } catch { continue; }
        on[ev.type]?.(ev);
      }
    }
  }
}
