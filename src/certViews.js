'use strict';
/**
 * 공동인증서 연결, 증명서 인터넷 발급, 내 발급 문서, 문서 진위확인 화면.
 * 바깥에서 온 값은 모두 esc() 로 글자로만 출력합니다.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { esc, dt, layout, fieldError, aria, errorSummary } = require('./views');

const V = {};
for (const f of ['npki.js', 'npki-ui.js']) {
  try {
    V[f] = crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, '..', 'public', f))).digest('hex').slice(0, 10);
  } catch { V[f] = '0'; }
}
const SCRIPTS = `<script src="/static/npki.js?v=${V['npki.js']}" defer></script>
<script src="/static/npki-ui.js?v=${V['npki-ui.js']}" defer></script>`;

/** 동의 안내 표 (행정누리가 준 문구 그대로) */
function consentBox(notice, name, checked, errors) {
  if (!notice) return '';
  const rows = (notice.rows || []).map((r) => `<tr><th scope="row">${esc(r.label)}</th><td>${esc(r.text)}</td></tr>`).join('');
  return `<fieldset class="consent">
<legend>${esc(notice.title)} <span class="req">(필수)</span></legend>
<div class="table-wrap"><table class="info">${rows}</table></div>
<label class="check"><input type="checkbox" name="${esc(name)}" value="true"${checked ? ' checked' : ''} required${aria(errors, name)}> 위 내용을 읽었으며 개인정보 수집·이용에 동의합니다.</label>
${fieldError(errors, name)}
</fieldset>`;
}

/** 공동인증서 파일 고르기 + 비밀번호 (비밀번호·파일은 서버로 보내지 않는다: name 이 없음) */
function certPicker() {
  return `<fieldset class="npki">
<legend>공동인증서</legend>
<p class="hint">PC에 있는 공동인증서 폴더에서 <strong>signCert.der</strong>와 <strong>signPri.key</strong> 두 파일을 함께 고르세요.
  보통 <code>C:\\Users\\(사용자)\\AppData\\LocalLow\\NPKI\\(발급기관)\\USER\\(인증서 폴더)</code> 에 있습니다 (이동식 디스크는 <code>NPKI</code> 폴더).</p>
<div class="field"><label for="npki-files">인증서 파일 2개</label>
  <input id="npki-files" type="file" multiple accept=".der,.key" data-npki-files></div>
<div class="field"><label for="npki-dir">또는 인증서 폴더째 고르기</label>
  <input id="npki-dir" type="file" webkitdirectory data-npki-files></div>
<div class="cert-card" data-npki-info hidden></div>
<div class="field"><label for="npki-pw">인증서 비밀번호</label>
  <input id="npki-pw" type="password" maxlength="64" autocomplete="off" data-npki-pw></div>
<p class="hint">인증서 비밀번호와 개인키는 이 브라우저 안에서만 쓰고 어디로도 보내지 않습니다. 서버로는 인증서(공개 정보)와 전자서명 값만 갑니다.</p>
<p class="err" role="alert" data-npki-msg></p>
<input type="hidden" name="cert" value="">
<input type="hidden" name="signature" value="">
</fieldset>`;
}

