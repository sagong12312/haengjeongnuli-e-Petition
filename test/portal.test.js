'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startStack, makeAgent, hidden } = require('./helpers');

async function open(s, agent, path) {
  const page = await agent('GET', path);
  assert.equal(page.status, 200, page.text);
  const captchaId = hidden(page.text, 'captchaId');
  return { csrf: hidden(page.text, '_csrf'), captchaId, captcha: captchaId ? s.app.captchas.peek(captchaId) : undefined, page };
}

const member = {
  loginId: 'hong_gildong', password: 'Blue-River-77', password2: 'Blue-River-77', name: '홍길동',
  mobile: '01012345678', email: 'hong@example.com', address: '', termsConsent: 'true', privacyConsent: 'true', over14: 'true',
};

const complaint = {
  kind: 'OTHER', category: 'CLEAN', name: '홍길동', mobile: '010-1234-5678', email: '', title: '회원 민원', content: '내용입니다.',
  password: '', password2: '', privacyConsent: 'true',
};

test('공지·자주 묻는 질문·안내·통계·약관', async (t) => {
  const s = await startStack();
  t.after(() => s.close());
  const agent = makeAgent(s.url);
  s.mock.addNotice('<b>설 연휴</b> 안내', '1월 28일~30일은\n쉽니다.');

  const home = await agent('GET', '/');
  assert.equal(home.status, 200);
  assert.match(home.text, /전자민원 이용 안내/);
  assert.match(home.text, /&lt;b&gt;설 연휴&lt;\/b&gt; 안내/, '공지 제목은 글자로만');
  assert.match(home.text, /href="\/signup"/);

  const list = await agent('GET', '/notices');
  assert.match(list.text, /고정/);
  const detail = await agent('GET', '/notices/2');
  assert.equal(detail.status, 200);
  assert.match(detail.text, /쉽니다/);
  assert.equal((await agent('GET', '/notices/999')).status, 404);

  const faq = await agent('GET', '/faq');
  assert.match(faq.text, /<details class="faq">/);
  assert.match(faq.text, /첨부파일은 몇 개까지/);

  const guide = await agent('GET', '/guide');
  assert.match(guide.text, /질의민원/);
  assert.match(guide.text, /정부24/);

  const stats = await agent('GET', '/stats');
  assert.match(stats.text, /민원 처리 통계/);
  assert.match(stats.text, /평균 처리일/);

  assert.match((await agent('GET', '/terms')).text, /이용약관/);
  assert.match((await agent('GET', '/privacy')).text, /개인정보 처리방침/);
  assert.match((await agent('GET', '/robots.txt')).text, /Disallow: \/my/);
  const js = await agent('GET', '/static/app.js');
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type'), /javascript/);
});

test('공개 상담: 종류·정렬, 공감은 한 번, 비슷한 상담', async (t) => {
  const s = await startStack();
  t.after(() => s.close());
  const agent = makeAgent(s.url);
  const list = await agent('GET', '/consultations?kind=SUGGESTION&sort=likes');
  assert.match(list.text, /공원 &lt;벤치&gt; 설치 건의/);
  assert.ok(!list.text.includes('가로등 고장'));
  assert.match(list.text, /<option value="likes" selected>/);
  const byCat = await agent('GET', '/consultations?category=ROAD');
  assert.match(byCat.text, /가로등 고장/);
  assert.ok(!byCat.text.includes('벤치'));
  assert.match(byCat.text, /<option value="ROAD" selected>도로·교통<\/option>/);
  assert.match((await agent('GET', '/guide')).text, /id="categories"/);
  assert.ok(s.mock.accessLog.some((a) => a.path === '/api/epetition/v1/consultations'));

  const d = await open(s, agent, '/consultations/1');
  assert.match(d.page.text, /도움이 됐어요/);
  const r = await agent('POST', '/consultations/1/like', { _csrf: d.csrf });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/consultations/1?liked=1');
  const after = await agent('GET', '/consultations/1');
  assert.match(after.text, /공감 <strong>1<\/strong>/);
  assert.match(after.text, /도움이 됐다고 알려 주셨습니다/);
  await agent('POST', '/consultations/1/like', { _csrf: d.csrf });
  assert.equal([...s.mock.complaints.values()][0].likes, 1, '같은 사람은 한 번만');
  // CSRF 없이는 안 된다
  assert.equal((await agent('POST', '/consultations/2/like', { _csrf: 'x'.repeat(43) })).status, 403);
});

