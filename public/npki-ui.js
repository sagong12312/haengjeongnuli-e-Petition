/*
 * 공동인증서 서명 화면 동작 (공동인증서 연결·증명서 발급).
 * 1) 고른 파일에서 signCert.der / signPri.key 를 찾아 인증서 정보를 보여 줍니다.
 * 2) 제출하면 서버에서 서명할 문장(1회용 값 포함)을 받아, 인증서 비밀번호로 개인키를 풀어 서명합니다.
 * 3) 인증서(공개 정보)와 서명 값만 숨은 칸에 넣어 보냅니다. 비밀번호·개인키·파일은 보내지 않습니다.
 */
(function () {
  'use strict';
  var N = window.Npki;
  if (!N) return;

  function readFile(f) {
    return new Promise(function (ok, fail) {
      var r = new FileReader();
      r.onload = function () { ok(new Uint8Array(r.result)); };
      r.onerror = function () { fail(r.error); };
      r.readAsArrayBuffer(f);
    });
  }

  /** 고른 파일들에서 인증서와 개인키 찾기 (이름 우선, 없으면 확장자) */
  function pick(files) {
    var cert = null, key = null;
    Array.prototype.forEach.call(files, function (f) {
      var n = (f.name || '').toLowerCase();
      if (f.size > 20000) return;
      if (n === 'signcert.der') cert = f;
      else if (n === 'signpri.key') key = f;
    });
    Array.prototype.forEach.call(files, function (f) {
      var n = (f.name || '').toLowerCase();
      if (f.size > 20000) return;
      if (!cert && /\.(der|cer|crt)$/.test(n) && n.indexOf('km') !== 0) cert = f;
      if (!key && /\.key$/.test(n) && n.indexOf('km') !== 0) key = f;
    });
    return { cert: cert, key: key };
  }

  var ERR = {
    bad_password: '인증서 비밀번호가 맞지 않습니다.',
    unsupported: '이 형식의 개인키 파일은 열 수 없습니다. 다른 인증서를 쓰거나 기관에 문의해 주세요.',
    bad_der: '인증서 파일이 손상되었거나 공동인증서 파일이 아닙니다.'
  };

  function setup(form) {
    var inputs = form.querySelectorAll('[data-npki-files]');
    var info = form.querySelector('[data-npki-info]');
    var pw = form.querySelector('[data-npki-pw]');
    var msg = form.querySelector('[data-npki-msg]');
    var certField = form.querySelector('input[name="cert"]');
    var sigField = form.querySelector('input[name="signature"]');
    var chosen = { cert: null, key: null };
    var busy = false;

    function say(t) { msg.textContent = t || ''; }

    Array.prototype.forEach.call(inputs, function (inp) {
      inp.addEventListener('change', function () {
        chosen = pick(inp.files || []);
        say('');
        info.hidden = true;
        if (!chosen.cert || !chosen.key) {
          say('signCert.der 와 signPri.key 두 파일을 함께 골라 주세요.');
          return;
        }
        readFile(chosen.cert).then(function (b) {
          var c = N.readCert(b);
          var exp = new Date(c.notAfter);
          info.textContent = '';
          var t = document.createElement('strong');
          t.textContent = c.holder || c.subject;
          info.appendChild(t);
          info.appendChild(document.createTextNode(' · ' + c.issuer + ' · ' + c.notAfter.slice(0, 10) + '까지'));
          if (exp.getTime() < Date.now()) info.appendChild(document.createTextNode(' (유효기간 지남)'));
          info.hidden = false;
        }).catch(function () { say(ERR.bad_der); });
      });
    });

    form.addEventListener('submit', function (e) {
      if (sigField.value) return; // 서명을 마친 두 번째 제출
      e.preventDefault();
      if (busy) return;
      if (!form.reportValidity()) return;
      if (!chosen.cert || !chosen.key) { say('공동인증서 파일(signCert.der, signPri.key)을 골라 주세요.'); return; }
      if (!pw.value) { say('인증서 비밀번호를 넣어 주세요.'); pw.focus(); return; }
      busy = true;
      var btn = form.querySelector('button[type="submit"]');
      if (btn) btn.disabled = true;
      say('서명하는 중입니다…');
      var kind = form.getAttribute('data-npki');
      var body = new URLSearchParams();
      body.set('_csrf', form.querySelector('input[name="_csrf"]').value);
      body.set('purpose', kind);
      if (kind === 'register') {
        form.regNo.value = form.regNo.value.trim();
        body.set('regNo', form.regNo.value);
      } else {
        form.purpose.value = form.purpose.value.trim();
        body.set('formId', form.formId.value);
        body.set('certPurpose', form.purpose.value);
      }
      var certBytes;
      Promise.all([readFile(chosen.cert), readFile(chosen.key)]).then(function (files) {
        certBytes = files[0];
        return N.openPrivateKey(files[1], pw.value).then(function (k) {
          return fetch('/my/npki/challenge', {
            method: 'POST', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString()
          }).then(function (r) { return r.json(); }).then(function (j) {
            if (!j.ok) throw new Error('server:' + (j.message || '다시 해 주세요.'));
            return N.sign(k.pkcs8, j.message);
          });
        });
      }).then(function (sig) {
        pw.value = '';
        certField.value = N.b64(certBytes);
        sigField.value = N.b64(sig);
        Array.prototype.forEach.call(inputs, function (inp) { inp.disabled = true; });
        say('서명했습니다. 보내는 중입니다…');
        form.submit();
      }).catch(function (err) {
        var m = String((err && err.message) || '');
        say(m.indexOf('server:') === 0 ? m.slice(7) : (ERR[m] || '서명하지 못했습니다. 인증서 파일과 비밀번호를 확인해 주세요.'));
        busy = false;
        if (btn) btn.disabled = false;
      });
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    Array.prototype.forEach.call(document.querySelectorAll('form[data-npki]'), setup);
  });
})();
