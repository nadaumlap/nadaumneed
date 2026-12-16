// 위기 연락처. 문구는 대화 프롬프트 '설정'의 연락처 줄을 그대로 옮겼다.
// 모델이 연락처를 쓰지 않고, 화면이 이 고정 문구를 맨 위에 보여 준다.
export const CONTACTS = {
  kr: {
    label: '한국',
    items: [
      { num: '109', tel: '109', text: '자살예방 상담전화(24시간)' },
      { num: '1577-0199', tel: '15770199', text: '정신건강 위기상담' },
      { num: '1388', tel: '1388', text: '청소년 상담' },
      { num: '112·119', tel: '112', text: '지금 위험하다면 경찰·구급' },
    ],
  },
  au: {
    label: '호주',
    items: [
      { num: '000', tel: '000', text: '긴급 신고' },
      { num: 'Lifeline 13 11 14', tel: '131114', text: '(문자 0477 13 11 14)' },
      { num: 'Beyond Blue 1300 22 4636', tel: '1300224636', text: '' },
      { num: 'Kids Helpline 1800 55 1800', tel: '1800551800', text: '' },
    ],
  },
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function contactList(region) {
  const r = CONTACTS[region] || CONTACTS.kr;
  return '<ul>' + r.items.map((i) => `<li><a href="tel:${i.tel}">${esc(i.num)}</a> ${esc(i.text)}</li>`).join('') + '</ul>';
}

// 맨 위에 고정하는 안내(고정 문구)
export function safetyPanel(region) {
  const r = CONTACTS[region] || CONTACTS.kr;
  return `<h3>지금은 안전이 가장 먼저예요</h3>`
    + `<div>지금 위험하거나 누군가 다칠 것 같다면 바로 연락해 주세요. (${esc(r.label)})</div>`
    + contactList(region)
    + `<div class="s-note">아키는 AI라서 위급한 상황에 직접 도움을 보낼 수 없어요. 사는 곳은 설정에서 바꿀 수 있어요.</div>`;
}