function npkiPage(ctx, { status = {}, consents = [], values = {}, errors = {}, message = '', notice = '', csrf }) {
  const npkiNotice = consents.find((c) => c.key === 'npki');
  const linked = status.linked;
  return layout(ctx, '공동인증서', `
<h1>공동인증서</h1>
${notice ? `<div class="alert alert-ok" role="status"><p>${esc(notice)}</p></div>` : ''}
${errorSummary(errors, message)}
${linked ? `<section class="card">
<h2>연결된 공동인증서</h2>
<dl class="kv">
  <dt>소유자</dt><dd>${esc(status.holder)}</dd>
  <dt>발급기관</dt><dd>${esc(status.issuer)}</dd>
  <dt>유효기간</dt><dd>${dt(status.notAfter).slice(0, 10)}까지</dd>
  <dt>행정등록부</dt><dd>${esc(status.name)} (${esc(status.regNo)})</dd>
  <dt>연결한 때</dt><dd>${dt(status.linkedAt).slice(0, 16)}</dd>
  <dt>마지막 사용</dt><dd>${status.lastUsedAt ? dt(status.lastUsedAt).slice(0, 16) : '-'}</dd>
</dl>
<div class="actions"><a class="btn primary" href="/my/certs">증명서 발급</a></div>
<form method="post" action="/my/npki/revoke">
<input type="hidden" name="_csrf" value="${esc(csrf)}">
<button type="submit" class="btn danger" data-confirm="공동인증서 연결을 끊습니다. 다시 연결하려면 창구에서 연결코드를 새로 받아야 합니다.">연결 끊기</button>
</form>
<p class="hint">인증서를 새로 받았거나 갱신했다면 연결을 끊고 창구에서 연결코드를 다시 받아 연결하세요.</p>
</section>` : `<div class="alert"><p>공동인증서로 본인 증명서(기본증명서·가족관계증명서·기본등록표 등·초본)를 인터넷으로 발급받을 수 있습니다.</p>
<ol>
  <li>신분증을 가지고 창구에 오셔서 <strong>공동인증서 연결코드</strong>(24시간 동안 한 번)를 받으세요.</li>
  <li>아래에 행정등록번호와 연결코드를 넣고, 본인 명의 공동인증서로 서명하면 연결됩니다.</li>
  <li>연결한 뒤에는 창구에 오지 않고 <a href="/my/certs">증명서 발급</a>에서 바로 발급받습니다.</li>
</ol></div>
<form method="post" action="/my/npki" data-npki="register" novalidate>
<input type="hidden" name="_csrf" value="${esc(csrf)}">
<div class="field"><label for="regNo">행정등록번호</label>
  <input id="regNo" name="regNo" maxlength="30" autocomplete="off" inputmode="numeric" placeholder="예: 19850301-12345-1234567-8" value="${esc(values.regNo)}" required${aria(errors, 'regNo')}>
  ${fieldError(errors, 'regNo')}</div>
<div class="field"><label for="code">연결코드</label>
  <input id="code" name="code" maxlength="9" autocomplete="one-time-code" inputmode="numeric" placeholder="0000-0000" required${aria(errors, 'code')}>
  ${fieldError(errors, 'code')}</div>
${consentBox(npkiNotice, 'consent', values.consent, errors)}
${certPicker()}
<div class="actions"><button type="submit" class="btn primary">인증서로 서명하고 연결</button></div>
</form>`}
${status.checksChain === false ? '<p class="hint">이 기관은 창구 연결코드(대면 본인확인)로 인증서를 묶습니다.</p>' : ''}
${SCRIPTS}`, 'my');
}

function certsPage(ctx, { forms = [], consents = [], issued = [], values = {}, errors = {}, message = '', notice = '', issuedNo = '', linked, csrf }) {
  const issueNotice = consents.find((c) => c.key === 'issue');
  const opts = forms.map((f) => `<option value="${esc(f.formId)}"${String(values.formId) === String(f.formId) ? ' selected' : ''}>${esc(f.name)}</option>`).join('');
  const rows = issued.map((d) => `<tr>
  <td data-label="문서확인번호">${esc(d.issueNo)}</td>
  <td data-label="증명서">${esc(d.certType)}</td>
  <td data-label="용도">${esc(d.purpose)}</td>
  <td data-label="발급">${dt(d.issuedAt).slice(0, 16)}</td>
  <td data-label="파일">${d.hasPdf ? `<a href="/my/certs/${encodeURIComponent(d.issueNo)}/pdf" target="_blank" rel="noopener">보기·출력</a> · <a href="/my/certs/${encodeURIComponent(d.issueNo)}/pdf?download=1">내려받기</a>` : '-'}</td>
</tr>`).join('');
  return layout(ctx, '증명서 발급', `
<h1>증명서 발급</h1>
${issuedNo ? `<div class="alert alert-ok" role="status"><p><strong>발급했습니다.</strong> 문서확인번호 ${esc(issuedNo)}</p>
<p><a class="btn primary" href="/my/certs/${encodeURIComponent(issuedNo)}/pdf" target="_blank" rel="noopener">보기·출력</a>
 <a class="btn" href="/my/certs/${encodeURIComponent(issuedNo)}/pdf?download=1">PDF 내려받기</a></p>
<p class="hint">받는 기관은 <a href="/verify">문서 진위확인</a>에서 문서확인번호로 발급 사실을 확인할 수 있습니다.</p></div>` : ''}
${notice ? `<div class="alert alert-ok" role="status"><p>${esc(notice)}</p></div>` : ''}
${errorSummary(errors, message)}
${linked ? `<form method="post" action="/my/certs" data-npki="issue" novalidate>
<input type="hidden" name="_csrf" value="${esc(csrf)}">
<div class="field"><label for="formId">증명서 종류</label>
  <select id="formId" name="formId" required${aria(errors, 'formId')}><option value="">고르세요</option>${opts}</select>
  ${fieldError(errors, 'formId')}</div>
<div class="field"><label for="purpose">용도</label>
  <input id="purpose" name="purpose" maxlength="100" placeholder="예: 회사 제출" value="${esc(values.purpose)}" required${aria(errors, 'purpose')}>
  ${fieldError(errors, 'purpose')}</div>
${consentBox(issueNotice, 'consent', values.consent, errors)}
${certPicker()}
<p class="hint">인터넷 발급은 수수료가 없습니다. 본인 것만 발급됩니다. 가족관계증명서에는 부모·배우자·자녀의 정보가 함께 실립니다.</p>
<div class="actions"><button type="submit" class="btn primary">인증서로 서명하고 발급</button></div>
</form>` : `<div class="alert"><p>먼저 <a href="/my/npki">공동인증서를 연결</a>해 주세요. 창구에서 받은 연결코드가 필요합니다.</p></div>`}
<h2>내가 발급받은 증명서</h2>
${issued.length ? `<div class="table-wrap"><table class="list stack">
<thead><tr><th>문서확인번호</th><th>증명서</th><th>용도</th><th>발급</th><th>파일</th></tr></thead>
<tbody>${rows}</tbody></table></div>` : '<p class="empty">아직 발급받은 증명서가 없습니다.</p>'}
${SCRIPTS}`, 'my');
}

