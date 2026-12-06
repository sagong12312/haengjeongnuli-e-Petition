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
  // 인증서를 고르면 발급 전에 미리 확인을 시작한다 (연결된 인증서만)
  r = await agent('POST', '/my/npki/precheck', { _csrf: f.csrf, cert: CERT.toString('base64') });
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(r.text), { ok: true, started: true });
  assert.equal(s.mock.prechecks.at(-1).cert, CERT.toString('base64'));
  r = await agent('POST', '/my/npki/precheck', { _csrf: f.csrf, cert: 'x' });
  assert.equal(r.status, 400);
  r = await agent('POST', '/my/npki/precheck', { _csrf: 'bad', cert: CERT.toString('base64') });
  assert.equal(r.status, 403);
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

  // 문서 진위확인 (누구나): 문서확인번호 + 발급일자
  f = await open(s, stranger, `/verify?no=${no}&date=2026-01-01`);
  assert.match(f.page.text, new RegExp(`value="${no}"`));
  assert.match(f.page.text, /enctype="multipart\/form-data"/);
  r = await stranger('POST', '/verify', { _csrf: f.csrf, issueNo: no, issueDate: '2001-01-01', regNo: '' });
  assert.match(r.text, /발급한 기록이 없습니다/); // 발급일자가 다르면 없음
  r = await stranger('POST', '/verify', { _csrf: f.csrf, issueNo: no, issueDate: '', regNo: '' });
  assert.equal(r.status, 400);
  assert.match(r.text, /발급일자를 넣어 주세요/);
  const today = String(s.mock.issuedCerts.find((x) => x.issueNo === no).issuedAt).slice(0, 10);
  r = await stranger('POST', '/verify', { _csrf: f.csrf, issueNo: no, issueDate: today, regNo: '' });
  assert.equal(r.status, 200);
  assert.match(r.text, /발급 사실이 있습니다/);
  assert.match(r.text, /홍\*동/);
  assert.ok(!r.text.includes('원본 보기'));
  r = await stranger('POST', '/verify', { _csrf: f.csrf, issueNo: no, issueDate: today, regNo: '19850301-00000-0000000-0' });
  assert.match(r.text, /맞지 않습니다/);
  r = await stranger('POST', '/verify', { _csrf: f.csrf, issueNo: no, issueDate: today, regNo });
  const token = /href="\/verify\/pdf\/([A-Za-z0-9_-]+)"/.exec(r.text)[1];
  const orig = await fetch(s.url + `/verify/pdf/${token}`);
  assert.equal(orig.status, 200);
  const original = Buffer.from(await orig.arrayBuffer());
  assert.ok(original.subarray(0, 5).toString() === '%PDF-');
  // 받은 PDF 파일 진본확인: 그대로면 같음, 고친 파일은 다름, PDF 아니면 거절
  const upload = (buf, name = 'cert.pdf') => {
    const fd = new FormData();
    fd.append('_csrf', f.csrf); fd.append('issueNo', no); fd.append('issueDate', today); fd.append('regNo', '');
    fd.append('file', new Blob([buf], { type: 'application/pdf' }), name);
    return stranger('POST', '/verify', fd);
  };
  r = await upload(original);
  assert.equal(r.status, 200, r.text);
  assert.match(r.text, /원본과 같은 파일입니다/);
  const edited = Buffer.from(original); edited[edited.length - 3] ^= 1;
  r = await upload(edited, 'edited.pdf');
  assert.match(r.text, /원본과 다른 파일입니다/);
  r = await upload(Buffer.from('hello'), 'x.pdf');
  assert.equal(r.status, 400);
  assert.match(r.text, /PDF 파일만/);
  r = await stranger('POST', '/verify', { _csrf: f.csrf, issueNo: '2026-000001', issueDate: today, regNo: '' });
  assert.match(r.text, /발급한 기록이 없습니다/);
  r = await stranger('POST', '/verify', { _csrf: f.csrf, issueNo: 'abc', issueDate: today, regNo: '' });
  assert.equal(r.status, 400);
  r = await stranger('POST', '/verify', { _csrf: 'bad', issueNo: no, issueDate: today, regNo: '' });
  assert.equal(r.status, 403);

  // 연결 끊기
  f = await open(s, agent, '/my/npki');
  r = await agent('POST', '/my/npki/revoke', { _csrf: f.csrf });
  assert.equal(r.headers.get('location'), '/my/npki?revoked=1');
  r = await agent('GET', '/my/certs');
  assert.match(r.text, /먼저 <a href="\/my\/npki">공동인증서를 연결/);
});