test('처리상황 조회 뒤 추가 의견·취하·만족도', async (t) => {
  const s = await startStack({ limits: { lookup: { limit: 100, windowMs: 60000 } } });
  t.after(() => s.close());
  const agent = makeAgent(s.url);
  const f = await open(s, agent, '/complaints/new');
  const done = await agent('POST', '/complaints', { ...complaint, password: 'abc12345', password2: 'abc12345', _csrf: f.csrf, captchaId: f.captchaId, captcha: f.captcha });
  assert.equal(done.status, 200, done.text);
  assert.match(done.text, /data-draft-done="complaint"/, '접수되면 임시저장을 지운다');
  assert.match(done.text, /접수증 인쇄/);
  const no = /class="big">([^<]+)</.exec(done.text)[1];

  async function look() {
    const l = await open(s, agent, '/lookup');
    return agent('POST', '/lookup', { receiptNo: no, password: 'abc12345', _csrf: l.csrf, captchaId: l.captchaId, captcha: l.captcha });
  }
  let r = await look();
  assert.match(r.text, /추가 의견 내기/);
  assert.match(r.text, /민원 취하/);
  assert.ok(!r.text.includes('만족하시나요'));
  const token = hidden(r.text, 'token');
  const csrf = hidden(r.text, '_csrf');
  assert.match(token, /^[A-Za-z0-9_-]{32}$/);

  r = await agent('POST', '/complaints/action', { _csrf: csrf, token, receiptNo: no, back: 'lookup', action: 'addendum', text: '<b>사진</b> 위치는 1번 출구' });
  assert.equal(r.status, 200, r.text);
  assert.match(r.text, /추가 의견을 보냈습니다/);
  r = await look();
  assert.match(r.text, /민원인 추가 의견/);
  assert.match(r.text, /&lt;b&gt;사진&lt;\/b&gt;/);

  // 취하는 확인란이 있어야
  r = await agent('POST', '/complaints/action', { _csrf: csrf, token, receiptNo: no, back: 'lookup', action: 'withdraw' });
  assert.equal(r.status, 400);
  r = await agent('POST', '/complaints/action', { _csrf: csrf, token, receiptNo: no, back: 'lookup', action: 'withdraw', confirm: 'true', reason: '해결됨' });
  assert.match(r.text, /취하했습니다/);
  r = await look();
  assert.match(r.text, /취하/);
  assert.ok(!r.text.includes('민원 취하</h2>'), '취하한 뒤에는 취하 양식이 없다');
  // 잘못된 표
  r = await agent('POST', '/complaints/action', { _csrf: csrf, token: 'A'.repeat(32), receiptNo: no, back: 'lookup', action: 'addendum', text: 'x' });
  assert.equal(r.status, 401);

  // 만족도: 처리 완료된 민원
  s.mock.complete('2026-000001');
  const seedPw = 'seed1234pw';
  const l = await open(s, agent, '/lookup');
  const seedNo = [...s.mock.complaints.keys()][0];
  r = await agent('POST', '/lookup', { receiptNo: seedNo, password: seedPw, _csrf: l.csrf, captchaId: l.captchaId, captcha: l.captcha });
  assert.match(r.text, /처리 결과에 만족하시나요/);
  const t2 = hidden(r.text, 'token');
  r = await agent('POST', '/complaints/action', { _csrf: csrf, token: t2, receiptNo: seedNo, back: 'lookup', action: 'rate', score: '9' });
  assert.equal(r.status, 400);
  r = await agent('POST', '/complaints/action', { _csrf: csrf, token: t2, receiptNo: seedNo, back: 'lookup', action: 'rate', score: '5', comment: '고맙습니다' });
  assert.match(r.text, /만족도를 보냈습니다/);
  r = await agent('POST', '/complaints/action', { _csrf: csrf, token: t2, receiptNo: seedNo, back: 'lookup', action: 'rate', score: '4' });
  assert.equal(r.status, 409);
});

