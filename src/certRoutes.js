'use strict';
/**
 * 공동인증서 연결(/my/npki), 증명서 인터넷 발급(/my/certs), 문서 진위확인(/verify).
 *
 * 공동인증서 개인키·비밀번호는 브라우저(public/npki.js) 안에서만 씁니다. 이 서버는 인증서(공개 정보)와 서명 값만 받아
 * 행정누리로 넘기고, 서명할 문장은 행정누리가 준 1회용 값으로 여기서 만들어 브라우저에 줍니다.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { CSP, isSecure } = require('./security');
const cv = require('./certViews');
const views = require('./views');
const { NuriApiError } = require('./nuriClient');

const ISSUE_NO_RE = /^\d{4}-\d{6}$/;
const REG_NO_RE = /^[0-9A-Za-z-]{6,30}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const B64_RE = /^[A-Za-z0-9+/=]{16,20000}$/;

const HELPER_DIR = path.join(__dirname, '..', 'helper');
const HOST_RE = /^[A-Za-z0-9.-]{1,253}(:\d{1,5})?$|^\[[0-9A-Fa-f:.]{2,45}\](:\d{1,5})?$/;

/** 압축하지 않은(stored) zip. 파일 몇 개짜리 도우미 묶음용 */
function storedZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const data = f.data;
    const crc = zlib.crc32(data) >>> 0;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(0, 8);
    lh.writeUInt32LE(0, 10); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    locals.push(lh, name, data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(0, 10);
    ch.writeUInt32LE(0, 12); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(name.length, 28); ch.writeUInt16LE(0, 30); ch.writeUInt16LE(0, 32); ch.writeUInt16LE(0, 34); ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(0, 38); ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name);
    offset += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

/** 이 전자민원 사이트 주소를 넣은 인증서 도우미 묶음 (ps1 은 Windows PowerShell 5.1 이 한글을 읽게 BOM 을 붙임) */
function helperZip(origin) {
  const crlf = (t) => t.replace(/\r?\n/g, '\r\n');
  const ps1 = fs.readFileSync(path.join(HELPER_DIR, 'hjn-npki-helper.ps1'), 'utf8').replace('__ALLOWED_ORIGIN__', origin.replace(/'/g, ''));
  const bat = fs.readFileSync(path.join(HELPER_DIR, 'hjn-npki-helper.bat'), 'utf8');
  return storedZip([
    { name: 'hjn-npki-helper.bat', data: Buffer.from(crlf(bat), 'utf8') },
    { name: 'hjn-npki-helper.ps1', data: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(crlf(ps1), 'utf8')]) },
  ]);
}

