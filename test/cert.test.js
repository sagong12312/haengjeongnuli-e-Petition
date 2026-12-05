'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { startStack, makeAgent, hidden } = require('./helpers');
const Npki = require('../public/npki.js');

const FIX = path.join(__dirname, 'fixtures');
// 시험용 인증기관이 발급한 '홍길동' 공동인증서 (실제 사람 아님). 개인키 비밀번호 test1234!
const CERT = fs.readFileSync(path.join(FIX, 'npki', 'signCert.der'));
const KEY = fs.readFileSync(path.join(FIX, 'npki', 'signPri.key'));
const PW = 'test1234!';

const member = {
  loginId: 'hong_npki', password: 'Blue-River-77', password2: 'Blue-River-77', name: '홍길동',
  mobile: '01012345678', email: 'hong@example.com', address: '', termsConsent: 'true', privacyConsent: 'true', over14: 'true',
};

async function open(s, agent, p) {
  const page = await agent('GET', p);
  assert.equal(page.status, 200, page.text);
  const captchaId = hidden(page.text, 'captchaId');
  return { csrf: hidden(page.text, '_csrf'), captchaId, captcha: captchaId ? s.app.captchas.peek(captchaId) : undefined, page };
}

/** 브라우저(npki-ui.js)가 하는 일: 서명할 문장을 받아 공동인증서로 서명 */
async function signFor(agent, csrf, fields) {
  const r = await agent('POST', '/my/npki/challenge', { _csrf: csrf, ...fields });
  assert.equal(r.status, 200, r.text);
  const j = JSON.parse(r.text);
  assert.ok(j.ok, r.text);
  const k = await Npki.openPrivateKey(KEY, PW);
  return { cert: CERT.toString('base64'), signature: Buffer.from(await Npki.sign(k.pkcs8, j.message)).toString('base64'), message: j.message };
}

test('npki.js: KISA 규격 개인키(seedCBCWithSHA1)를 열어 서명하고, 비밀번호가 틀리면 막는다', async () => {
  const k = await Npki.openPrivateKey(KEY, PW);
  const sig = await Npki.sign(k.pkcs8, 'hello');
  assert.ok(crypto.verify('sha256', Buffer.from('hello'), new crypto.X509Certificate(CERT).publicKey, Buffer.from(sig)));
  await assert.rejects(Npki.openPrivateKey(KEY, 'wrong-pw'), /bad_password/);
  const c = Npki.readCert(CERT);
  assert.equal(c.holder, '홍길동');
  // 실제 발급 형식 시험 데이터 (PyPinkSign 시험 인증서, MIT)
  const t = JSON.parse(fs.readFileSync(path.join(FIX, 'npki-test.json'), 'utf8'));
  const k2 = await Npki.openPrivateKey(Buffer.from(t.signPri, 'base64'), t.signPw);
  assert.equal(Buffer.from(k2.random).toString('hex').toUpperCase(), t.r.toUpperCase());
  const sig2 = await Npki.sign(k2.pkcs8, 'x');
  assert.ok(crypto.verify('sha256', Buffer.from('x'), new crypto.X509Certificate(Buffer.from(t.signCert, 'base64')).publicKey, Buffer.from(sig2)));
});