test('회원: 가입 → 내 민원 → 정보 고치기 → 비밀번호 → 로그아웃 → 로그인 → 탈퇴', async (t) => {
  const s = await startStack({ limits: { signup: { limit: 100, windowMs: 60000 }, login: { limit: 100, windowMs: 60000 } } });
  t.after(() => s.close());
  const agent = makeAgent(s.url);

  // 로그인하지 않으면 내 민원은 로그인으로
  let r = await agent('GET', '/my');
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/login?next=%2Fmy');

  // 가입: 규칙 확인
  let f = await open(s, agent, '/signup');
  assert.match(f.page.text, /이용약관/);
  r = await agent('POST', '/signup', { ...member, loginId: 'Hong', password: 'short', _csrf: f.csrf, captchaId: f.captchaId, captcha: f.captcha });
  assert.equal(r.status, 400);
  assert.match(r.text, /아이디는 영문 소문자로 시작/);
  assert.match(r.text, /2종류 이상이면 10자 이상/);
  assert.ok(!r.text.includes('value="short"'), '비밀번호를 다시 채우지 않음');
  f = await open(s, agent, '/signup');
  r = await agent('POST', '/signup', { ...member, _csrf: f.csrf, captchaId: f.captchaId, captcha: f.captcha });
  assert.equal(r.status, 303, r.text);
  assert.equal(r.headers.get('location'), '/my?welcome=1');
  assert.ok(r.cookies.some((c) => /^ep_sid=[A-Za-z0-9_-]{43};.*HttpOnly.*SameSite=Lax/.test(c)), r.cookies.join('\n'));
  assert.equal(s.mock.members.get(1).mobile, '010-1234-5678');
  r = await agent('GET', '/my?welcome=1');
  assert.match(r.text, /가입을 환영합니다/);
  assert.match(r.text, /홍길동님/);

  // 같은 아이디는 다시 가입할 수 없다
  const other = makeAgent(s.url);
  f = await open(s, other, '/signup');
  r = await other('POST', '/signup', { ...member, _csrf: f.csrf, captchaId: f.captchaId, captcha: f.captcha });
  assert.equal(r.status, 409);
  assert.match(r.text, /이미 쓰고 있는 아이디/);

  // 회원 신청: 이름·연락처가 채워지고, 조회 비밀번호 없이도 된다
  f = await open(s, agent, '/complaints/new');
  assert.match(f.page.text, /value="홍길동"/);
  assert.match(f.page.text, /회원은 선택/);
  r = await agent('POST', '/complaints', { ...complaint, _csrf: f.csrf, captchaId: f.captchaId, captcha: f.captcha });
  assert.equal(r.status, 200, r.text);
  assert.match(r.text, /내 민원으로 가기/);
  const no = /class="big">([^<]+)</.exec(r.text)[1];
  assert.equal(s.mock.complaints.get(no).memberId, 1);

  r = await agent('GET', '/my');
  assert.match(r.text, new RegExp(no));
  r = await agent('GET', `/my/complaints/${no}`);
  assert.equal(r.status, 200);
  assert.match(r.text, /회원 민원/);
  assert.match(r.text, /추가 의견 내기/);
  assert.equal((await agent('GET', '/my/complaints/2026-999999')).status, 404);
  // 내 민원에서 추가 의견 → 내 민원으로 돌아가는 단추
  r = await agent('POST', '/complaints/action', { _csrf: hidden(r.text, '_csrf'), token: hidden(r.text, 'token'), receiptNo: no, back: 'my', action: 'addendum', text: '덧붙임' });
  assert.match(r.text, new RegExp(`href="/my/complaints/${no}"`));

  // 내 정보 고치기
  f = await open(s, agent, '/my/profile');
  r = await agent('POST', '/my/profile', { _csrf: f.csrf, name: '홍길순', mobile: '123', email: '', address: '' });
  assert.equal(r.status, 400);
  r = await agent('POST', '/my/profile', { _csrf: f.csrf, name: '홍길순', mobile: '', email: 'new@example.com', address: '시청로 1' });
  assert.equal(r.status, 303);
  r = await agent('GET', '/my/profile?saved=1');
  assert.match(r.text, /저장했습니다/);
  assert.match(r.text, /홍길순님/, '머리말 이름도 바뀐다');

  // 비밀번호 바꾸기 → 세션 번호도 새로
  f = await open(s, agent, '/my/password');
  r = await agent('POST', '/my/password', { _csrf: f.csrf, currentPassword: 'wrong-pass-1', password: 'New-River-2026', password2: 'New-River-2026' });
  assert.match(r.text, /지금 비밀번호가 맞지 않습니다/);
  r = await agent('POST', '/my/password', { _csrf: f.csrf, currentPassword: member.password, password: 'New-River-2026', password2: 'New-River-2026' });
  assert.equal(r.status, 303);
  assert.ok(r.cookies.some((c) => c.startsWith('ep_sid=')));

  // 로그아웃 (POST + CSRF)
  f = await open(s, agent, '/logout');
  r = await agent('POST', '/logout', { _csrf: f.csrf });
  assert.equal(r.status, 303);
  assert.equal((await agent('GET', '/my')).status, 303);

  // 로그인: 틀리면 같은 답, next 는 이 사이트 안만
  f = await open(s, agent, '/login?next=https://evil.example');
  assert.match(f.page.text, /name="next" value=""/);
  r = await agent('POST', '/login', { _csrf: f.csrf, loginId: 'hong_gildong', password: member.password, next: '' });
  assert.equal(r.status, 401);
  assert.match(r.text, /아이디 또는 비밀번호가 맞지 않습니다/);
  r = await agent('POST', '/login', { _csrf: f.csrf, loginId: 'HONG_GILDONG', password: 'New-River-2026', next: '//evil.example' });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/my');
  r = await agent('GET', '/my');
  assert.equal(r.status, 200);

  // 탈퇴
  f = await open(s, agent, '/my/withdraw');
  r = await agent('POST', '/my/withdraw', { _csrf: f.csrf, password: 'New-River-2026' });
  assert.equal(r.status, 400, '확인란 없이 안 됨');
  r = await agent('POST', '/my/withdraw', { _csrf: f.csrf, password: 'New-River-2026', confirm: 'true' });
  assert.equal(r.status, 200);
  assert.match(r.text, /회원 정보를 지웠습니다/);
  assert.equal(s.mock.members.size, 0);
  assert.equal(s.mock.complaints.get(no).memberId, null, '민원은 남고 연결만 끊긴다');
  assert.equal((await agent('GET', '/my')).status, 303);
});

