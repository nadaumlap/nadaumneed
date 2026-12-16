// 오늘의 카드 그리기와 이미지로 저장. 빈 칸은 보이지 않고, 내부 이름(closest 등)과 JSON은 보이지 않는다.
// 순서: 날짜 → 우선가치(크게, 맨 먼저) → 오늘의 한 줄 → 나머지 칸 → 마지막 한마디
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function dateText(iso) {
  const d = iso ? new Date(iso) : new Date();
  return d.toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' });
}

export function cardHtml(row, akiName = '아키') {
  const c = row.card || {};
  const item = (label, body) => (body ? `<div><dt>${esc(label)}</dt><dd>${body}</dd></div>` : '');
  const t = (v) => (v && String(v).trim() ? esc(v) : '');
  const pulls = Array.isArray(c.pulls) && c.pulls.length >= 2
    ? c.pulls.map((p) => `<span class="pull"><b>${esc(p.label)}</b> · ${esc(p.why)}</span>`).join('')
    : '';
  const value = t(c.value);
  return `<article class="card" data-card="${esc(row.id || '')}">
    <div class="c-date">${esc(dateText(row.created_at))}</div>
    ${value
      ? `<div class="c-value"><span>내가 먼저 지키고 싶은 것</span><strong>${value}</strong></div>`
      : (t(c.valueQ) ? `<div class="c-value q"><span>다음에 생각해 볼 질문</span><strong>${t(c.valueQ)}</strong></div>` : '')}
    ${t(c.line) ? `<div class="c-line">${t(c.line)}</div>` : ''}
    <dl>
      ${item('내가 꺼낸 마음', t(c.felt))}
      ${item('각 선택에 끌리는 이유', pulls)}
      ${item('실제 일어난 일', t(c.fact))}
      ${item('내가 떠올린 생각', t(c.thought))}
      ${item('처음보다 분명해진 것', t(c.clearer))}
      ${item('다음에 해 볼 작은 일', t(c.next))}
    </dl>
    ${t(c.closing) ? `<div class="c-close"><span>${esc(akiName)}의 마지막 한마디</span>${t(c.closing)}</div>` : ''}
    ${c.safety || row.safety ? '<div class="c-safe">이 대화에서는 안전 안내를 함께 보여 드렸어요.</div>' : ''}
  </article>`;
}

export function searchText(row) {
  const c = row.card || {};
  return [c.line, c.felt, c.fact, c.thought, c.value, c.valueQ, c.clearer, c.next, c.closing, row.after_note,
    ...(Array.isArray(c.pulls) ? c.pulls.flatMap((p) => [p.label, p.why]) : [])].filter(Boolean).join(' ');
}

let h2c = null;
function loadH2c() {
  if (h2c) return h2c;
  h2c = new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
    s.onload = () => ok(window.html2canvas);
    s.onerror = () => { h2c = null; no(new Error('이미지 도구를 불러오지 못했어요.')); };
    document.head.appendChild(s);
  });
  return h2c;
}

export async function saveImage(el, created) {
  const html2canvas = await loadH2c();
  const canvas = await html2canvas(el, { backgroundColor: '#ffffff', scale: 2 });
  const d = created ? new Date(created) : new Date();
  const name = `아키-카드-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.png`;
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