function createCertRoutes(h) {
  const { nuri, config, limiters, send, readForm, csrfToken, verifyCsrf, notFound, tooMany, rc, redirect, sessions } = h;
  const csrf = (req, res) => csrfToken(req, res, config.cookieSecure);
  const BAD_CSRF = '화면을 연 지 오래되었거나 잘못된 요청입니다. 다시 해 주세요.';

  /** 진위확인 원본: 10분 동안만 여는 1회용 주소 (메모리) */
  const verifyPdfs = new Map();
  function keepPdf(b64, issueNo) {
    const now = Date.now();
    for (const [k, v] of verifyPdfs) if (v.expires < now) verifyPdfs.delete(k);
    while (verifyPdfs.size >= 200) verifyPdfs.delete(verifyPdfs.keys().next().value);
    const token = crypto.randomBytes(18).toString('base64url');
    verifyPdfs.set(token, { b64, issueNo, expires: now + 10 * 60_000 });
    return token;
  }

  function needLogin(req, res, url) {
    if (req.member) return false;
    redirect(res, `/login?next=${encodeURIComponent(url.pathname + url.search)}`);
    return true;
  }

  function memberGone(req, res, e) {
    if (e instanceof NuriApiError && e.code === 'member_not_found') {
      sessions.destroy(req, res);
      redirect(res, '/login');
      return true;
    }
    return false;
  }

  function json(res, status, body) {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(body));
  }

  function pdf(res, b64, fileName, download) {
    const buf = Buffer.from(String(b64 || ''), 'base64');
    if (buf.length < 5 || buf.subarray(0, 5).toString('latin1') !== '%PDF-') return notFound(res);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const name = String(fileName || 'certificate.pdf').replace(/[\r\n"\\]/g, '_');
    res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="certificate.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.end(buf);
  }

  async function consents(ip) {
    try {
      return (await nuri.certForms(ip)) || {};
    } catch (e) {
      if (e instanceof NuriApiError) return {};
      throw e;
    }
  }

  /* ------------------------------------------------------------ 공동인증서 연결 */

  async function showNpki(req, res, ip, url, extra = {}, status = 200) {
    if (needLogin(req, res, url)) return;
    if (!limiters.read.take(ip)) return tooMany(res, limiters.read, ip);
    let st;
    try {
      st = (await nuri.npkiStatus(req.member.memberId, ip)) || {};
    } catch (e) {
      if (memberGone(req, res, e)) return;
      throw e;
    }
    const forms = await consents(ip);
    const notice = url.searchParams.get('linked') === '1' ? '공동인증서를 연결했습니다. 이제 증명서를 바로 발급받을 수 있습니다.'
      : url.searchParams.get('revoked') === '1' ? '공동인증서 연결을 끊었습니다.' : '';
    send(res, status, cv.npkiPage(rc(req), { status: st, consents: forms.consents || [], notice, csrf: csrf(req, res), ...extra }));
  }

  /** 서명할 문장 만들기 (브라우저 → 여기 → 행정누리 1회용 값) */
  /** 발급 전에 인증서 확인을 미리 시작 (행정누리가 뒤에서 함). 실패해도 발급 때 다시 확인하므로 조용히 넘어간다 */
  async function precheck(req, res, ip) {
    if (!req.member) return json(res, 401, { ok: false });
    if (!limiters.action.take(ip)) return json(res, 429, { ok: false });
    const form = await readForm(req);
    if (!verifyCsrf(req, form._csrf)) return json(res, 403, { ok: false, message: BAD_CSRF });
    const cert = String(form.cert || '');
    if (!/^[A-Za-z0-9+/=]{100,24000}$/.test(cert)) return json(res, 400, { ok: false });
    try {
      const r = await nuri.npkiPrecheck(req.member.memberId, cert, ip);
      return json(res, 200, { ok: true, started: !!(r && r.started) });
    } catch (e) {
      if (e instanceof NuriApiError) return json(res, 200, { ok: true, started: false });
      throw e;
    }
  }

  async function challenge(req, res, ip) {
    if (!req.member) return json(res, 401, { ok: false, message: '다시 로그인해 주세요.' });
    if (!limiters.action.take(ip)) return json(res, 429, { ok: false, message: '잠시 뒤에 다시 해 주세요.' });
    const form = await readForm(req);
    if (!verifyCsrf(req, form._csrf)) return json(res, 403, { ok: false, message: BAD_CSRF });
    const mid = req.member.memberId;
    try {
      if (form.purpose === 'register') {
        const regNo = String(form.regNo || '').trim();
        if (!REG_NO_RE.test(regNo)) return json(res, 400, { ok: false, message: '행정등록번호를 확인해 주세요.' });
        const c = await nuri.npkiChallenge(mid, 'register', ip);
        return json(res, 200, { ok: true, message: `HJN-NPKI|register|${mid}|${regNo}|${c.challenge}` });
      }
      if (form.purpose === 'issue') {
        const formId = String(form.formId || '').trim();
        const purpose = String(form.certPurpose || '').trim();
        if (!/^\d{1,18}$/.test(formId)) return json(res, 400, { ok: false, message: '증명서 종류를 고르세요.' });
        if (!purpose || purpose.length > 100) return json(res, 400, { ok: false, message: '용도를 100자 안으로 적어 주세요.' });
        const c = await nuri.npkiChallenge(mid, 'issue', ip);
        return json(res, 200, { ok: true, message: `HJN-NPKI|issue|${mid}|${BigInt(formId)}|${purpose}|${c.challenge}` });
      }
    } catch (e) {
      if (e instanceof NuriApiError) return json(res, 400, { ok: false, message: e.publicMessage || '다시 해 주세요.' });
      throw e;
    }
    return json(res, 400, { ok: false, message: '잘못된 요청입니다.' });
  }

  async function register(req, res, ip, url) {
    if (needLogin(req, res, url)) return;
    if (!limiters.login.take(ip)) return tooMany(res, limiters.login, ip);
    const form = await readForm(req);
    const values = { regNo: String(form.regNo || '').trim(), consent: form.consent === 'true' };
    const again = (status, errors, message = '') => showNpki(req, res, ip, url, { values, errors, message }, status);
    if (!verifyCsrf(req, form._csrf)) return again(403, {}, BAD_CSRF);
    const errors = {};
    if (!REG_NO_RE.test(values.regNo)) errors.regNo = '행정등록번호를 확인해 주세요.';
    if (!/^\d{4}-?\d{4}$/.test(String(form.code || '').trim())) errors.code = '연결코드 8자리를 넣어 주세요.';
    if (!values.consent) errors.consent = '개인정보 수집·이용에 동의해야 연결할 수 있습니다.';
    if (Object.keys(errors).length) return again(400, errors);
    if (!B64_RE.test(form.cert || '') || !B64_RE.test(form.signature || '')) return again(400, {}, '공동인증서로 서명하지 못했습니다. 인증서 파일과 비밀번호를 확인해 주세요.');
    try {
      await nuri.npkiRegister(req.member.memberId, {
        regNo: values.regNo, code: String(form.code).trim(), cert: form.cert, signature: form.signature, consent: true,
      }, ip);
    } catch (e) {
      if (memberGone(req, res, e)) return;
      if (e instanceof NuriApiError) return again(400, {}, e.publicMessage || '연결하지 못했습니다.');
      throw e;
    }
    redirect(res, '/my/npki?linked=1');
  }

  async function revoke(req, res, ip, url) {
    if (needLogin(req, res, url)) return;
    if (!limiters.action.take(ip)) return tooMany(res, limiters.action, ip);
    const form = await readForm(req);
    if (!verifyCsrf(req, form._csrf)) return showNpki(req, res, ip, url, { message: BAD_CSRF }, 403);
    try {
      await nuri.npkiRevoke(req.member.memberId, ip);
    } catch (e) {
      if (memberGone(req, res, e)) return;
      throw e;
    }
    redirect(res, '/my/npki?revoked=1');
  }

  /* ------------------------------------------------------------ 증명서 발급 */

  async function showCerts(req, res, ip, url, extra = {}, status = 200) {
    if (needLogin(req, res, url)) return;
    if (!limiters.read.take(ip)) return tooMany(res, limiters.read, ip);
    let st;
    let mine;
    try {
      st = (await nuri.npkiStatus(req.member.memberId, ip)) || {};
      mine = (await nuri.myCerts(req.member.memberId, ip)) || {};
    } catch (e) {
      if (memberGone(req, res, e)) return;
      throw e;
    }
    const forms = await consents(ip);
    const issued = url.searchParams.get('issued') || '';
    send(res, status, cv.certsPage(rc(req), {
      forms: forms.items || [], consents: forms.consents || [], issued: mine.items || [], linked: !!st.linked,
      issuedNo: ISSUE_NO_RE.test(issued) ? issued : '', csrf: csrf(req, res), ...extra,
    }));
  }

  async function issue(req, res, ip, url) {
    if (needLogin(req, res, url)) return;
    if (!limiters.action.take(ip)) return tooMany(res, limiters.action, ip);
    const form = await readForm(req);
    const values = { formId: String(form.formId || ''), purpose: String(form.purpose || '').trim(), consent: form.consent === 'true' };
    const again = (status, errors, message = '') => showCerts(req, res, ip, url, { values, errors, message }, status);
    if (!verifyCsrf(req, form._csrf)) return again(403, {}, BAD_CSRF);
    const errors = {};
    if (!/^\d{1,18}$/.test(values.formId)) errors.formId = '증명서 종류를 고르세요.';
    if (!values.purpose || values.purpose.length > 100) errors.purpose = '용도를 100자 안으로 적어 주세요.';
    if (!values.consent) errors.consent = '개인정보 수집·이용에 동의해야 발급할 수 있습니다.';
    if (Object.keys(errors).length) return again(400, errors);
    if (!B64_RE.test(form.cert || '') || !B64_RE.test(form.signature || '')) return again(400, {}, '공동인증서로 서명하지 못했습니다. 인증서 파일과 비밀번호를 확인해 주세요.');
    let out;
    try {
      out = await nuri.issueCert(req.member.memberId, {
        formId: Number(values.formId), purpose: values.purpose, cert: form.cert, signature: form.signature, consent: true,
      }, ip);
    } catch (e) {
      if (memberGone(req, res, e)) return;
      if (e instanceof NuriApiError) return again(400, {}, e.publicMessage || '발급하지 못했습니다.');
      throw e;
    }
    redirect(res, `/my/certs?issued=${encodeURIComponent(out.issueNo)}`);
  }

  async function myPdf(req, res, ip, url, no) {
    if (needLogin(req, res, url)) return;
    if (!limiters.read.take(ip)) return tooMany(res, limiters.read, ip);
    let out;
    try {
      out = await nuri.myCert(req.member.memberId, no, ip);
    } catch (e) {
      if (memberGone(req, res, e)) return;
      if (e instanceof NuriApiError && e.status === 404) return notFound(res);
      throw e;
    }
    pdf(res, out.pdf, out.fileName, url.searchParams.get('download') === '1');
  }

  /* ------------------------------------------------------------ 문서 진위확인 */

  function showVerify(req, res, extra = {}, status = 200) {
    send(res, status, cv.verifyPage(rc(req), { csrf: csrf(req, res), ...extra }));
  }

  async function verify(req, res, ip) {
    if (!limiters.action.take(ip)) return tooMany(res, limiters.action, ip);
    const form = await readForm(req, { allowMultipart: true });
    const values = {
      issueNo: String(form.issueNo || '').trim(), issueDate: String(form.issueDate || '').trim(), regNo: String(form.regNo || '').trim(),
    };
    if (!verifyCsrf(req, form._csrf)) return showVerify(req, res, { values, message: BAD_CSRF }, 403);
    const errors = {};
    if (!ISSUE_NO_RE.test(values.issueNo)) errors.issueNo = '문서확인번호는 2026-000123 모양입니다.';
    if (!DATE_RE.test(values.issueDate)) errors.issueDate = '증명서에 적힌 발급일자를 넣어 주세요.';
    if (values.regNo && !REG_NO_RE.test(values.regNo)) errors.regNo = '행정등록번호를 확인해 주세요.';
    // 받은 PDF 파일: 내용 지문(SHA-256)만 행정누리에 보내 원본과 같은 파일인지 묻는다 (파일은 보내지도 남기지도 않음)
    const file = (form._files || []).find((f) => f.field === 'file' && f.data && f.data.length > 0);
    if (file && !file.data.subarray(0, 5).equals(Buffer.from('%PDF-'))) errors.file = 'PDF 파일만 확인할 수 있습니다.';
    if (Object.keys(errors).length) return showVerify(req, res, { values, errors }, 400);
    const sha256 = file ? crypto.createHash('sha256').update(file.data).digest('hex') : null;
    let result;
    try {
      result = await nuri.verifyCert({ issueNo: values.issueNo, issueDate: values.issueDate, regNo: values.regNo || null, sha256 }, ip);
    } catch (e) {
      if (e instanceof NuriApiError) return showVerify(req, res, { values, message: e.publicMessage || '확인하지 못했습니다.' }, 400);
      throw e;
    }
    const pdfToken = result && result.pdf ? keepPdf(result.pdf, result.issueNo) : '';
    if (result) delete result.pdf;
    showVerify(req, res, { values, result, pdfToken, fileName: file ? file.filename : '' });
  }

  function verifyPdf(req, res, ip, token) {
    if (!limiters.read.take(ip)) return tooMany(res, limiters.read, ip);
    const v = verifyPdfs.get(token);
    if (!v || v.expires < Date.now()) return send(res, 404, views.errorPage(rc(req), 404, '열 수 없습니다', '원본 보기 시간(10분)이 지났습니다. 진위확인을 다시 해 주세요.'));
    pdf(res, v.b64, `원본_${v.issueNo}.pdf`, false);
  }

  /* ------------------------------------------------------------ PC → 휴대폰 인증서 옮기기 (중계만, 내용은 못 봄) */

  /** 인증번호 앞 8자리 → { memberId, phonePub, expires, payload }. 3분, 한 번 */
  const transfers = new Map();
  const XFER_MS = 3 * 60_000;
  function sweep() {
    const now = Date.now();
    for (const [k, v] of transfers) if (v.expires < now) transfers.delete(k);
  }
  const PUB_RE = /^[A-Za-z0-9_-]{80,100}$/;

  async function xferStart(req, res, ip) {
    if (!req.member) return json(res, 401, { ok: false, message: '다시 로그인해 주세요.' });
    if (!limiters.action.take(ip)) return json(res, 429, { ok: false, message: '잠시 뒤에 다시 해 주세요.' });
    const form = await readForm(req);
    if (!verifyCsrf(req, form._csrf)) return json(res, 403, { ok: false, message: BAD_CSRF });
    if (!PUB_RE.test(form.pub || '')) return json(res, 400, { ok: false, message: '잘못된 요청입니다.' });
    sweep();
    for (const [k, v] of transfers) if (v.memberId === req.member.memberId) transfers.delete(k);
    if (transfers.size > 5000) return json(res, 503, { ok: false, message: '잠시 뒤에 다시 해 주세요.' });
    let id;
    do { id = String(crypto.randomInt(10_000_000, 100_000_000)); } while (transfers.has(id));
    transfers.set(id, { memberId: req.member.memberId, phonePub: form.pub, expires: Date.now() + XFER_MS, payload: null, tries: 0 });
    return json(res, 200, { ok: true, id, expiresInSeconds: XFER_MS / 1000 });
  }

  function mine(req, id) {
    sweep();
    const t = transfers.get(id);
    return t && req.member && t.memberId === req.member.memberId ? t : null;
  }

  function xferKey(req, res, ip, id) {
    if (!req.member) return json(res, 401, { ok: false, message: '다시 로그인해 주세요.' });
    if (!limiters.action.take(ip)) return json(res, 429, { ok: false, message: '잠시 뒤에 다시 해 주세요.' });
    const t = mine(req, id);
    if (!t || t.payload) return json(res, 404, { ok: false, message: '인증번호가 맞지 않거나 시간이 지났습니다. 휴대폰에서 다시 받아 주세요.' });
    return json(res, 200, { ok: true, pub: t.phonePub });
  }

  async function xferSend(req, res, ip, id) {
    if (!req.member) return json(res, 401, { ok: false, message: '다시 로그인해 주세요.' });
    if (!limiters.action.take(ip)) return json(res, 429, { ok: false, message: '잠시 뒤에 다시 해 주세요.' });
    const form = await readForm(req);
    if (!verifyCsrf(req, form._csrf)) return json(res, 403, { ok: false, message: BAD_CSRF });
    const t = mine(req, id);
    if (!t || t.payload) return json(res, 404, { ok: false, message: '인증번호가 맞지 않거나 시간이 지났습니다.' });
    if (!PUB_RE.test(form.pub || '') || !/^[A-Za-z0-9_-]{16}$/.test(form.iv || '') || !/^[A-Za-z0-9_-]{100,60000}$/.test(form.data || '')) {
      return json(res, 400, { ok: false, message: '잘못된 요청입니다.' });
    }
    t.payload = { pub: form.pub, iv: form.iv, data: form.data };
    return json(res, 200, { ok: true });
  }

  function xferPoll(req, res, ip, id) {
    if (!req.member) return json(res, 401, { ok: false, message: '다시 로그인해 주세요.' });
    if (!limiters.read.take(ip)) return json(res, 429, { ok: false, message: '잠시 뒤에 다시 해 주세요.' });
    const t = mine(req, id);
    if (!t) return json(res, 404, { ok: false, message: '시간이 지났습니다. 인증번호를 다시 받아 주세요.' });
    if (!t.payload) return json(res, 200, { ok: true, ready: false });
    transfers.delete(id);
    return json(res, 200, { ok: true, ready: true, ...t.payload });
  }

  /* ------------------------------------------------------------ 길 찾기 */

  /** 인증서 선택창이 있는 화면: 이 PC 의 인증서 도우미(127.0.0.1)에만 더 물어볼 수 있게 한다 */
  function allowHelper(res) {
    res.setHeader('Content-Security-Policy', `${CSP}; connect-src 'self' ${cv.HELPER_ORIGIN}`);
  }

  function helperDownload(req, res) {
    const host = String(req.headers.host || '');
    if (!HOST_RE.test(host)) return notFound(res);
    const origin = `${isSecure(req, config.trustProxy) ? 'https' : 'http'}://${host.toLowerCase()}`;
    const zip = helperZip(origin);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="hjn-npki-helper.zip"');
    res.setHeader('Content-Length', zip.length);
    res.setHeader('Cache-Control', 'no-store');
    res.end(zip);
  }

  async function get(req, res, ip, url) {
    const p = url.pathname;
    if (p === '/npki-helper/download') return (helperDownload(req, res), true);
    if (p === '/my/npki' || p === '/my/certs' || p === '/my/npki/transfer') allowHelper(res);
    if (p === '/my/npki') return (await showNpki(req, res, ip, url), true);
    if (p === '/my/certs') return (await showCerts(req, res, ip, url), true);
    let mm = /^\/my\/certs\/(\d{4}-\d{6})\/pdf$/.exec(p);
    if (mm) return (await myPdf(req, res, ip, url, mm[1]), true);
    if (p === '/verify') {
      const q = url.searchParams;
      const no = String(q.get('no') || '').trim();
      const day = String(q.get('date') || '').trim();
      return (showVerify(req, res, { values: { issueNo: ISSUE_NO_RE.test(no) ? no : '', issueDate: DATE_RE.test(day) ? day : '' } }), true);
    }
    if (p === '/my/npki/transfer') {
      if (needLogin(req, res, url)) return true;
      return (send(res, 200, cv.transferPage(rc(req), { csrf: csrf(req, res) })), true);
    }
    mm = /^\/my\/npki\/transfer\/(\d{8})\/key$/.exec(p);
    if (mm) return (xferKey(req, res, ip, mm[1]), true);
    mm = /^\/my\/npki\/transfer\/(\d{8})$/.exec(p);
    if (mm) return (xferPoll(req, res, ip, mm[1]), true);
    mm = /^\/verify\/pdf\/([A-Za-z0-9_-]{20,40})$/.exec(p);
    if (mm) return (verifyPdf(req, res, ip, mm[1]), true);
    return false;
  }

  async function post(req, res, ip, url) {
    const p = url.pathname;
    if (p === '/my/npki/challenge') return (await challenge(req, res, ip), true);
    if (p === '/my/npki/precheck') return (await precheck(req, res, ip), true);
    if (p === '/my/npki') return (await register(req, res, ip, url), true);
    if (p === '/my/npki/revoke') return (await revoke(req, res, ip, url), true);
    if (p === '/my/certs') return (await issue(req, res, ip, url), true);
    if (p === '/verify') return (await verify(req, res, ip), true);
    if (p === '/my/npki/transfer') return (await xferStart(req, res, ip), true);
    const xm = /^\/my\/npki\/transfer\/(\d{8})$/.exec(p);
    if (xm) return (await xferSend(req, res, ip, xm[1]), true);
    return false;
  }

  return { get, post };
}

module.exports = { createCertRoutes, helperZip, storedZip };