test('세션: 오래 쓰지 않으면 로그아웃', async () => {
  const { SessionStore } = require('../src/session');
  let t = 0;
  const store = new SessionStore({ idleMs: 1000, maxMs: 5000, cookieSecure: true, now: () => t });
  const headers = {};
  const res = { getHeader: (k) => headers[k], setHeader: (k, v) => { headers[k] = v; } };
  const id = store.create({ headers: {} }, res, { memberId: 1, name: '홍' });
  const req = { headers: { cookie: `ep_sid=${id}` } };
  t = 900; assert.ok(store.get(req));
  t = 1800; assert.ok(store.get(req), '쓰면 시간이 늘어난다');
  t = 3000; assert.equal(store.get(req), null);
  store.close();
});

test('세션: 상한을 넘으면 오래된 것부터 지우고, 회원의 다른 기기 세션을 끊는다', () => {
  const { SessionStore } = require('../src/session');
  let t = 0;
  const store = new SessionStore({ max: 10, now: () => t });
  const res = () => { const h = {}; return { getHeader: (k) => h[k], setHeader: (k, v) => { h[k] = v; } }; };
  const ids = [];
  for (let i = 0; i < 12; i++) { t += 1; ids.push(store.create({ headers: {} }, res(), { memberId: i % 3, name: 'x' })); }
  assert.ok(store.sessions.size <= 10, `세션 ${store.sessions.size}개`);
  assert.equal(store.get({ headers: { cookie: `ep_sid=${ids[0]}` } }), null, '가장 오래된 세션은 지워짐');
  const keep = { headers: { cookie: `ep_sid=${ids[11]}` } };
  const before = [...store.sessions.values()].filter((s) => s.memberId === 2).length;
  assert.ok(before >= 2);
  store.destroyMember(2, keep);
  assert.equal([...store.sessions.values()].filter((s) => s.memberId === 2).length, 1, '지금 기기만 남음');
  store.destroyMember(2);
  assert.equal([...store.sessions.values()].filter((s) => s.memberId === 2).length, 0);
  store.close();
});