test('PC → 휴대폰 인증서 옮기기: 같은 회원만, 한 번만, 중계 서버는 암호문만 본다', async (t) => {
  const s = await startStack({ limits: { signup: { limit: 100, windowMs: 60000 }, login: { limit: 100, windowMs: 60000 } } });
  t.after(() => s.close());
  const phone = makeAgent(s.url);
  let r = await phone('GET', '/my/npki/transfer');
  assert.equal(r.status, 303, '로그인해야 쓴다');
  let f = await open(s, phone, '/signup');
  r = await phone('POST', '/signup', { ...member, _csrf: f.csrf, captchaId: f.captchaId, captcha: f.captcha });
  assert.equal(r.status, 303, r.text);
  // 같은 회원이 PC 에서 로그인
  const pc = makeAgent(s.url);
  f = await open(s, pc, '/login');
  r = await pc('POST', '/login', { _csrf: f.csrf, loginId: member.loginId, password: member.password, captchaId: f.captchaId, captcha: f.captcha });
  assert.equal(r.status, 303, r.text);
  // 다른 회원
  const other = makeAgent(s.url);
  f = await open(s, other, '/signup');
  r = await other('POST', '/signup', { ...member, loginId: 'kim_npki', name: '김철수', email: 'kim@example.com', mobile: '01099998888', _csrf: f.csrf, captchaId: f.captchaId, captcha: f.captcha });
  assert.equal(r.status, 303, r.text);

  // 휴대폰: 공개키를 올리고 번호를 받음
  f = await open(s, phone, '/my/npki/transfer');
  assert.match(f.page.text, /data-xfer-start/);
  const csrfPhone = hidden(f.page.text, '_csrf') || /id="xfer-csrf" value="([^"]+)"/.exec(f.page.text)[1];
  const ecdh = crypto.createECDH('prime256v1');
  const phonePub = ecdh.generateKeys().toString('base64url');
  r = await phone('POST', '/my/npki/transfer', { _csrf: 'bad', pub: phonePub });
  assert.equal(r.status, 403);
  r = await phone('POST', '/my/npki/transfer', { _csrf: csrfPhone, pub: 'short' });
  assert.equal(r.status, 400);
  r = await phone('POST', '/my/npki/transfer', { _csrf: csrfPhone, pub: phonePub });
  const { id } = JSON.parse(r.text);
  assert.match(id, /^\d{8}$/);

  // 다른 회원은 번호를 알아도 못 씀
  r = await other('GET', `/my/npki/transfer/${id}/key`);
  assert.equal(r.status, 404);
  r = await other('GET', `/my/npki/transfer/${id}`);
  assert.equal(r.status, 404);

  // PC: 공개키를 받아 암호화해 보냄
  r = await phone('GET', `/my/npki/transfer/${id}`);
  assert.deepEqual(JSON.parse(r.text), { ok: true, ready: false });
  r = await pc('GET', `/my/npki/transfer/${id}/key`);
  assert.equal(JSON.parse(r.text).pub, phonePub);
  const pcEcdh = crypto.createECDH('prime256v1');
  const pcPub = pcEcdh.generateKeys();
  const aes = pcEcdh.computeSecret(Buffer.from(phonePub, 'base64url'));
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', aes, iv);
  const plain = JSON.stringify({ items: [{ cert: CERT.toString('base64'), key: KEY.toString('base64') }] });
  const data = Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
  const fpc = await open(s, pc, '/my/npki/transfer');
  const csrfPc = /id="xfer-csrf" value="([^"]+)"/.exec(fpc.page.text)[1];
  r = await pc('POST', `/my/npki/transfer/${id}`, { _csrf: csrfPc, pub: pcPub.toString('base64url'), iv: iv.toString('base64url'), data: data.toString('base64url') });
  assert.equal(r.status, 200, r.text);
  r = await pc('POST', `/my/npki/transfer/${id}`, { _csrf: csrfPc, pub: pcPub.toString('base64url'), iv: iv.toString('base64url'), data: data.toString('base64url') });
  assert.notEqual(r.status, 200, '두 번 보낼 수 없음');

  // 휴대폰: 받아서 풂 (WebCrypto ECDH deriveKey AES-GCM-256 = 공유 비밀 그대로)
  r = await phone('GET', `/my/npki/transfer/${id}`);
  const got = JSON.parse(r.text);
  assert.equal(got.ready, true);
  const key = ecdh.computeSecret(Buffer.from(got.pub, 'base64url'));
  const raw = Buffer.from(got.data, 'base64url');
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(got.iv, 'base64url'));
  d.setAuthTag(raw.subarray(raw.length - 16));
  const out = JSON.parse(Buffer.concat([d.update(raw.subarray(0, raw.length - 16)), d.final()]).toString());
  assert.equal(out.items[0].cert, CERT.toString('base64'));
  // 한 번 받으면 사라짐
  r = await phone('GET', `/my/npki/transfer/${id}`);
  assert.equal(r.status, 404);
});

test('PC 인증서 도우미: 파일 고르기 없음, 도우미 주소만 허용, 내려받는 도우미에 이 사이트 주소가 들어감', async (t) => {
  const s = await startStack({ limits: { signup: { limit: 100, windowMs: 60000 }, login: { limit: 100, windowMs: 60000 } } });
  t.after(() => s.close());
  const agent = makeAgent(s.url);
  let f = await open(s, agent, '/signup');
  let r = await agent('POST', '/signup', { ...member, _csrf: f.csrf, captchaId: f.captchaId, captcha: f.captcha });
  assert.equal(r.status, 303, r.text);
  for (const p of ['/my/npki', '/my/npki/transfer']) {
    r = await agent('GET', p);
    assert.equal(r.status, 200, p);
    assert.ok(!/type="file"/.test(r.text), `${p}: 파일 고르기 없음`);
    assert.match(r.text, /data-npki-load/);
    assert.match(r.text, /data-npki-helper="http:\/\/127\.0\.0\.1:47321"/);
    assert.match(r.headers.get('content-security-policy'), /connect-src 'self' http:\/\/127\.0\.0\.1:47321/);
  }
  // 다른 화면은 도우미 주소를 열어 주지 않음
  r = await agent('GET', '/lookup');
  assert.ok(!/127\.0\.0\.1:47321/.test(r.headers.get('content-security-policy') || ''));

  r = await fetch(s.url + '/npki-helper/download');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'application/zip');
  const zip = Buffer.from(await r.arrayBuffer());
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  const text = zip.toString('utf8');
  assert.ok(text.includes('hjn-npki-helper.bat') && text.includes('hjn-npki-helper.ps1'));
  const origin = new URL(s.url).origin;
  assert.ok(text.includes(`$AllowedOrigins = @('${origin}')`), '도우미는 이 사이트에만 답함');
  assert.ok(!text.includes('__ALLOWED_ORIGIN__'));
});
