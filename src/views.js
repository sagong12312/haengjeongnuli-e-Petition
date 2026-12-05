'use strict';
/**
 * 화면 HTML. 민원 내용·처리 결과 등 바깥에서 온 값은 모두 esc() 로 글자로만 출력합니다 (XSS 방지, 규격 6).
 */
const { KINDS, CATEGORIES, NOTIFY_METHODS } = require('./validation');

/** 정적 파일 주소 뒤에 내용 지문(?v=)을 붙여, 휴대폰이 한 번 받은 파일을 다시 받지 않게 한다 (파일이 바뀌면 주소도 바뀜) */
const ASSET_V = (() => {
  const fs = require('node:fs');
  const path = require('node:path');
  const crypto = require('node:crypto');
  const v = {};
  for (const f of ['style.css', 'app.js', 'theme.js']) {
    try {
      v[f] = crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, '..', 'public', f))).digest('hex').slice(0, 10);
    } catch { v[f] = '0'; }
  }
  return v;
})();

function esc(v) {
  if (v === null || v === undefined) return '';
  return String(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** "2026-11-16T10:05" → "2026-11-16 10:05" */
function dt(v) {
  return v ? esc(String(v).replace('T', ' ')) : '-';
}

/** 글 속 전화번호(02-123-4567, 1588-1234 등)를 눌러서 거는 링크로 */
function telLinks(text) {
  return esc(text).replace(/(?<![\d-])(0\d{1,2}-\d{3,4}-\d{4}|1[5-9]\d{2}-\d{4})(?![\d-])/g,
    (m) => `<a href="tel:${m.replace(/-/g, '')}">${m}</a>`);
}

function layout(ctx, title, body, active = '') {
  const nav = [
    ['/complaints/new', '민원 신청', 'new'],
    ['/lookup', '처리상황 조회', 'lookup'],
    ['/consultations', '공개 상담', 'consult'],
    ['/dispositions', '행정처분 공개', 'disp'],
    ['/notices', '공지사항', 'notice'],
    ['/faq', '자주 묻는 질문', 'faq'],
    ['/help', '도움말', 'help'],
  ].map(([href, label, key]) =>
    `<li><a href="${href}"${key === active ? ' aria-current="page"' : ''}>${label}</a></li>`).join('');
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0f1f45">
<meta name="format-detection" content="telephone=no">
<meta name="apple-mobile-web-app-title" content="전자민원">
<title>${esc(title)} | ${esc(ctx.orgName)} 행정누리 전자민원</title>
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" href="/static/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/static/icon-180.png">
<script src="/static/theme.js?v=${ASSET_V['theme.js']}"></script>
<link rel="stylesheet" href="/static/style.css?v=${ASSET_V['style.css']}">
<script src="/static/app.js?v=${ASSET_V['app.js']}" defer></script>
</head>
<body>
<a class="skip" href="#main">본문 바로가기</a>
<header class="site">
  <div class="topbar wrap">
    <a class="brand" href="/"><span class="org">${esc(ctx.orgName)}</span> 행정누리 전자민원</a>
    <button type="button" class="menu-btn" data-menu-toggle aria-expanded="false" aria-controls="site-menu">메뉴</button>
  </div>
  <div class="menu-panel" id="site-menu">
  <div class="util wrap">
    <ul aria-label="회원 메뉴">${ctx.member
    ? `<li><span class="who">${esc(ctx.member.name)}님</span></li>${ctx.sessionIdleSec ? `<li><button type="button" class="linkish session-left" data-session-idle="${Number(ctx.sessionIdleSec)}" title="누르면 로그인 시간을 연장합니다">자동 로그아웃 <span data-left>${Math.floor(ctx.sessionIdleSec / 60)}분</span></button></li>` : ''}<li><a href="/my"${active === 'my' ? ' aria-current="page"' : ''}>내 민원</a></li><li><a href="/my/certs">증명서 발급</a></li><li><a href="/my/profile">내 정보</a></li><li><a href="/logout">로그아웃</a></li>`
    : `<li><a href="/login"${active === 'login' ? ' aria-current="page"' : ''}>로그인</a></li><li><a href="/signup"${active === 'signup' ? ' aria-current="page"' : ''}>회원가입</a></li>`}</ul>
    <button type="button" class="btn small" data-font-toggle aria-pressed="false">글자 크게</button>
    <button type="button" class="btn small theme-toggle" data-theme-toggle aria-label="화면 색 바꾸기"><span class="ico" aria-hidden="true" data-theme-ico>◐</span> <span data-theme-name>자동</span></button>
    <button type="button" class="btn small" data-contrast-toggle aria-pressed="false">고대비</button>
  </div>
  <div class="wrap navrow">
    <nav aria-label="주 메뉴"><ul>${nav}</ul></nav>
  </div>
  </div>
</header>
<main id="main" class="wrap">
${body}
</main>
<footer class="site">
  <div class="wrap">
    <p><a href="/guide">민원 안내</a> · <a href="/help">도움말</a> · <a href="/contact">찾아오는 길</a> · <a href="/stats">처리 통계</a> · <a href="/verify">문서 진위확인</a> · <a href="/sitemap">전체 메뉴</a> · <a href="/terms">이용약관</a> · <a href="/privacy"><strong>개인정보 처리방침</strong></a> · <a href="/en" lang="en">English</a></p>
    <p>${esc(ctx.orgName)} · 문의 ${telLinks(ctx.orgContact)}</p>
    <p>법정민원(구비서류·수수료가 있는 민원)은 <a href="https://www.gov.kr" rel="noopener noreferrer">정부24</a> 또는 기관 민원 창구에서 신청하세요.</p>
  </div>
</footer>
<nav class="tabbar no-print" aria-label="자주 쓰는 메뉴">
  <a href="/complaints/new"${active === 'new' ? ' aria-current="page"' : ''}><svg class="tab-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zm17.71-10.21a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>신청</a>
  <a href="/lookup"${active === 'lookup' ? ' aria-current="page"' : ''}><svg class="tab-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>조회</a>
  <a href="${ctx.member ? '/my' : '/login'}"${active === 'my' || active === 'login' ? ' aria-current="page"' : ''}><svg class="tab-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zm0 2.25c-3 0-9 1.5-9 4.5V21h18v-2.25c0-3-6-4.5-9-4.5z"/></svg>${ctx.member ? '내 민원' : '로그인'}</a>
  <a href="/sitemap"><svg class="tab-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 6h18v2H3V6zm0 5h18v2H3v-2zm0 5h18v2H3v-2z"/></svg>전체</a>
</nav>
<a class="to-top no-print" href="#main" data-to-top hidden>맨 위로</a>
</body>
</html>`;
}

/** 처리기한까지 남은 날 (D-3, D-day, 기한 지남). 한국 시각 기준 날짜로 센다 */
function dday(deadlineAt, now = Date.now()) {
  const t = Date.parse(String(deadlineAt || '').replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(deadlineAt || '')) ? '' : '+09:00'));
  if (!Number.isFinite(t)) return '';
  const day = (ms) => Math.floor((ms + 9 * 3600_000) / 86400_000);
  const n = day(t) - day(now);
  if (n > 0) return `D-${n}`;
  if (n === 0) return 'D-day';
  return '기한 지남';
}

function ddayBadge(d) {
  const t = dday(d);
  if (!t) return '';
  return ` <span class="badge ${t === '기한 지남' ? 'st-new' : t === 'D-day' || t === 'D-1' ? 'st-progress' : 'st-received'}">${t}</span>`;
}

function fieldError(errors, key) {
  return errors && errors[key] ? `<p class="err" id="${key}-err">${esc(errors[key])}</p>` : '';
}

function aria(errors, key) {
  return errors && errors[key] ? ` aria-invalid="true" aria-describedby="${key}-err"` : '';
}

function errorSummary(errors, message) {
  const items = Object.values(errors || {});
  if (!items.length && !message) return '';
  return `<div class="alert alert-error" role="alert">
  <p><strong>${esc(message || '입력한 내용을 확인해 주세요.')}</strong></p>
  ${items.length ? `<ul>${items.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : ''}
</div>`;
}

function captchaField(captchaId, errors) {
  return `<div class="field captcha">
  <label for="captcha">자동입력 방지 <span class="req">(필수)</span></label>
  <p class="hint">그림에 보이는 숫자 5자리를 적어 주세요. 잘 안 보이면 <a href="?refresh=${Date.now()}">새 그림 받기</a>를 누르세요.</p>
  <img src="/captcha/${esc(captchaId)}.svg" alt="자동입력 방지 숫자 그림" width="200" height="64">
  <input type="hidden" name="captchaId" value="${esc(captchaId)}">
  <input id="captcha" name="captcha" inputmode="numeric" autocomplete="off" maxlength="5" required${aria(errors, 'captcha')}>
  ${fieldError(errors, 'captcha')}
</div>`;
}

/* ------------------------------------------------------------------ 첫 화면 */

function home(ctx, notices = [], { popular = [], stats = null } = {}) {
  const list = notices.length ? `<ul class="news">${notices.map((n) =>
    `<li><a href="/notices/${encodeURIComponent(String(n.id))}">${n.pinned ? '<span class="badge st-progress">고정</span> ' : ''}${esc(n.title)}</a> <time>${dt(n.createdAt).slice(0, 10)}</time></li>`).join('')}</ul>`
    : '<p class="empty">올라온 공지사항이 없습니다.</p>';
  return layout(ctx, '첫 화면', `
<section class="hero">
  <h1>${esc(ctx.orgName)} 행정누리 전자민원</h1>
  <p>질의·건의·고충·기타 민원을 인터넷으로 신청하고, 처리 상황을 확인할 수 있습니다.</p>
</section>
<div class="cards">
  <a class="card" href="/complaints/new"><h2>민원 신청</h2><p>질의·건의·고충·기타 민원을 글로 접수합니다.</p></a>
  <a class="card" href="/lookup"><h2>처리상황 조회</h2><p>접수번호와 조회 비밀번호로 처리 상황과 결과를 봅니다.</p></a>
  <a class="card" href="/consultations"><h2>공개 상담</h2><p>민원인이 공개에 동의한 처리 사례를 찾아봅니다.</p></a>
  <a class="card" href="/dispositions"><h2>행정처분 공개</h2><p>식품위생법·공중위생관리법 위반 업소 행정처분을 봅니다.</p></a>
  <a class="card" href="/guide"><h2>민원 안내</h2><p>민원 종류별 처리기간과 신청 방법을 봅니다.</p></a>
  <a class="card" href="/stats"><h2>처리 통계</h2><p>최근 12개월 접수·처리 건수, 평균 처리일, 만족도를 봅니다.</p></a>
</div>
${stats ? `<section class="home-stats" aria-labelledby="hs-t">
  <h2 id="hs-t">최근 12개월 처리 현황 <a class="more" href="/stats">자세히</a></h2>
  <ul class="nums">
    <li><strong>${esc(Number(stats.received || 0).toLocaleString('ko-KR'))}</strong><span>접수</span></li>
    <li><strong>${esc(Number(stats.done || 0).toLocaleString('ko-KR'))}</strong><span>처리</span></li>
    ${stats.avgDays != null ? `<li><strong>${esc(stats.avgDays)}일</strong><span>평균 처리</span></li>` : ''}
    ${stats.onTimeRate != null ? `<li><strong>${esc(stats.onTimeRate)}%</strong><span>기한 안 처리</span></li>` : ''}
  </ul>
</section>` : ''}
<section class="home-notices">
  <h2>공지사항 <a class="more" href="/notices">더 보기</a></h2>
  ${list}
</section>
${popular.length ? `<section class="home-notices">
  <h2>많이 본 공개 상담 <a class="more" href="/consultations?sort=views">더 보기</a></h2>
  <ol class="news">${popular.map((c) => `<li><a href="/consultations/${encodeURIComponent(String(c.id))}">${esc(c.title)}</a> <span class="hint">${esc(c.categoryLabel || '')}</span></li>`).join('')}</ol>
</section>` : ''}
<p class="quick no-print"><a class="btn" href="/help/which">어떤 민원인지 모르겠어요</a> <a class="btn" href="/help/deadline">처리기한 계산</a> <a class="btn" href="/contact">문의·찾아오는 길</a></p>
${ctx.member ? '' : `<p class="hint">회원으로 가입하면 접수번호·조회 비밀번호 없이 <a href="/my">내 민원</a>에서 처리 상황을 보고, 신청서에 이름·연락처가 미리 채워집니다. <a href="/signup">회원가입</a></p>`}
<div class="notice">
  <h2>알아 두세요</h2>
  <ul>
    <li>구비서류나 수수료가 있는 <strong>법정민원</strong>은 이곳에서 받지 않습니다. <a href="https://www.gov.kr" rel="noopener noreferrer">정부24</a> 또는 기관 민원 창구를 이용해 주세요.</li>
    <li>사진(jpg·png), PDF, 한글(hwp·hwpx) 파일을 3개까지(하나에 5MB) 붙일 수 있습니다.</li>
    <li>처리기한은 민원 처리에 관한 법률 시행령 기준으로 행정누리가 근무시간·공휴일을 따져 정합니다.</li>
  </ul>
</div>`);
}

/* ------------------------------------------------------------------ 민원 신청 */

function complaintForm(ctx, { values = {}, errors = {}, message = '', csrf, captchaId }) {
  const v = values;
  const kindOpts = Object.entries(KINDS).map(([k, label]) =>
    `<label class="radio"><input type="radio" name="kind" value="${k}"${v.kind === k ? ' checked' : ''} required> ${label}</label>`).join('');
  const notifyOpts = ['<option value="">자동 (휴대전화가 있으면 문자, 없으면 이메일)</option>']
    .concat(NOTIFY_METHODS.map((m) => `<option value="${esc(m)}"${v.notifyMethod === m ? ' selected' : ''}>${esc(m)}</option>`)).join('');
  const input = (name, label, attrs = '', hint = '') => `<div class="field">
  <label for="${name}">${label}</label>
  ${hint ? `<p class="hint">${hint}</p>` : ''}
  <input id="${name}" name="${name}" value="${esc(v[name])}" ${attrs}${aria(errors, name)}>
  ${fieldError(errors, name)}
</div>`;

  return layout(ctx, '민원 신청', `
<h1>민원 신청</h1>
${errorSummary(errors, message)}
${ctx.member ? `<p class="hint">${esc(ctx.member.name)}님 회원 정보로 이름·연락처를 채웠습니다. 이번 신청에만 바꿔 적어도 됩니다. 신청한 민원은 <a href="/my">내 민원</a>에서 볼 수 있습니다.</p>` : ''}
<p class="hint" data-draft-note hidden>쓰던 내용을 이 브라우저에서 불러왔습니다. <button type="button" class="linkish" data-draft-clear>지우고 새로 쓰기</button></p>
<form method="post" action="/complaints" enctype="multipart/form-data" novalidate data-draft="complaint">
<input type="hidden" name="_csrf" value="${esc(csrf)}">

<fieldset>
  <legend>민원 종류 <span class="req">(필수)</span></legend>
  <div class="radios">${kindOpts}</div>
  ${fieldError(errors, 'kind')}
  <p class="hint">질의민원은 법령 해석을 묻는 경우 처리기간이 14일, 제도·절차를 묻는 경우 7일입니다.</p>
  <label class="check"><input type="checkbox" name="lawInterpretation" value="true"${v.lawInterpretation === 'true' ? ' checked' : ''}> (질의민원만) 법령 해석을 묻는 질의입니다</label>
  <p class="hint">구비서류·수수료가 있는 법정민원은 <a href="https://www.gov.kr" rel="noopener noreferrer">정부24</a>나 기관 민원 창구에서 신청해 주세요.</p>
  <div class="field">
    <label for="category">민원 분야 <span class="req">(필수)</span></label>
    <p class="hint" id="category-hint">무슨 일에 관한 민원인지 고르면 담당 부서를 빨리 찾습니다. 잘 모르면 “기타”를 고르세요. <a href="/guide#categories">분야 안내</a></p>
    <select id="category" name="category" required aria-describedby="category-hint${errors && errors.category ? ' category-err' : ''}"${errors && errors.category ? ' aria-invalid="true"' : ''}>
      <option value="">분야를 골라 주세요</option>
      ${Object.entries(CATEGORIES).map(([k, [label, ex]]) => `<option value="${k}"${v.category === k ? ' selected' : ''}>${esc(label)} (${esc(ex)})</option>`).join('')}
    </select>
    ${fieldError(errors, 'category')}
  </div>
</fieldset>

<fieldset>
  <legend>신청인</legend>
  ${input('name', '이름 <span class="req">(필수)</span>', 'maxlength="100" autocomplete="name" required')}
  ${input('mobile', '휴대전화', 'type="tel" maxlength="20" inputmode="tel" autocomplete="tel" placeholder="010-1234-5678"')}
  ${input('homePhone', '집 전화', 'type="tel" maxlength="20" inputmode="tel" placeholder="02-123-4567"', '휴대전화가 없으면 적어 주세요.')}
  ${input('email', '이메일', 'type="email" maxlength="200" autocomplete="email"')}
  ${input('address', '주소', 'maxlength="500" autocomplete="street-address"', '우편으로 통지받으려면 꼭 적어 주세요.')}
  ${input('fax', '팩스', 'type="tel" maxlength="20" inputmode="tel" placeholder="02-123-4567"', '팩스로 통지받으려면 지역번호부터 적어 주세요.')}
  <div class="field">
    <label for="notifyMethod">처리 결과 통지 방법</label>
    <select id="notifyMethod" name="notifyMethod"${aria(errors, 'notifyMethod')}>${notifyOpts}</select>
    ${fieldError(errors, 'notifyMethod')}
  </div>
</fieldset>

<fieldset>
  <legend>민원 내용</legend>
  ${input('title', '제목 <span class="req">(필수)</span>', 'maxlength="300" required')}
  <div class="similar" data-similar-for="title" aria-live="polite" hidden></div>
  <div class="field">
    <label for="content">내용 <span class="req">(필수)</span></label>
    <p class="hint">20,000자 이내. 주민등록번호 등 꼭 필요하지 않은 개인정보는 적지 마세요.</p>
    <textarea id="content" name="content" rows="12" maxlength="20000" required${aria(errors, 'content')}>${esc(v.content)}</textarea>
    ${fieldError(errors, 'content')}
  </div>
  <div class="field">
    <label for="files">첨부파일 (선택)</label>
    <p class="hint" id="files-hint">사진(jpg·png), PDF, 한글(hwp·hwpx) 파일을 3개까지, 하나에 5MB까지 붙일 수 있습니다. 신분증 사진 등 필요 없는 개인정보는 붙이지 마세요.</p>
    <input id="files" name="files" type="file" multiple accept=".jpg,.jpeg,.png,.pdf,.hwp,.hwpx" aria-describedby="files-hint${errors && errors.files ? ' files-err' : ''}"${errors && errors.files ? ' aria-invalid="true"' : ''}>
    ${fieldError(errors, 'files')}
  </div>
</fieldset>

<fieldset>
  <legend>처리상황 조회 비밀번호${ctx.member ? ' (회원은 선택)' : ''}</legend>
  ${ctx.member ? '<p class="hint">회원은 <a href="/my">내 민원</a>에서 처리 상황을 보므로 정하지 않아도 됩니다. 정해 두면 로그인하지 않고도 접수번호로 조회할 수 있습니다.</p>' : ''}
  <p class="hint">영문과 숫자를 섞어 8~20자. 이 비밀번호는 전자민원에 저장하지 않으며, <strong>잊으면 인터넷으로 조회할 수 없습니다</strong>.</p>
  <div class="field">
    <label for="password">비밀번호${ctx.member ? '' : ' <span class="req">(필수)</span>'}</label>
    <input id="password" name="password" type="password" minlength="8" maxlength="20" autocomplete="new-password"${ctx.member ? '' : ' required'}${aria(errors, 'password')}>
    ${fieldError(errors, 'password')}
  </div>
  <div class="field">
    <label for="password2">비밀번호 확인${ctx.member ? '' : ' <span class="req">(필수)</span>'}</label>
    <input id="password2" name="password2" type="password" minlength="8" maxlength="20" autocomplete="new-password"${ctx.member ? '' : ' required'}${aria(errors, 'password2')}>
    ${fieldError(errors, 'password2')}
  </div>
</fieldset>

<fieldset>
  <legend>개인정보 동의</legend>
  <p class="hint">각 항목을 따로 읽고 동의해 주세요 (개인정보 보호법 제22조). 선택 항목은 동의하지 않아도 민원을 접수할 수 있습니다.</p>
  <label class="check consent-all"><input type="checkbox" data-check-all="consent"> <strong>아래 항목에 모두 동의합니다</strong> (선택 항목 포함)</label>
  <h3 class="consent-h">1. 개인정보 수집·이용 동의 <span class="req">(필수)</span></h3>
  <table class="privacy">
    <caption>개인정보 수집·이용 안내 (개인정보 보호법 제15조)</caption>
    <tbody>
      <tr><th scope="row">수집 항목</th><td>필수: 이름, 민원 내용 / 선택: 휴대전화, 집 전화, 이메일, 주소, 팩스 (통지 방법에 따라 해당 항목은 필수)</td></tr>
      <tr><th scope="row">수집·이용 목적</th><td>민원 접수·처리(담당 부서 이관·부서 간 협의 포함), 처리 상황 및 결과 통지</td></tr>
      <tr><th scope="row">보유·이용 기간</th><td>${esc(ctx.privacyRetention)}</td></tr>
      <tr><th scope="row">동의를 거부할 권리와 불이익</th><td>동의를 거부할 수 있습니다. 다만 동의하지 않으면 인터넷으로 민원을 접수할 수 없으며, 기관 민원 창구·우편 등 다른 방법으로 신청하실 수 있습니다.</td></tr>
    </tbody>
  </table>
  <label class="check"><input type="checkbox" name="privacyConsent" value="true" data-consent="consent"${v.privacyConsent === 'true' ? ' checked' : ''}${aria(errors, 'privacyConsent')}> 위 개인정보 수집·이용에 동의합니다.</label>
  ${fieldError(errors, 'privacyConsent')}

  <h3 class="consent-h">2. 개인정보 제3자 제공 동의 <span class="opt">(선택)</span></h3>
  <table class="privacy"><tbody>
    <tr><th scope="row">제공받는 자</th><td>민원 소관 행정기관·공공기관 (민원 이송·처리 협조 기관)</td></tr>
    <tr><th scope="row">제공 목적</th><td>민원 이송, 관계 기관 협조·사실 확인</td></tr>
    <tr><th scope="row">제공 항목</th><td>이름, 연락처, 주소, 민원 내용, 첨부파일</td></tr>
    <tr><th scope="row">보유·이용 기간</th><td>제공받는 기관의 민원 처리 기록 보존기간</td></tr>
    <tr><th scope="row">동의를 거부할 권리와 불이익</th><td>거부해도 민원은 접수됩니다. 다만 다른 기관의 협조가 필요한 처리가 늦어질 수 있습니다 (법령에 따른 이송은 동의와 관계없이 할 수 있습니다).</td></tr>
  </tbody></table>
  <label class="check"><input type="checkbox" name="thirdPartyConsent" value="true" data-consent="consent"${v.thirdPartyConsent === 'true' ? ' checked' : ''}> 위 제3자 제공에 동의합니다.</label>

  <h3 class="consent-h">3. 민감정보 처리 동의 <span class="opt">(선택)</span></h3>
  <p class="hint">민원 내용·첨부에 건강, 장애 등 민감정보가 들어 있으면 민원 처리에만 씁니다. 동의하지 않으면 민감정보는 적지 말아 주세요.</p>
  <label class="check"><input type="checkbox" name="sensitiveConsent" value="true" data-consent="consent"${v.sensitiveConsent === 'true' ? ' checked' : ''}> 민감정보 처리에 동의합니다.</label>

  <h3 class="consent-h">4. 만족도 조사·민원서비스 평가 동의 <span class="opt">(선택)</span></h3>
  <p class="hint">처리가 끝난 뒤 만족도 조사 연락을 드리고, 민원서비스 평가 기관(국민권익위원회 등)에 이름·연락처·처리 결과를 제공할 수 있습니다. 조사·평가가 끝나면 지웁니다. 거부해도 불이익이 없습니다.</p>
  <label class="check"><input type="checkbox" name="surveyConsent" value="true" data-consent="consent"${v.surveyConsent === 'true' ? ' checked' : ''}> 만족도 조사·평가를 위한 제공에 동의합니다.</label>

  <h3 class="consent-h">5. 만 14세 미만이신가요?</h3>
  <label class="check"><input type="checkbox" name="minor" value="true"${v.minor === 'true' ? ' checked' : ''}> 신청인이 만 14세 미만입니다 (법정대리인 동의가 필요합니다 — 개인정보 보호법 제22조의2)</label>
  <div class="field"><label for="guardianName">법정대리인 이름</label><input id="guardianName" name="guardianName" value="${esc(v.guardianName)}" maxlength="100"${aria(errors, 'guardianName')}>${fieldError(errors, 'guardianName')}</div>
  <div class="field"><label for="guardianPhone">법정대리인 연락처</label><input id="guardianPhone" name="guardianPhone" type="tel" value="${esc(v.guardianPhone)}" maxlength="20" placeholder="010-1234-5678"${aria(errors, 'guardianPhone')}>${fieldError(errors, 'guardianPhone')}</div>
  <label class="check"><input type="checkbox" name="guardianConsent" value="true"${v.guardianConsent === 'true' ? ' checked' : ''}${aria(errors, 'guardianConsent')}> 법정대리인으로서 위 내용에 동의합니다.</label>
  ${fieldError(errors, 'guardianConsent')}
</fieldset>

<fieldset>
  <legend>공개 상담 게시 동의 (선택)</legend>
  <p class="hint">처리가 끝난 뒤 민원 내용과 처리 결과를 공개 상담으로 다른 분들이 볼 수 있게 해도 되는지 묻습니다. 동의하셔도 담당 공무원이 개인정보를 확인한 뒤 게시하며, 이름은 가리고(예: 홍*동) 연락처·주소는 공개하지 않습니다.</p>
  <label class="check"><input type="checkbox" name="publicConsent" value="true"${v.publicConsent === 'true' ? ' checked' : ''}> 공개 상담 게시에 동의합니다.</label>
</fieldset>

${captchaField(captchaId, errors)}

<div class="actions"><button type="submit" class="btn primary">민원 신청</button></div>
</form>`, 'new');
}

function complaintDone(ctx, data) {
  return layout(ctx, '접수 완료', `
<h1>민원이 접수되었습니다</h1>
<div class="receipt" role="status">
  <p class="sr-only" aria-live="polite" data-copy-status></p>
  <dl>
    <dt>접수번호</dt><dd><span class="big">${esc(data.receiptNo)}</span> <button type="button" class="btn small copy-btn no-print" data-copy="${esc(data.receiptNo)}" aria-label="접수번호 ${esc(data.receiptNo)} 복사">복사</button></dd>
    <dt>민원 종류</dt><dd>${esc(data.kindLabel)}</dd>
    <dt>접수 일시</dt><dd>${dt(data.receivedAt)}</dd>
    <dt>처리기한</dt><dd>${dt(data.deadlineAt)}</dd>
    ${data.files ? `<dt>첨부파일</dt><dd>${esc(String(data.files))}개</dd>` : ''}
  </dl>
</div>
<div class="alert alert-warn">
  <p><strong>접수번호를 꼭 적어 두세요.</strong> 처리 상황은 접수번호와 신청할 때 정한 조회 비밀번호로 확인합니다.</p>
  <p><strong>비밀번호를 잊으면 인터넷으로 조회할 수 없으니 기관(${esc(ctx.orgContact)})에 문의하세요.</strong></p>
  ${ctx.member ? '<p>회원으로 신청하셨으므로 <a href="/my">내 민원</a>에서 언제든 다시 볼 수 있습니다.</p>' : '<p>이 화면은 다시 열 수 없습니다. 필요하면 지금 인쇄하거나 화면을 저장해 두세요.</p>'}
</div>
<p class="actions no-print" data-draft-done="complaint"><button type="button" class="btn" data-print>접수증 인쇄</button>
  <button type="button" class="btn" data-save-receipt data-no="${esc(data.receiptNo)}" data-kind="${esc(data.kindLabel)}" data-at="${esc(data.receivedAt)}" data-due="${esc(data.deadlineAt)}" data-org="${esc(ctx.orgName)}">접수 정보 파일로 저장</button>
  ${data.deadlineAt ? `<button type="button" class="btn" data-ics="${esc(data.deadlineAt)}" data-ics-title="민원 처리기한 ${esc(data.receiptNo)}">처리기한 달력에 넣기</button>` : ''}
  ${ctx.member ? '<a class="btn primary" href="/my">내 민원으로 가기</a>' : '<a class="btn" href="/lookup">처리상황 조회로 가기</a>'}</p>`, 'new');
}

/* ------------------------------------------------------------------ 처리상황 조회 */

function lookupForm(ctx, { values = {}, errors = {}, message = '', csrf, captchaId }) {
  return layout(ctx, '처리상황 조회', `
<h1>처리상황 조회</h1>
${errorSummary(errors, message)}
<form method="post" action="/lookup" novalidate>
<input type="hidden" name="_csrf" value="${esc(csrf)}">
<div class="field">
  <label for="receiptNo">접수번호 <span class="req">(필수)</span></label>
  <input id="receiptNo" name="receiptNo" value="${esc(values.receiptNo)}" placeholder="2026-000123" maxlength="15" autocomplete="off" required${aria(errors, 'receiptNo')}>
  ${fieldError(errors, 'receiptNo')}
</div>
<div class="field">
  <label for="password">조회 비밀번호 <span class="req">(필수)</span></label>
  <input id="password" name="password" type="password" maxlength="20" autocomplete="current-password" required${aria(errors, 'password')}>
  ${fieldError(errors, 'password')}
</div>
${captchaField(captchaId, errors)}
<div class="actions"><button type="submit" class="btn primary">조회</button></div>
</form>
<p class="hint">비밀번호를 5번 틀리면 30분 동안 조회할 수 없습니다. 비밀번호를 잊었다면 기관(${esc(ctx.orgContact)})에 문의하세요.</p>`, 'lookup');
}

function statusBadge(status, label) {
  const cls = { RECEIVED: 'st-received', IN_PROGRESS: 'st-progress', DONE: 'st-done' }[status] || '';
  return `<span class="badge ${cls}">${esc(label || status)}</span>`;
}

/** 처리 단계 막대: 접수 → 처리 중 → 처리 완료 */
function stageBar(d) {
  const at = { RECEIVED: 1, IN_PROGRESS: 2, DONE: 3 }[d.status];
  if (!at) return '';
  const names = ['접수', d.supplement ? '보완 기다림' : '담당 배정·처리 중', d.statusLabel === '취하' ? '취하' : '처리 완료'];
  return `<ol class="stage" aria-label="처리 단계">${names.map((n, i) => {
    const step = i + 1;
    const cls = step < at ? 'done' : step === at ? 'now' : '';
    return `<li class="${cls}"${step === at ? ' aria-current="step"' : ''}><span class="dot" aria-hidden="true">${step < at || at === 3 ? '✓' : step}</span>${esc(n)}${step < at ? '<span class="sr-only"> (지남)</span>' : ''}</li>`;
  }).join('')}</ol>`;
}

/** 처리 과정 단계마다 덧붙이는 쉬운 설명 */
const STEP_HELP = {
  '담당 배정': '담당 부서·담당자가 정해졌습니다.',
  '처리기간 연장': '관계 기관 협조나 현장 확인 등 불가피한 사유로 처리기간이 연장되었습니다. 사유와 새 기한은 문서로 알려 드립니다.',
  '진행상황 통지': '처리 진행 상황을 알려 드렸습니다.',
  '보완 요구': '서류나 내용을 보완해 달라고 요청했습니다. 기한 안에 내 주세요. 보완하는 동안은 처리기간에 넣지 않습니다.',
  '보완기간 연장': '요청하신 대로 보완 기한을 늦췄습니다.',
  '보완요구서 반송': '보완요구서가 주소 불분명으로 돌아왔습니다. 주소·연락처를 기관에 알려 주세요.',
  '보완 완료': '보완을 확인하고 처리를 다시 시작했습니다.',
  '보완기간 경과': '보완 기한이 지났습니다. 다시 보완을 요구하거나 민원문서를 반려할 수 있습니다.',
  '직권 보정': '신청서의 사소한 오류(오타 등)를 담당 공무원이 바로잡았습니다.',
  '장애 기간 제외': '정보시스템 장애로 처리하지 못한 시간만큼 처리기한을 늦췄습니다.',
  '민원문서 반려': '정한 기간까지 보완하지 않아 민원문서를 돌려 드렸습니다. 보완해서 다시 신청할 수 있습니다.',
  '취하 간주 종결': '보완요구서가 두 번 반송되어 취하한 것으로 보아 종결했습니다.',
  '처리 완료': '처리를 마쳤습니다. 아래 처리 결과를 확인하세요.',
};

/** 본인에게: 지금 기다리는 보완요구 */
function supplementBox(d) {
  const s = d.supplement;
  if (!s) return '';
  return `<section class="alert alert-warn supplement" role="alert">
  <h2>${s.again ? '다시 보완이 필요합니다' : '보완이 필요합니다'}</h2>
  <dl class="meta">
    <dt>보완할 내용</dt><dd><div class="text">${esc(s.items)}</div></dd>
    <dt>보완 기한</dt><dd>${esc(s.dueDate)}${ddayBadge(s.dueDate + 'T18:00')}</dd>
    <dt>요청 방법</dt><dd>${esc(s.method)}</dd>
  </dl>
  <p>서류는 기관 민원실에 내거나 우편으로 보내 주세요. 설명으로 보완할 수 있으면 아래 <a href="#addendum-text">추가 의견</a>에 적어 보내도 됩니다.
  기한 안에 보완하기 어려우면 기관에 기한 연장을 요청할 수 있습니다(2회까지).</p>
  <p class="hint">보완하는 동안은 처리기간에 넣지 않습니다. ${s.again ? '이번에도 보완하지 않으면 민원문서가 반려될 수 있습니다.' : '기한 안에 보완하지 않으면 다시 요구하거나 반려될 수 있습니다.'}</p>
</section>`;
}

/** 5-2 / 5-4 공통 상세 */
function complaintDetail(d, { showName = true } = {}) {
  const steps = Array.isArray(d.steps) ? d.steps : [];
  const r = d.result;
  const result = r ? `
<section class="result">
  <h2>처리 결과</h2>
  <dl class="meta">
    <dt>결과</dt><dd>${esc(r.type)}</dd>
    <dt>처리 완료</dt><dd>${dt(r.completedAt)}</dd>
    ${r.notifiedBy ? `<dt>통지 방법</dt><dd>${esc(r.notifiedBy)}</dd>` : ''}
  </dl>
  <div class="text">${esc(r.text)}</div>
  ${r.remedy ? `
  <div class="remedy" role="note">
    <h3>거부 이유와 구제절차 안내</h3>
    <p class="hint">민원 처리에 관한 법률 제27조 제3항에 따라 알려 드립니다.</p>
    <div class="text">${esc(r.remedy)}</div>
  </div>` : ''}
</section>` : '';

  return `${stageBar(d)}
${supplementBox(d)}
<dl class="meta">
  <dt>접수번호</dt><dd>${esc(d.receiptNo)}</dd>
  <dt>민원 종류</dt><dd>${esc(d.kindLabel)}</dd>
  ${d.categoryLabel ? `<dt>분야</dt><dd>${esc(d.categoryLabel)}</dd>` : ''}
  ${showName ? `<dt>신청인</dt><dd>${esc(d.name)}</dd>` : ''}
  ${d.status ? `<dt>처리 상태</dt><dd>${statusBadge(d.status, d.statusLabel)}</dd>` : ''}
  <dt>접수 일시</dt><dd>${dt(d.receivedAt)}</dd>
  ${d.deadlineAt ? `<dt>처리기한</dt><dd>${dt(d.deadlineAt)}${d.status !== 'DONE' ? ddayBadge(d.deadlineAt) : ''}${d.deadlineMoved ? '<br><small class="hint">보완하신 기간(또는 정보시스템 장애 기간)은 처리기간에 넣지 않아 그만큼 늦춰졌습니다.</small>' : ''}${d.status !== 'DONE' ? ` <button type="button" class="btn small no-print" data-ics="${esc(d.deadlineAt)}" data-ics-title="민원 처리기한 ${esc(d.receiptNo)}">달력에 넣기</button>` : ''}</dd>` : ''}
  <dt>담당 부서</dt><dd>${esc(d.dept) || '배정 전'}</dd>
</dl>
<section>
  <h2>${esc(d.title)}</h2>
  <div class="text">${esc(d.content)}</div>
</section>
${steps.length ? `
<section>
  <h2>처리 과정</h2>
  <ol class="steps">${steps.map((s) => `<li><span class="step">${esc(s.step)}</span> <time>${dt(s.at)}</time>${STEP_HELP[s.step] ? `<div class="hint small">${esc(STEP_HELP[s.step])}</div>` : ''}${s.text ? `<div class="text small">${esc(s.text)}</div>` : ''}</li>`).join('')}</ol>
</section>` : ''}
${result}`;
}

/** 처리상황 아래: 추가 의견, 취하, 만족도 (조회 때 받은 표 actionToken 으로만) */
function ownerActions(d, csrf, back) {
  if (!d.actionToken) return '';
  const hidden = `<input type="hidden" name="_csrf" value="${esc(csrf)}"><input type="hidden" name="token" value="${esc(d.actionToken)}">
<input type="hidden" name="receiptNo" value="${esc(d.receiptNo)}"><input type="hidden" name="back" value="${esc(back)}">`;
  const parts = [];
  if (d.satisfaction) {
    parts.push(`<section class="panel-box"><h2>내가 남긴 만족도</h2><p><strong>${esc(d.satisfaction.score)}점</strong> (5점 만점)</p>${d.satisfaction.comment ? `<div class="text">${esc(d.satisfaction.comment)}</div>` : ''}</section>`);
  }
  if (d.canRate) {
    const radios = [5, 4, 3, 2, 1].map((n) => `<label class="radio"><input type="radio" name="score" value="${n}" required> ${n}점${n === 5 ? ' (매우 만족)' : n === 1 ? ' (매우 불만족)' : ''}</label>`).join('');
    parts.push(`<section class="panel-box"><h2>처리 결과에 만족하시나요?</h2>
<p class="hint">답변은 기관이 민원 처리를 고치는 데 씁니다. 한 번만 남길 수 있습니다.</p>
<form method="post" action="/complaints/action">${hidden}<input type="hidden" name="action" value="rate">
<fieldset><legend>만족도 <span class="req">(필수)</span></legend><div class="radios">${radios}</div></fieldset>
<div class="field"><label for="rate-comment">의견 (선택, 1,000자 이내)</label><textarea id="rate-comment" name="comment" rows="3" maxlength="1000"></textarea></div>
<div class="actions"><button type="submit" class="btn primary">만족도 보내기</button></div></form></section>`);
  }
  if (d.canAddendum) {
    parts.push(`<section class="panel-box"><h2>추가 의견 내기</h2>
<p class="hint">처리 중인 민원에 덧붙일 내용이 있으면 적어 주세요. 담당자에게 바로 알려 드립니다. 한 민원에 5번까지, 한 번에 1,000자까지입니다.</p>
<form method="post" action="/complaints/action">${hidden}<input type="hidden" name="action" value="addendum">
<div class="field"><label for="addendum-text">추가 의견 <span class="req">(필수)</span></label><textarea id="addendum-text" name="text" rows="4" maxlength="1000" required></textarea></div>
<div class="actions"><button type="submit" class="btn">추가 의견 보내기</button></div></form></section>`);
  }
  if (d.canWithdraw) {
    parts.push(`<section class="panel-box"><h2>민원 취하</h2>
<p class="hint">처리가 끝나기 전이면 민원을 거둬들일 수 있습니다. <strong>취하하면 처리를 멈추며 되돌릴 수 없습니다.</strong> 다시 필요하면 새로 신청해 주세요.</p>
<form method="post" action="/complaints/action">${hidden}<input type="hidden" name="action" value="withdraw">
<div class="field"><label for="withdraw-reason">취하 이유 (선택, 500자 이내)</label><textarea id="withdraw-reason" name="reason" rows="2" maxlength="500"></textarea></div>
<label class="check"><input type="checkbox" name="confirm" value="true" required> 이 민원을 취하합니다.</label>
<div class="actions"><button type="submit" class="btn danger">민원 취하</button></div></form></section>`);
  }
  return parts.length ? `<div class="owner-actions no-print">${parts.join('')}</div>
<p class="hint no-print">이 화면에서 20분 안에 해 주세요. 시간이 지나면 다시 조회해야 합니다.</p>` : '';
}

function lookupResult(ctx, d, csrf) {
  return layout(ctx, '처리상황', `
<h1>처리상황</h1>
${complaintDetail(d)}
${ownerActions(d, csrf, 'lookup')}
<p class="actions no-print"><button type="button" class="btn" data-print>인쇄</button> <a class="btn" href="/lookup">다른 민원 조회</a></p>`, 'lookup');
}

/* ------------------------------------------------------------------ 목록 공통 */

function searchBox(action, q, placeholder) {
  return `<form class="search" method="get" action="${action}" role="search">
  <label for="q" class="sr-only">검색어</label>
  <input id="q" name="q" value="${esc(q)}" maxlength="100" placeholder="${esc(placeholder)}">
  <button type="submit" class="btn">검색</button>
</form>`;
}

function pager(base, data, q, extra = '') {
  const page = Number(data.page) || 1;
  const total = Number(data.totalPages) || 1;
  if (total <= 1) return '';
  const href = (p) => `${base}?page=${p}${q ? `&amp;q=${encodeURIComponent(q)}` : ''}${extra}`;
  const from = Math.max(1, page - 4);
  const to = Math.min(total, from + 9);
  let out = '<nav class="pager" aria-label="쪽 이동"><ul>';
  if (page > 1) out += `<li><a href="${href(page - 1)}">이전</a></li>`;
  for (let p = from; p <= to; p++) {
    out += p === page ? `<li><span aria-current="page">${p}</span></li>` : `<li><a href="${href(p)}">${p}</a></li>`;
  }
  if (page < total) out += `<li><a href="${href(page + 1)}">다음</a></li>`;
  return out + '</ul></nav>';
}

/* ------------------------------------------------------------------ 공개 상담 */

const SORTS = [['recent', '최근 처리순'], ['views', '많이 본 순'], ['likes', '공감 많은 순']];

function consultationList(ctx, data, q, filter = {}) {
  const items = Array.isArray(data.items) ? data.items : [];
  const kindOpts = ['<option value="">모든 종류</option>'].concat(Object.entries(KINDS).map(([k, label]) =>
    `<option value="${k}"${filter.kind === k ? ' selected' : ''}>${label}</option>`)).join('');
  const catOpts = ['<option value="">모든 분야</option>'].concat(Object.entries(CATEGORIES).map(([k, [label]]) =>
    `<option value="${k}"${filter.category === k ? ' selected' : ''}>${esc(label)}</option>`)).join('');
  const sortOpts = SORTS.map(([k, label]) => `<option value="${k}"${(filter.sort || 'recent') === k ? ' selected' : ''}>${label}</option>`).join('');
  const extra = `${filter.kind ? `&amp;kind=${encodeURIComponent(filter.kind)}` : ''}${filter.category ? `&amp;category=${encodeURIComponent(filter.category)}` : ''}${filter.sort && filter.sort !== 'recent' ? `&amp;sort=${encodeURIComponent(filter.sort)}` : ''}`;
  const rows = items.map((it) => `<tr>
  <td class="title" data-label="제목"><a href="/consultations/${encodeURIComponent(String(it.id))}">${esc(it.title)}</a></td>
  <td data-label="접수번호">${esc(it.receiptNo)}</td>
  <td data-label="종류·분야">${esc(it.kindLabel)}${it.categoryLabel ? ` · ${esc(it.categoryLabel)}` : ''}</td>
  <td data-label="신청인">${esc(it.name)}</td>
  <td data-label="담당 부서">${esc(it.dept) || '-'}</td>
  <td data-label="처리 완료">${dt(it.completedAt)}</td>
  <td class="num" data-label="조회">${esc(it.views ?? 0)}</td>
  <td class="num" data-label="공감">${esc(it.likes ?? 0)}</td>
</tr>`).join('');
  return layout(ctx, '공개 상담', `
<h1>공개 상담</h1>
<p class="hint">처리가 끝났고, 민원인이 공개에 동의했으며, 담당 공무원이 게시한 민원만 보입니다.</p>
<form class="search" method="get" action="/consultations" role="search">
  <label for="kind" class="sr-only">민원 종류</label><select id="kind" name="kind">${kindOpts}</select>
  <label for="category" class="sr-only">민원 분야</label><select id="category" name="category">${catOpts}</select>
  <label for="sort" class="sr-only">정렬</label><select id="sort" name="sort">${sortOpts}</select>
  <label for="q" class="sr-only">검색어</label>
  <input id="q" name="q" value="${esc(q)}" maxlength="100" placeholder="제목·내용 검색">
  <button type="submit" class="btn">찾기</button>
</form>
<p class="count">모두 ${esc(data.total ?? 0)}건${q ? ` · “${esc(q)}” 검색 결과` : ''}</p>
${items.length ? `<div class="table-wrap"><table class="list stack">
<thead><tr><th scope="col">제목</th><th scope="col">접수번호</th><th scope="col">종류·분야</th><th scope="col">신청인</th><th scope="col">담당 부서</th><th scope="col">처리 완료</th><th scope="col">조회</th><th scope="col">공감</th></tr></thead>
<tbody>${rows}</tbody></table></div>` : '<p class="empty">찾은 상담이 없습니다.</p>'}
${pager('/consultations', data, q, extra)}`, 'consult');
}

function consultationDetail(ctx, d, { csrf, id, liked: justLiked } = {}) {
  const related = Array.isArray(d.related) ? d.related : [];
  const liked = d.liked || justLiked;
  return layout(ctx, d.title || '공개 상담', `
<p><a href="/consultations">← 공개 상담 목록</a></p>
<h1>공개 상담</h1>
${complaintDetail(d)}
<div class="like-box no-print">
  <p>조회 ${esc(d.views ?? 0)} · 공감 <strong>${esc(d.likes ?? 0)}</strong></p>
  ${liked ? '<p role="status">이 상담이 도움이 됐다고 알려 주셨습니다. 고맙습니다.</p>'
    : `<form method="post" action="/consultations/${encodeURIComponent(String(id))}/like"><input type="hidden" name="_csrf" value="${esc(csrf)}">
  <button type="submit" class="btn">도움이 됐어요</button></form>`}
</div>
${related.length ? `<section><h2>비슷한 상담</h2><ul class="news">${related.map((r) =>
    `<li><a href="/consultations/${encodeURIComponent(String(r.id))}">${esc(r.title)}</a> <time>${dt(r.completedAt).slice(0, 10)}</time></li>`).join('')}</ul></section>` : ''}
<p class="no-print"><button type="button" class="btn" data-print>인쇄</button></p>`, 'consult');
}

/* ------------------------------------------------------------------ 행정처분 공개 */

function dispositionList(ctx, data, q) {
  const items = Array.isArray(data.items) ? data.items : [];
  const period = (it) => (it.startDate || it.endDate) ? `${esc(it.startDate || '')} ~ ${esc(it.endDate || '')}` : '-';
  const amount = (a) => (a === null || a === undefined || a === '') ? '-' : `${esc(Number(a).toLocaleString('ko-KR'))}원`;
  const rows = items.map((it) => `<tr>
  <td class="title" data-label="업소명">${esc(it.bizName)}</td>
  <td data-label="처분일">${esc(it.decidedOn)}</td>
  <td data-label="업종">${esc(it.bizType)}</td>
  <td data-label="소재지">${esc(it.address)}</td>
  <td data-label="근거 법률">${esc(it.law)}</td>
  <td data-label="처분 종류">${esc(it.kind)}</td>
  <td data-label="처분 기간">${period(it)}</td>
  <td data-label="금액">${amount(it.amount)}</td>
  <td data-label="위반 내용">${esc(it.violation)}</td>
  <td data-label="처분 근거">${esc(it.basis)}</td>
</tr>`).join('');
  return layout(ctx, '행정처분 공개', `
<h1>행정처분 공개</h1>
<p class="hint">식품위생법·공중위생관리법 위반 업소 가운데 공개하기로 한 유효한 처분을 처분일부터 1년 동안 공개합니다.</p>
${searchBox('/dispositions', q, '상호 또는 주소 검색')}
<p class="count">모두 ${esc(data.total ?? 0)}건${q ? ` · “${esc(q)}” 검색 결과` : ''}</p>
${items.length ? `<div class="table-wrap"><table class="list wide stack">
<thead><tr><th scope="col">업소명</th><th scope="col">처분일</th><th scope="col">업종</th><th scope="col">소재지</th><th scope="col">근거 법률</th><th scope="col">처분 종류</th><th scope="col">처분 기간</th><th scope="col">금액</th><th scope="col">위반 내용</th><th scope="col">처분 근거</th></tr></thead>
<tbody>${rows}</tbody></table></div>` : '<p class="empty">공개된 행정처분이 없습니다.</p>'}
${pager('/dispositions', data, q)}`, 'disp');
}

/* ------------------------------------------------------------------ 오류 */

function errorPage(ctx, status, title, message) {
  const help = status === 404 ? `
<h2>이런 곳을 찾으셨나요?</h2>
<ul><li><a href="/complaints/new">민원 신청</a></li><li><a href="/lookup">처리상황 조회</a></li><li><a href="/consultations">공개 상담</a></li><li><a href="/faq">자주 묻는 질문</a></li><li><a href="/sitemap">전체 메뉴</a></li></ul>
<form class="search" method="get" action="/consultations" role="search"><label for="eq" class="sr-only">공개 상담 검색</label>
<input id="eq" name="q" maxlength="100" placeholder="공개 상담에서 찾기"><button type="submit" class="btn">검색</button></form>`
    : status === 403 && /오래되었거나|새로 고친/.test(message) ? '<p class="hint">쓰던 민원 내용(종류·분야·제목·내용)은 이 브라우저에 임시저장되어 있어, 신청 화면을 다시 열면 불러옵니다.</p>' : '';
  return layout(ctx, title, `
<h1>${esc(title)}</h1>
<div class="alert alert-error" role="alert"><p>${esc(message)}</p></div>
${help}
<p><a class="btn" href="/">첫 화면으로</a></p>`);
}

/** 인터넷이 끊겼을 때 서비스 워커가 보여 주는 화면 (개인정보 없음) */
function offlinePage(ctx) {
  return layout(ctx, '인터넷 연결 끊김', `
<h1>인터넷 연결이 끊겼습니다</h1>
<p>휴대폰 신호나 와이파이를 확인한 뒤 <a href="/">다시 열어</a> 주세요.</p>
<ul>
  <li>쓰던 민원 신청서의 제목·내용은 이 기기에 임시저장되어 있으니, 다시 연결되면 이어서 쓸 수 있습니다.</li>
  <li>급한 민원은 ${esc(ctx.orgContact)}(으)로 전화해 주세요.</li>
</ul>`);
}

module.exports = {
  offlinePage,
  stageBar, dday, ddayBadge,
  esc, dt, layout, telLinks, home, complaintForm, complaintDone, lookupForm, lookupResult, ownerActions, complaintDetail,
  fieldError, aria, errorSummary, captchaField, searchBox, pager, statusBadge,
  consultationList, consultationDetail, dispositionList, errorPage,
};