test('회원: 비밀번호를 바꾸면 다른 기기 로그인이 끊기고, IP 제한(429)은 따로 안내', async (t) => {
  const s = await startStack({ limits: { signup: { limit: 100, windowMs: 60000 }, login: { limit: 100, windowMs: 60000 } } });
  t.after(() => s.close());
  const pc = makeAgent(s.url);
  let f = await open(s, pc, '/signup');
  await pc('POST', '/signup', { ...member, _csrf: f.csrf, captchaId: f.captchaId, captcha: f.captcha });
  const phone = makeAgent(s.url);
  f = await open(s, phone, '/login');
  let r = await phone('POST', '/login', { _csrf: f.csrf, loginId: member.loginId, password: member.password, next: '' });
  assert.equal(r.status, 303);
  assert.equal((await phone('GET', '/my')).status, 200);
  f = await open(s, pc, '/my/password');
  r = await pc('POST', '/my/password', { _csrf: f.csrf, currentPassword: member.password, password: 'New-River-2026', password2: 'New-River-2026' });
  assert.equal(r.status, 303);
  assert.equal((await phone('GET', '/my')).status, 303, '다른 기기는 로그아웃');
  assert.equal((await pc('GET', '/my')).status, 200, '바꾼 기기는 그대로');
  const other = makeAgent(s.url);
  f = await open(s, other, '/login');
  r = await other('POST', '/login', { _csrf: f.csrf, loginId: 'blocked_ip', password: 'x', next: '' });
  assert.equal(r.status, 429);
  assert.match(r.text, /여러 번 틀렸습니다/);
});

test('임시저장 스크립트는 이름·연락처를 저장하지 않는다', () => {
  const js = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const keep = /var KEEP = \{([^}]*)\}/.exec(js)[1];
  for (const field of ['name', 'mobile', 'email', 'address', 'homePhone', 'fax', 'password']) {
    assert.ok(!new RegExp(`\\b${field}\\s*:`).test(keep), `${field} 는 저장하면 안 됨`);
  }
  assert.match(js, /MAX_AGE = 24 \* 3600 \* 1000/);
});

