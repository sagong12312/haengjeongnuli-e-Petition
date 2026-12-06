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

/** PC 인증서 도우미(hjn-npki-helper)가 듣는 주소. 이 PC 안(127.0.0.1)에서만 열린다 */
const HELPER_PORT = 47321;
const HELPER_ORIGIN = `http://127.0.0.1:${HELPER_PORT}`;

/**
 * 인증서 선택창: 이 기기(브라우저)에 저장된 인증서 + PC 인증서 도우미가 공동인증서 저장 위치(NPKI)에서 찾은 인증서.
 * 파일을 직접 고르지 않는다 (공동인증서 저장 위치의 인증서만). 휴대폰은 PC 에서 가져온다.
 * 비밀번호·개인키는 서버로 보내지 않는다 (입력칸에 name 이 없음).
 */
function certPicker() {
  return `<fieldset class="npki" data-npki-picker data-npki-helper="${HELPER_ORIGIN}">
<legend>공동인증서 선택</legend>
<div class="npki-list" data-npki-list role="radiogroup" aria-label="인증서 목록"></div>
<p class="hint" data-npki-empty>목록에 인증서가 없습니다. PC에서는 <b>인증서 불러오기</b>, 휴대폰에서는 <b>PC에서 가져오기</b>를 누르세요.</p>
<div class="npki-tools">
  <button type="button" class="btn small" data-npki-load>인증서 불러오기 (PC)</button>
  <a class="btn small" href="/my/npki/transfer">휴대폰: PC에서 가져오기</a>
</div>
<div class="alert" data-npki-helper-guide hidden>
  <p><b>PC 인증서 도우미</b>가 켜져 있지 않습니다. 처음 한 번 설치하세요.</p>
  <ol class="steps">
    <li><a href="/npki-helper/download" download>인증서 도우미 내려받기</a> (zip) → 압축을 풉니다.</li>
    <li><code>hjn-npki-helper.bat</code> 를 더블클릭해 켭니다. 검은 창이 떠 있는 동안 동작합니다 (끄려면 창을 닫기).</li>
    <li>이 화면에서 다시 <b>인증서 불러오기</b>를 누르고, 도우미가 묻는 창에서 <b>예</b>를 누릅니다.</li>
  </ol>
  <p class="hint">도우미는 이 PC 안에서만 열리고 이 전자민원 사이트에만 답합니다. 공동인증서 저장 위치(<code>AppData\\LocalLow\\NPKI</code>, 이동식 디스크의 <code>NPKI</code>)의 인증서만 읽습니다.
  크롬·엣지가 '로컬 네트워크 접근' 허용을 물으면 <b>허용</b>을 누르세요.</p>
</div>
<label class="check"><input type="checkbox" data-npki-save> <span>이 브라우저에 인증서 저장 (다음부터 목록에서 바로 선택, <strong>개인 기기에서만</strong>)</span></label>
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

function verifyPage(ctx, { values = {}, errors = {}, message = '', result = null, pdfToken = '', fileName = '', csrf }) {
  let out = '';
  if (result) {
    let file = '';
    if (result.fileChecked) {
      file = result.fileMatched
        ? `<div class="alert alert-ok" role="status"><p><strong>올린 파일(${esc(fileName)})은 발급한 원본과 같은 파일입니다.</strong></p><p>발급한 뒤 한 글자도 고쳐지지 않았습니다.</p></div>`
        : `<div class="alert alert-error" role="alert"><p><strong>올린 파일(${esc(fileName)})은 발급한 원본과 다른 파일입니다.</strong></p>
<p>내용이 고쳐졌거나 다시 저장·편집된 파일입니다. ${result.hasOriginal ? '아래 행정등록번호를 넣어 원본을 받아 내용을 대조해 보세요.' : '발급 기관에 문의하세요.'}</p></div>`;
    }
    out = result.found ? `<section class="card" aria-live="polite">
<h2>발급 사실이 있습니다</h2>
${file}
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
</section>` : `<div class="alert alert-error" role="alert"><p><strong>그 문서확인번호와 발급일자로 발급한 기록이 없습니다.</strong></p>
<p>증명서에 적힌 번호와 발급일자를 다시 확인하세요. 그래도 없으면 위·변조 문서일 수 있으니 발급 기관에 문의하세요.</p></div>`;
  }
  return layout(ctx, '문서 진위확인', `
<h1>문서 진위확인</h1>
<p>이 기관이 발급한 증명서(창구·인터넷)가 실제로 발급된 것인지 확인합니다. 로그인하지 않아도 됩니다.
  문서확인번호와 발급일자는 증명서 위·아래쪽에 적혀 있습니다.</p>
${errorSummary(errors, message)}
<form method="post" action="/verify" enctype="multipart/form-data" novalidate>
<input type="hidden" name="_csrf" value="${esc(csrf)}">
<div class="field"><label for="issueNo">문서확인번호</label>
  <input id="issueNo" name="issueNo" maxlength="20" placeholder="예: 2026-000123" value="${esc(values.issueNo)}" required${aria(errors, 'issueNo')}>
  ${fieldError(errors, 'issueNo')}</div>
<div class="field"><label for="issueDate">발급일자</label>
  <input id="issueDate" name="issueDate" type="date" value="${esc(values.issueDate)}" required${aria(errors, 'issueDate')}>
  ${fieldError(errors, 'issueDate')}</div>
<div class="field"><label for="vfile">받은 PDF 파일 (선택)</label>
  <p class="hint" id="vfile-hint">증명서를 PDF 파일로 받았다면 올려 주세요. 발급한 원본과 같은 파일(고쳐지지 않은 파일)인지 알려 드립니다.
    파일은 확인에만 쓰고 저장하지 않습니다 (행정누리에는 파일 지문(SHA-256)만 보내 비교).</p>
  <input id="vfile" name="file" type="file" accept="application/pdf,.pdf" aria-describedby="vfile-hint"${aria(errors, 'file')}>
  ${fieldError(errors, 'file')}</div>
<div class="field"><label for="regNo">문서에 적힌 행정등록번호 (선택)</label>
  <p class="hint" id="regNo-hint">함께 넣으면 보관된 원본(PDF)을 받아 받은 문서와 한 줄씩 대조할 수 있습니다.</p>
  <input id="regNo" name="regNo" maxlength="30" autocomplete="off" value="${esc(values.regNo)}" aria-describedby="regNo-hint">
</div>
<div class="actions"><button type="submit" class="btn primary">확인</button></div>
</form>
${out}`, 'verify');
}

function transferPage(ctx, { csrf }) {
  return layout(ctx, 'PC에서 인증서 가져오기', `
<h1>PC ↔ 휴대폰 인증서 옮기기</h1>
<p>PC에 있는 공동인증서를 이 사이트의 휴대폰 브라우저로 옮깁니다. 두 기기 모두 <strong>같은 아이디로 로그인</strong>해 주세요.
  인증서는 두 기기 사이에서만 풀 수 있게 암호화해 보내며(서버는 내용을 볼 수 없음), 개인키는 인증서 비밀번호로 잠긴 그대로 옮겨집니다.</p>
<input type="hidden" id="xfer-csrf" value="${esc(csrf)}">
<section class="card" data-xfer-receive>
<h2>1. 휴대폰에서: 인증번호 받기</h2>
<p>휴대폰에서 아래 단추를 누르면 12자리 인증번호가 나옵니다 (3분 동안).</p>
<div class="actions"><button type="button" class="btn primary" data-xfer-start>인증번호 받기</button></div>
<p class="xfer-code" data-xfer-code aria-live="polite" hidden></p>
<p class="hint" data-xfer-status aria-live="polite"></p>
</section>
<section class="card" data-xfer-send>
<h2>2. PC에서: 인증서 보내기</h2>
<p>PC에서 이 화면을 열고 보낼 인증서를 고른 뒤, 휴대폰에 나온 인증번호를 넣으세요. 비밀번호는 묻지 않습니다.</p>
<form data-xfer-form novalidate>
${certPicker().replace('<div class="field"><label for="npki-pw">', '<div class="field" hidden><label for="npki-pw">')}
<div class="field"><label for="xfer-code">휴대폰에 나온 인증번호 12자리</label>
  <input id="xfer-code" inputmode="numeric" autocomplete="off" maxlength="14" placeholder="0000-0000-0000"></div>
<div class="actions"><button type="submit" class="btn primary">휴대폰으로 보내기</button></div>
</form>
</section>
${SCRIPTS}`, 'my');
}

module.exports = {
  HELPER_PORT, HELPER_ORIGIN, npkiPage, certsPage, verifyPage, transferPage, consentBox };
