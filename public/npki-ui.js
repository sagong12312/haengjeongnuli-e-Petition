/*
 * 공동인증서 선택창과 서명 (공동인증서 연결·증명서 발급), PC → 휴대폰 인증서 옮기기.
 *
 * - 인증서 목록: 이 브라우저에 저장한 인증서 + PC 인증서 도우미(127.0.0.1)가 공동인증서 저장 위치(NPKI)에서 찾은 인증서.
 *   파일을 직접 고르지 않습니다. 목록에서 골라 비밀번호만 넣으면 됩니다.
 * - 저장: 인증서(공개)와 개인키 파일(인증서 비밀번호로 잠긴 그대로)을 이 브라우저(localStorage)에만 둡니다.
 * - 서명: 서버에서 서명할 문장(1회용 값 포함)을 받아, 비밀번호로 개인키를 풀어 서명합니다.
 *   서버로는 인증서와 서명 값만 갑니다. 비밀번호·개인키는 보내지 않습니다.
 * - 옮기기: 휴대폰이 ECDH 키를 만들어 12자리 인증번호(중계 번호 8 + 공개키 확인 4)를 보여 주고,
 *   PC 는 그 공개키로 AES-GCM 암호화해 보냅니다. 중계 서버는 내용을 풀 수 없습니다.
 */