test('공동인증서 연결 → 증명서 발급 → 내려받기 → 문서 진위확인', async (t) => {
  const s = await startStack({ limits: { signup: { limit: 100, windowMs: 60000 }, login: { limit: 100, windowMs: 60000 } } });
  t.after(() => s.close());
  const agent = makeAgent(s.url);
  s.mock.addCitizen('19850301-12345-1234567-8', '홍길동', '1234-5678');

  let r = await agent('GET', '/my/npki');
  assert.equal(r.status, 303);
  let f = await open(s, agent, '/signup');
  r = await agent('POST', '/signup', { ...member, _csrf: f.csrf, captchaId: f.captchaId, captcha: f.captcha });
  assert.equal(r.status, 303, r.text);

  // 연결 전: 발급 화면은 연결 안내
  r = await agent('GET', '/my/certs');
  assert.match(r.text, /먼저 <a href="\/my\/npki">공동인증서를 연결/);

  f = await open(s, agent, '/my/npki');
  assert.match(f.page.text, /공동인증서 연결을 위한 개인정보 수집·이용/);
  assert.match(f.page.text, /동의를 거부할 권리/);
  assert.match(f.page.text, /src="\/static\/npki\.js\?v=/);
  assert.ok(!/name="password"|name="pw"/.test(f.page.text.split('data-npki-pw')[0].slice(-200)), '인증서 비밀번호 칸에 name 이 없어 서버로 안 감');
  const regNo = '19850301-12345-1234567-8';

  // 동의 안 하면 막는다 (행정누리까지 가지 않음)
  let sg = await signFor(agent, f.csrf, { purpose: 'register', regNo });
  assert.match(sg.message, /^HJN-NPKI\|register\|1\|19850301-12345-1234567-8\|/);
  r = await agent('POST', '/my/npki', { _csrf: f.csrf, regNo, code: '1234-5678', cert: sg.cert, signature: sg.signature });
  assert.equal(r.status, 400);
  assert.match(r.text, /동의해야 연결할 수 있습니다/);
  // 코드 틀림
  sg = await signFor(agent, f.csrf, { purpose: 'register', regNo });
  r = await agent('POST', '/my/npki', { _csrf: f.csrf, regNo, code: '0000-0000', consent: 'true', cert: sg.cert, signature: sg.signature });
  assert.equal(r.status, 400);
  assert.match(r.text, /연결코드가 맞지 않습니다/);
  // 바르게
  sg = await signFor(agent, f.csrf, { purpose: 'register', regNo });
  r = await agent('POST', '/my/npki', { _csrf: f.csrf, regNo, code: '1234-5678', consent: 'true', cert: sg.cert, signature: sg.signature });
  assert.equal(r.status, 303, r.text);
  assert.equal(r.headers.get('location'), '/my/npki?linked=1');
  r = await agent('GET', '/my/npki?linked=1');
  assert.match(r.text, /공동인증서를 연결했습니다/);
  assert.match(r.text, /Haengjeongnuli Test/);

  // 증명서 발급
  f = await open(s, agent, '/my/certs');
  assert.match(f.page.text, /기본증명서\(일반\)/);
  assert.match(f.page.text, /증명서\(기본·가족관계 등\) 발급을 위한 개인정보 수집·이용/);
  sg = await signFor(agent, f.csrf, { purpose: 'issue', formId: '1', certPurpose: ' 회사 제출 ' });
  assert.match(sg.message, /^HJN-NPKI\|issue\|1\|1\|회사 제출\|/);
  r = await agent('POST', '/my/certs', { _csrf: f.csrf, formId: '1', purpose: '회사 제출', cert: sg.cert, signature: sg.signature });
  assert.equal(r.status, 400);
  assert.match(r.text, /동의해야 발급할 수 있습니다/);
  sg = await signFor(agent, f.csrf, { purpose: 'issue', formId: '1', certPurpose: '회사 제출' });
  r = await agent('POST', '/my/certs', { _csrf: f.csrf, formId: '1', purpose: '회사 제출', consent: 'true', cert: sg.cert, signature: sg.signature });
  assert.equal(r.status, 303, r.text);
  const no = /issued=(\d{4}-\d{6})/.exec(r.headers.get('location'))[1];
  r = await agent('GET', `/my/certs?issued=${no}`);
  assert.match(r.text, new RegExp(`발급했습니다.*${no}`, 's'));
  assert.match(r.text, /회사 제출/);
  r = await agent('GET', `/my/certs/${no}/pdf?download=1`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'application/pdf');
  assert.match(r.headers.get('content-disposition'), /^attachment/);
  assert.ok(r.text.startsWith('%PDF-'));

  // 다른 사람(로그인 안 함)은 못 본다
  const stranger = makeAgent(s.url);
  r = await stranger('GET', `/my/certs/${no}/pdf`);
  assert.equal(r.status, 303);

  // 문서 진위확인 (누구나)
  f = await open(s, stranger, '/verify');
  r = await stranger('POST', '/verify', { _csrf: f.csrf, issueNo: no, regNo: '' });
  assert.equal(r.status, 200);
  assert.match(r.text, /발급 사실이 있습니다/);
  assert.match(r.text, /홍\*동/);
  assert.ok(!r.text.includes('원본 보기'));
  r = await stranger('POST', '/verify', { _csrf: f.csrf, issueNo: no, regNo: '19850301-00000-0000000-0' });
  assert.match(r.text, /맞지 않습니다/);
  r = await stranger('POST', '/verify', { _csrf: f.csrf, issueNo: no, regNo });
  const token = /href="\/verify\/pdf\/([A-Za-z0-9_-]+)"/.exec(r.text)[1];
  r = await stranger('GET', `/verify/pdf/${token}`);
  assert.equal(r.status, 200);
  assert.ok(r.text.startsWith('%PDF-'));
  r = await stranger('POST', '/verify', { _csrf: f.csrf, issueNo: '2026-000001', regNo: '' });
  assert.match(r.text, /발급한 기록이 없습니다/);
  r = await stranger('POST', '/verify', { _csrf: f.csrf, issueNo: 'abc', regNo: '' });
  assert.equal(r.status, 400);
  r = await stranger('POST', '/verify', { _csrf: 'bad', issueNo: no, regNo: '' });
  assert.equal(r.status, 403);

  // 연결 끊기
  f = await open(s, agent, '/my/npki');
  r = await agent('POST', '/my/npki/revoke', { _csrf: f.csrf });
  assert.equal(r.headers.get('location'), '/my/npki?revoked=1');
  r = await agent('GET', '/my/certs');
  assert.match(r.text, /먼저 <a href="\/my\/npki">공동인증서를 연결/);
});