function verifyPage(ctx, { values = {}, errors = {}, message = '', result = null, pdfToken = '', csrf }) {
  let out = '';
  if (result) {
    out = result.found ? `<section class="card" aria-live="polite">
<h2>발급 사실이 있습니다</h2>
<dl class="kv">
  <dt>문서확인번호</dt><dd>${esc(result.issueNo)}</dd>
  <dt>증명서</dt><dd>${esc(result.certType)}</dd>
  <dt>발급일시</dt><dd>${dt(result.issuedAt).slice(0, 16)}</dd>
  <dt>대상자</dt><dd>${esc(result.subject || '-')}</dd>
  <dt>신청인</dt><dd>${esc(result.applicant || '-')}</dd>
  <dt>발급 방법</dt><dd>${esc(result.issuedBy)}</dd>
</dl>
${result.regNoChecked ? (result.regNoMatched
    ? (pdfToken ? `<p><strong>행정등록번호가 맞습니다.</strong> 보관된 원본과 받은 문서를 대조해 보세요.</p>
<p><a class="btn primary" href="/verify/pdf/${esc(pdfToken)}" target="_blank" rel="noopener">원본 보기 (10분 동안)</a></p>` : '<p>행정등록번호가 맞습니다. 다만 보관된 원본 파일이 없습니다.</p>')
    : '<p class="err">문서에 적힌 행정등록번호와 맞지 않습니다. 위·변조를 의심해 보세요.</p>') : ''}
</section>` : `<div class="alert alert-error" role="alert"><p><strong>그 문서확인번호로 발급한 기록이 없습니다.</strong></p><p>번호를 다시 확인하고, 그래도 없으면 위·변조 문서일 수 있으니 발급 기관에 문의하세요.</p></div>`;
  }
  return layout(ctx, '문서 진위확인', `
<h1>문서 진위확인</h1>
<p>이 기관이 발급한 증명서(창구·인터넷)가 실제로 발급된 것인지 확인합니다. 로그인하지 않아도 됩니다.</p>
${errorSummary(errors, message)}
<form method="post" action="/verify" novalidate>
<input type="hidden" name="_csrf" value="${esc(csrf)}">
<div class="field"><label for="issueNo">문서확인번호</label>
  <input id="issueNo" name="issueNo" maxlength="20" placeholder="예: 2026-000123" value="${esc(values.issueNo)}" required${aria(errors, 'issueNo')}>
  ${fieldError(errors, 'issueNo')}</div>
<div class="field"><label for="regNo">문서에 적힌 행정등록번호 (선택)</label>
  <p class="hint" id="regNo-hint">함께 넣으면 보관된 원본(PDF)을 받아 받은 문서와 한 줄씩 대조할 수 있습니다.</p>
  <input id="regNo" name="regNo" maxlength="30" autocomplete="off" value="${esc(values.regNo)}" aria-describedby="regNo-hint">
</div>
<div class="actions"><button type="submit" class="btn primary">확인</button></div>
</form>
${out}`, 'verify');
}

module.exports = { npkiPage, certsPage, verifyPage, consentBox };