(function () {
  'use strict';
  var N = window.Npki;
  if (!N) return;
  var subtle = window.crypto && window.crypto.subtle;
  var STORE = 'hjn-npki-certs';

  /* ---------------------------------------------------------------- 공통 */

  function b64(u8) { return N.b64(u8); }
  function unb64(s) {
    var bin = atob(s), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  function b64url(u8) { return b64(u8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function unb64url(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return unb64(s); }
  function hex(u8) { var s = ''; for (var i = 0; i < u8.length; i++) s += (u8[i] < 16 ? '0' : '') + u8[i].toString(16); return s; }
  function sha256(u8) { return subtle.digest('SHA-256', u8).then(function (h) { return new Uint8Array(h); }); }
  function post(url, data) {
    var body = new URLSearchParams();
    Object.keys(data).forEach(function (k) { body.set(k, data[k]); });
    return fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() })
      .then(function (r) { return r.json(); });
  }
  function getJson(url) { return fetch(url, { credentials: 'same-origin' }).then(function (r) { return r.json(); }); }

  /* ---------------------------------------------------------------- 저장소 */

  function loadStore() {
    try { var v = JSON.parse(localStorage.getItem(STORE) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function saveStore(list) {
    try { localStorage.setItem(STORE, JSON.stringify(list)); return true; } catch (e) { return false; }
  }
  /** { id, cert(b64), key(b64) } 를 저장 (같은 인증서면 바꿔 씀) */
  function remember(entry) {
    var list = loadStore().filter(function (x) { return x.id !== entry.id; });
    list.push({ id: entry.id, cert: entry.cert, key: entry.key, savedAt: new Date().toISOString() });
    return saveStore(list);
  }
  function forget(id) { saveStore(loadStore().filter(function (x) { return x.id !== id; })); }

  /** 인증서·개인키 바이트로 목록 항목 만들기 */
  function entryOf(certBytes, keyBytes, stored) {
    var info = N.readCert(certBytes);
    return sha256(certBytes).then(function (h) {
      return { id: hex(h).slice(0, 24), cert: b64(certBytes), key: b64(keyBytes), info: info, stored: !!stored };
    });
  }


  /* ---------------------------------------------------------------- 인증서 선택창 */

  var ERR = {
    bad_password: '인증서 비밀번호가 맞지 않습니다.',
    unsupported: '이 형식의 개인키 파일은 열 수 없습니다. 다른 인증서를 쓰거나 기관에 문의해 주세요.',
    bad_der: '인증서 파일이 손상되었거나 공동인증서 파일이 아닙니다.'
  };

  function Picker(root) {
    var self = this;
    this.root = root;
    this.list = root.querySelector('[data-npki-list]');
    this.empty = root.querySelector('[data-npki-empty]');
    this.msg = root.querySelector('[data-npki-msg]');
    this.saveBox = root.querySelector('[data-npki-save]');
    this.items = [];
    this.selected = null;
    this.helper = root.getAttribute('data-npki-helper');
    this.guide = root.querySelector('[data-npki-helper-guide]');
    var load = root.querySelector('[data-npki-load]');
    load.addEventListener('click', function () { self.loadFromHelper(load); });
    // 휴대폰·태블릿에는 PC 인증서 도우미가 없다: 'PC에서 가져오기'만 쓴다
    var mobile = /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent) || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    if (mobile) load.hidden = true;
    this.loadStored();
  }
  Picker.prototype.say = function (t) { if (this.msg) this.msg.textContent = t || ''; };
  Picker.prototype.loadStored = function () {
    var self = this;
    Promise.all(loadStore().map(function (x) {
      try { return entryOf(unb64(x.cert), unb64(x.key), true).catch(function () { return null; }); } catch (e) { return Promise.resolve(null); }
    })).then(function (es) {
      self.items = es.filter(Boolean).concat(self.items.filter(function (i) { return !i.stored; }));
      self.render();
    });
  };
  /** PC 인증서 도우미에서 공동인증서 저장 위치(NPKI)의 인증서를 받아 목록에 더한다 */
  Picker.prototype.loadFromHelper = function (btn) {
    var self = this;
    var base = this.helper + '/hjn-npki/v1/';
    btn.disabled = true;
    this.say('인증서 도우미에 연결하는 중…');
    var ctl = window.AbortController ? new AbortController() : null;
    var t = setTimeout(function () { if (ctl) ctl.abort(); }, 3000);
    fetch(base + 'ping', { mode: 'cors', credentials: 'omit', cache: 'no-store', signal: ctl ? ctl.signal : undefined }).then(function (r) {
      clearTimeout(t);
      if (!r.ok) throw new Error('helper');
      return r.json();
    }).then(function (j) {
      if (!j || !j.ok) throw new Error('helper');
      if (self.guide) self.guide.hidden = true;
      self.say('PC에 뜬 인증서 도우미 창에서 "예"를 눌러 주세요…');
      return fetch(base + 'certs', { mode: 'cors', credentials: 'omit', cache: 'no-store' }).then(function (r) {
        return r.json().then(function (k) {
          if (!r.ok || !k.ok) throw new Error('denied:' + ((k && k.message) || '인증서를 불러오지 못했습니다.'));
          return k.items || [];
        });
      });
    }).then(function (list) {
      return Promise.all(list.map(function (x) {
        try { return entryOf(unb64(x.cert), unb64(x.key), false).catch(function () { return null; }); } catch (e) { return Promise.resolve(null); }
      }));
    }).then(function (es) {
      var found = es.filter(Boolean);
      found.forEach(function (e) {
        if (!self.items.some(function (i) { return i.id === e.id; })) self.items.push(e);
      });
      if (found.length) self.selected = found[found.length - 1].id;
      self.render();
      self.say(found.length ? found.length + '개 인증서를 불러왔습니다. 목록에서 고르세요.' : 'PC에서 공동인증서를 찾지 못했습니다. 인증서가 NPKI 폴더(또는 이동식 디스크의 NPKI)에 있는지 확인하세요.');
    }).catch(function (err) {
      clearTimeout(t);
      var m = String((err && err.message) || '');
      if (m.indexOf('denied:') === 0) { self.say(m.slice(7)); return; }
      self.say('');
      if (self.guide) { self.guide.hidden = false; self.guide.scrollIntoView({ block: 'nearest' }); }
    }).then(function () { btn.disabled = false; });
  };
  Picker.prototype.render = function () {
    var self = this;
    var now = Date.now();
    var usable = this.items.filter(function (i) { return Date.parse(i.info.notAfter) >= now; });
    if (!usable.some(function (i) { return i.id === self.selected; })) self.selected = usable.length ? usable[0].id : null;
    this.list.textContent = '';
    this.empty.hidden = this.items.length > 0;
    if (!this.items.length) return;
    var table = document.createElement('table');
    table.className = 'list npki-table';
    var head = document.createElement('thead');
    head.innerHTML = '<tr><th scope="col">선택</th><th scope="col">사용자</th><th scope="col">발급기관</th><th scope="col">만료일</th><th scope="col">보관</th></tr>';
    table.appendChild(head);
    var body = document.createElement('tbody');
    this.items.forEach(function (it, i) {
      var tr = document.createElement('tr');
      var expired = Date.parse(it.info.notAfter) < now;
      if (expired) tr.className = 'expired';
      var td0 = document.createElement('td');
      var r = document.createElement('input');
      r.type = 'radio'; r.name = 'npki-choice-' + (self.root.id || 'p'); r.id = 'npki-c-' + it.id;
      r.checked = self.selected === it.id; r.disabled = expired;
      r.addEventListener('change', function () { self.selected = it.id; self.say(''); if (self.onSelect) self.onSelect(it); });
      td0.appendChild(r);
      var td1 = document.createElement('td');
      var lb = document.createElement('label');
      lb.htmlFor = r.id;
      lb.textContent = it.info.holder || it.info.subject;
      td1.appendChild(lb);
      var td2 = document.createElement('td'); td2.textContent = it.info.issuer;
      var td3 = document.createElement('td'); td3.textContent = it.info.notAfter.slice(0, 10) + (expired ? ' (지남)' : '');
      var td4 = document.createElement('td');
      if (it.stored) {
        var del = document.createElement('button');
        del.type = 'button'; del.className = 'linkish'; del.textContent = '지우기'; del.setAttribute('aria-label', '이 기기에서 ' + (it.info.holder || '') + ' 인증서 지우기');
        del.addEventListener('click', function () {
          if (!window.confirm('이 브라우저에 저장한 인증서를 지웁니다. PC의 원본 인증서는 그대로입니다.')) return;
          forget(it.id);
          self.items.splice(i, 1);
          if (self.selected === it.id) self.selected = null;
          self.render();
        });
        td4.appendChild(document.createTextNode('저장됨 · '));
        td4.appendChild(del);
      } else {
        td4.textContent = '이번만';
      }
      [['선택', td0], ['사용자', td1], ['발급기관', td2], ['만료일', td3], ['보관', td4]].forEach(function (c) {
        c[1].setAttribute('data-label', c[0]);
        tr.appendChild(c[1]);
      });
      body.appendChild(tr);
    });
    table.appendChild(body);
    this.list.appendChild(table);
  };
  Picker.prototype.current = function () {
    var self = this;
    return this.items.filter(function (i) { return i.id === self.selected; })[0] || null;
  };

  /* ---------------------------------------------------------------- 서명 폼 (연결·발급) */

  function setupSignForm(form) {
    var picker = new Picker(form.querySelector('[data-npki-picker]'));
    var pw = form.querySelector('[data-npki-pw]');
    var certField = form.querySelector('input[name="cert"]');
    var sigField = form.querySelector('input[name="signature"]');
    var busy = false;

    // 발급: 인증서를 고르면 비밀번호를 넣는 동안 서버가 인증기관 확인(폐지 여부 등)을 미리 해 둔다 → 발급이 빨라짐
    if (form.getAttribute('data-npki') === 'issue') {
      var prechecked = {};
      picker.onSelect = function (it) {
        if (!it || prechecked[it.id]) return;
        prechecked[it.id] = true;
        post('/my/npki/precheck', { _csrf: form.querySelector('input[name="_csrf"]').value, cert: it.cert }).catch(function () {});
      };
      pw.addEventListener('focus', function () { picker.onSelect(picker.current()); });
      picker.onSelect(picker.current());
    }

    form.addEventListener('submit', function (e) {
      if (sigField.value) return; // 서명을 마친 두 번째 제출
      e.preventDefault();
      if (busy) return;
      if (!form.reportValidity()) return;
      var it = picker.current();
      if (!it) { picker.say('목록에서 인증서를 고르세요. 목록이 비어 있으면 "인증서 불러오기 (PC)"를 누르세요.'); return; }
      if (!pw.value) { picker.say('인증서 비밀번호를 넣어 주세요.'); pw.focus(); return; }
      busy = true;
      var btn = form.querySelector('button[type="submit"]');
      if (btn) btn.disabled = true;
      picker.say('서명하는 중입니다…');
      var kind = form.getAttribute('data-npki');
      var data = { _csrf: form.querySelector('input[name="_csrf"]').value, purpose: kind };
      if (kind === 'register') {
        form.regNo.value = form.regNo.value.trim();
        data.regNo = form.regNo.value;
      } else {
        form.purpose.value = form.purpose.value.trim();
        data.formId = form.formId.value;
        data.certPurpose = form.purpose.value;
      }
      N.openPrivateKey(unb64(it.key), pw.value).then(function (k) {
        return post('/my/npki/challenge', data).then(function (j) {
          if (!j.ok) throw new Error('server:' + (j.message || '다시 해 주세요.'));
          return N.sign(k.pkcs8, j.message);
        });
      }).then(function (sig) {
        pw.value = '';
        if (!it.stored && picker.saveBox && picker.saveBox.checked) remember(it);
        certField.value = it.cert;
        sigField.value = b64(sig);
        picker.say('서명했습니다. 보내는 중입니다…');
        form.submit();
      }).catch(function (err) {
        var m = String((err && err.message) || '');
        picker.say(m.indexOf('server:') === 0 ? m.slice(7) : (ERR[m] || '서명하지 못했습니다. 인증서와 비밀번호를 확인해 주세요.'));
        busy = false;
        if (btn) btn.disabled = false;
      });
    });
  }

  /* ---------------------------------------------------------------- PC → 휴대폰 옮기기 */

  /** 공개키 확인 4자리 (인증번호 끝 4자리) */
  function check4(pubBytes) {
    return sha256(pubBytes).then(function (h) {
      return String(((h[0] << 24) >>> 0) + (h[1] << 16) + (h[2] << 8) + h[3]).slice(-4).padStart(4, '0');
    });
  }
  function aesKey(myPriv, theirPubBytes) {
    return subtle.importKey('raw', theirPubBytes, { name: 'ECDH', namedCurve: 'P-256' }, false, []).then(function (pub) {
      return subtle.deriveKey({ name: 'ECDH', public: pub }, myPriv, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    });
  }

  function setupReceive(sec, csrf) {
    var btn = sec.querySelector('[data-xfer-start]');
    var codeEl = sec.querySelector('[data-xfer-code]');
    var st = sec.querySelector('[data-xfer-status]');
    var timer = null;
    btn.addEventListener('click', function () {
      if (timer) clearInterval(timer);
      btn.disabled = true;
      st.textContent = '';
      var kp, pubBytes, id;
      subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']).then(function (k) {
        kp = k;
        return subtle.exportKey('raw', k.publicKey);
      }).then(function (raw) {
        pubBytes = new Uint8Array(raw);
        return post('/my/npki/transfer', { _csrf: csrf, pub: b64url(pubBytes) });
      }).then(function (j) {
        if (!j.ok) throw new Error(j.message || '인증번호를 받지 못했습니다.');
        id = j.id;
        return check4(pubBytes);
      }).then(function (c4) {
        var code = id.slice(0, 4) + '-' + id.slice(4) + '-' + c4;
        codeEl.textContent = code;
        codeEl.hidden = false;
        st.textContent = 'PC에서 이 인증번호를 넣고 보내기를 누르세요. 3분 안에 해 주세요. 기다리는 중…';
        var until = Date.now() + 180000;
        timer = setInterval(function () {
          if (Date.now() > until) {
            clearInterval(timer); timer = null; btn.disabled = false; codeEl.hidden = true;
            st.textContent = '시간이 지났습니다. 인증번호를 다시 받아 주세요.';
            return;
          }
          getJson('/my/npki/transfer/' + id).then(function (r) {
            if (!r.ok) throw new Error(r.message);
            if (!r.ready) return;
            clearInterval(timer); timer = null;
            return aesKey(kp.privateKey, unb64url(r.pub)).then(function (key) {
              return subtle.decrypt({ name: 'AES-GCM', iv: unb64url(r.iv) }, key, unb64url(r.data));
            }).then(function (plain) {
              var obj = JSON.parse(new TextDecoder().decode(plain));
              var saved = 0;
              return Promise.all((obj.items || []).map(function (x) {
                return entryOf(unb64(x.cert), unb64(x.key), true).then(function (e) { if (remember(e)) saved++; return e; });
              })).then(function (es) {
                codeEl.hidden = true;
                btn.disabled = false;
                st.textContent = '';
                var p = document.createElement('p');
                p.className = 'alert alert-ok';
                p.textContent = '인증서 ' + saved + '개를 이 휴대폰 브라우저에 저장했습니다: ' + es.map(function (e) { return e.info.holder + '(' + e.info.issuer + ')'; }).join(', ');
                st.appendChild(p);
                var a = document.createElement('a');
                a.className = 'btn primary'; a.href = '/my/certs'; a.textContent = '증명서 발급하러 가기';
                st.appendChild(a);
              });
            });
          }).catch(function (err) {
            if (timer) { clearInterval(timer); timer = null; }
            btn.disabled = false;
            st.textContent = (err && err.message) || '가져오지 못했습니다. 다시 해 주세요.';
          });
        }, 3000);
      }).catch(function (err) {
        btn.disabled = false;
        st.textContent = (err && err.message) || '인증번호를 받지 못했습니다.';
      });
    });
  }

  function setupSend(form, csrf) {
    var picker = new Picker(form.querySelector('[data-npki-picker]'));
    var codeIn = form.querySelector('#xfer-code');
    var busy = false;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (busy) return;
      var it = picker.current();
      if (!it) { picker.say('보낼 인증서를 목록에서 고르세요. 목록이 비어 있으면 "인증서 불러오기 (PC)"를 누르세요.'); return; }
      var digits = codeIn.value.replace(/\D/g, '');
      if (digits.length !== 12) { picker.say('휴대폰에 나온 인증번호 12자리를 넣어 주세요.'); codeIn.focus(); return; }
      var id = digits.slice(0, 8), c4 = digits.slice(8);
      busy = true;
      picker.say('보내는 중입니다…');
      var phonePub;
      getJson('/my/npki/transfer/' + id + '/key').then(function (j) {
        if (!j.ok) throw new Error(j.message);
        phonePub = unb64url(j.pub);
        return check4(phonePub);
      }).then(function (expect) {
        if (expect !== c4) throw new Error('인증번호가 맞지 않습니다. 휴대폰에 나온 번호를 다시 확인해 주세요.');
        return subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']);
      }).then(function (kp) {
        return Promise.all([subtle.exportKey('raw', kp.publicKey), aesKey(kp.privateKey, phonePub)]);
      }).then(function (r) {
        var iv = window.crypto.getRandomValues(new Uint8Array(12));
        var plain = new TextEncoder().encode(JSON.stringify({ items: [{ cert: it.cert, key: it.key }] }));
        return subtle.encrypt({ name: 'AES-GCM', iv: iv }, r[1], plain).then(function (ct) {
          return post('/my/npki/transfer/' + id, { _csrf: csrf, pub: b64url(new Uint8Array(r[0])), iv: b64url(iv), data: b64url(new Uint8Array(ct)) });
        });
      }).then(function (j) {
        if (!j.ok) throw new Error(j.message);
        codeIn.value = '';
        picker.say('보냈습니다. 휴대폰 화면을 확인하세요.');
        busy = false;
      }).catch(function (err) {
        picker.say((err && err.message) || '보내지 못했습니다.');
        busy = false;
      });
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    Array.prototype.forEach.call(document.querySelectorAll('form[data-npki]'), setupSignForm);
    var csrfEl = document.getElementById('xfer-csrf');
    if (csrfEl) {
      var rec = document.querySelector('[data-xfer-receive]');
      if (rec) setupReceive(rec, csrfEl.value);
      var f = document.querySelector('form[data-xfer-form]');
      if (f) setupSend(f, csrfEl.value);
    }
  });
})();