test('전자민원 개선: 비슷한 공개 상담, FAQ 검색, 새 글, 처리 단계, 내 민원 상태별', async (t) => {
  const s = await startStack();
  t.after(() => s.close());
  const agent = makeAgent(s.url);

  // 비슷한 공개 상담 (JSON, 글자는 JSON 안에서만)
  let r = await agent('GET', '/consultations/similar?q=' + encodeURIComponent('우리 동네 가로등이 고장 났어요'));
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /application\/json/);
  const sim = JSON.parse(r.text);
  assert.ok(sim.items.some((it) => /가로등 고장/.test(it.title)), r.text);
  assert.deepEqual(JSON.parse((await agent('GET', '/consultations/similar?q=a')).text).items, []);
  const form = await agent('GET', '/complaints/new');
  assert.match(form.text, /data-similar-for="title"/);

  // FAQ 검색
  r = await agent('GET', '/faq?q=' + encodeURIComponent('첨부파일'));
  assert.match(r.text, /첨부파일은 몇 개까지/);
  assert.match(r.text, /검색 결과 \d+건/);
  assert.match(r.text, /<details class="faq" open>/);
  r = await agent('GET', '/faq?q=' + encodeURIComponent('<script>없는말'));
  assert.match(r.text, /&lt;script&gt;없는말’에 맞는 질문이 없습니다/);
  assert.ok(!r.text.includes('<script>없는말'));

  // 공지 새 글 (7일 안)
  s.mock.addNotice('새 공지', '내용');
  assert.match((await agent('GET', '/notices')).text, /새 글<\/span> <a href="\/notices\/\d+">새 공지/);
  const pv = require('../src/portalViews');
  assert.equal(pv.isNew(new Date(Date.now() - 8 * 86400000).toISOString()), false);
  assert.equal(pv.isNew('2026-01-01 09:00', Date.parse('2026-01-03T09:00:00+09:00')), true);
  assert.equal(pv.isNew('2026-01-01 09:00', Date.parse('2026-01-09T09:00:00+09:00')), false);
  assert.equal(pv.isNew('엉터리'), false);

  // 처리 단계 막대
  const { stageBar } = require('../src/views');
  assert.match(stageBar({ status: 'IN_PROGRESS' }), /class="now" aria-current="step"><span class="dot" aria-hidden="true">2<\/span>담당 배정·처리 중/);
  assert.match(stageBar({ status: 'DONE', statusLabel: '취하' }), /취하/);
  assert.equal(stageBar({}), '');

  // 내 민원 상태별
  let f = await open(s, agent, '/signup');
  r = await agent('POST', '/signup', { ...member, _csrf: f.csrf, captchaId: f.captchaId, captcha: f.captcha });
  assert.equal(r.status, 303, r.text);
  for (const title of ['첫째 민원', '둘째 민원']) {
    f = await open(s, agent, '/complaints/new');
    r = await agent('POST', '/complaints', { ...complaint, title, _csrf: f.csrf, captchaId: f.captchaId, captcha: f.captcha });
    assert.equal(r.status, 200, r.text);
  }
  const first = [...s.mock.complaints.values()].find((c) => c.title === '첫째 민원');
  first.status = 'DONE';
  first.result = { type: '수용', text: '처리했습니다.', completedAt: '2026-11-18 10:00' };
  r = await agent('GET', '/my?status=done');
  assert.match(r.text, /첫째 민원/);
  assert.ok(!r.text.includes('둘째 민원'));
  assert.match(r.text, /<a href="\/my\?status=done" aria-current="page">/);
  r = await agent('GET', '/my?status=open');
  assert.match(r.text, /둘째 민원/);
  assert.ok(!r.text.includes('첫째 민원'));
  r = await agent('GET', '/my?status=evil');
  assert.match(r.text, /첫째 민원/);
  assert.match(r.text, /둘째 민원/);
  r = await agent('GET', `/my/complaints/${first.receiptNo}`);
  assert.match(r.text, /class="stage"/);
});

test('안티바이러스 프로그램: 강제는 설치를 확인해야 쓸 수 있고 권고는 막지 않는다', async (t) => {
  const s = await startStack();
  t.after(() => s.close());
  const agent = makeAgent(s.url);
  // 권고만 있으면 막지 않는다
  s.mock.addSecurityApp({ name: '권고 백신', purpose: '악성코드 검사', required: false });
  s.app.secApps.forget();
  assert.equal((await agent('GET', '/complaints/new')).status, 200);

  const force = s.mock.addSecurityApp({ name: '키보드 보안', purpose: '입력 내용 보호', required: true, url: 'https://dist.example.go.kr/kb', checkUrl: 'http://127.0.0.1:14440/status' });
  s.mock.addSecurityApp({ name: '나쁜 주소', purpose: 'x', required: false, url: 'javascript:alert(1)', checkUrl: 'https://evil.example.com/' });
  s.app.secApps.forget();
  let r = await agent('GET', '/complaints/new?kind=QUERY');
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/security-programs?next=%2Fcomplaints%2Fnew%3Fkind%3DQUERY');
  r = await agent('POST', '/lookup', { receiptNo: '2026-000001', password: 'abc12345' });
  assert.equal(r.status, 403);
  // 약관·정적 파일은 그대로
  assert.equal((await agent('GET', '/privacy')).status, 200);

  const page = await agent('GET', '/security-programs?next=%2Fcomplaints%2Fnew%3Fkind%3DQUERY');
  assert.equal(page.status, 200);
  assert.match(page.text, /강제<\/span>/);
  assert.match(page.text, /data-check-url="http:\/\/127\.0\.0\.1:14440\/status"/);
  assert.ok(!page.text.includes('javascript:alert'), '위험한 내려받기 주소는 버린다');
  assert.ok(!page.text.includes('evil.example.com'), '이 PC 가 아닌 확인 주소는 버린다');
  assert.match(page.headers.get('content-security-policy'), /connect-src 'self' http:\/\/127\.0\.0\.1:14440/);
  // 다른 화면에는 확인 주소를 열어 주지 않는다
  assert.ok(!(await agent('GET', '/privacy')).headers.get('content-security-policy').includes('14440'));

  const csrf = hidden(page.text, '_csrf');
  r = await agent('POST', '/security-programs', { _csrf: csrf, id: String(force.id), next: '//evil.example.com' });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/', '다른 사이트로는 넘기지 않는다');
  assert.equal((await agent('GET', '/complaints/new')).status, 200);

  // 새 판이 나오면 다시 확인해야 한다
  force.version = 2;
  s.app.secApps.forget();
  assert.equal((await agent('GET', '/complaints/new')).status, 303);
});

test('안티바이러스: 사이트에서 받기와 파일로 바로 받기 (강제 설치 전에도 받을 수 있음)', async (t) => {
  const s = await startStack();
  t.after(() => s.close());
  const agent = makeAgent(s.url);
  const bytes = Buffer.from('MZ 설치 파일 시험 내용');
  const av = s.mock.addSecurityApp({ name: '시험 백신', required: true, url: 'https://vendor.example.com/download', fileName: '시험백신_setup.exe', fileBytes: bytes });
  s.mock.addSecurityApp({ name: '사이트만 있는 백신', url: 'https://other.example.com' });
  s.app.forgetSecurityApps && s.app.forgetSecurityApps();
  const page = await agent('GET', '/security-programs');
  assert.equal(page.status, 200);
  assert.match(page.text, /안티바이러스 프로그램/);
  assert.match(page.text, /① 사이트에서 내려받기/);
  assert.match(page.text, new RegExp(`/security-programs/${av.id}/file`));
  assert.match(page.text, /② 파일로 바로 받기/);
  // 강제 설치 전인데도 파일은 받을 수 있다
  const f = await fetch(s.url + `/security-programs/${av.id}/file`);
  assert.equal(f.status, 200);
  assert.equal(f.headers.get('content-type'), 'application/octet-stream');
  assert.match(f.headers.get('content-disposition'), /attachment/);
  assert.match(decodeURIComponent(f.headers.get('content-disposition')), /시험백신_setup\.exe/);
  assert.deepEqual(Buffer.from(await f.arrayBuffer()), bytes);
  // 파일이 없는 항목·없는 번호는 404
  assert.equal((await fetch(s.url + '/security-programs/2/file')).status, 404);
  assert.equal((await fetch(s.url + '/security-programs/999/file')).status, 404);
});
