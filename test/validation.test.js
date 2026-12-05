'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateComplaintForm, validateLookupForm, parseListQuery } = require('../src/validation');

const base = {
  kind: 'OTHER', category: 'ROAD', name: '홍길동', mobile: '010-1234-5678', title: '가로등 고장',
  content: '중앙로 가로등이 꺼져 있습니다.', password: 'abc12345', password2: 'abc12345', privacyConsent: 'true',
};

test('올바른 입력은 규격 5-1 JSON 꼴로 바뀐다', () => {
  const { errors, payload } = validateComplaintForm({ ...base, publicConsent: 'true' });
  assert.deepEqual(errors, {});
  assert.deepEqual(payload, {
    kind: 'OTHER', category: 'ROAD', lawInterpretation: false, name: '홍길동', mobile: '010-1234-5678', homePhone: null,
    email: null, address: null, fax: null, notifyMethod: null, title: '가로등 고장',
    content: '중앙로 가로등이 꺼져 있습니다.', password: 'abc12345', publicConsent: true, privacyConsent: true,
    thirdPartyConsent: false, sensitiveConsent: false, surveyConsent: false, minor: false, guardianName: null, guardianPhone: null, guardianConsent: false,
  });
});

test('법정민원(LEGAL)은 받지 않는다', () => {
  assert.ok(validateComplaintForm({ ...base, kind: 'LEGAL' }).errors.kind.includes('정부24'));
});

test('lawInterpretation 은 질의민원일 때만 true', () => {
  assert.equal(validateComplaintForm({ ...base, lawInterpretation: 'true' }).payload.lawInterpretation, false);
  assert.equal(validateComplaintForm({ ...base, kind: 'QUERY', lawInterpretation: 'true' }).payload.lawInterpretation, true);
});

test('개인정보 동의가 없으면 접수하지 않는다', () => {
  assert.ok(validateComplaintForm({ ...base, privacyConsent: undefined }).errors.privacyConsent);
});

test('비밀번호 규칙: 영문+숫자 8~20자', () => {
  for (const pw of ['abcdefgh', '12345678', 'ab1', 'a1'.repeat(11)]) {
    assert.ok(validateComplaintForm({ ...base, password: pw, password2: pw }).errors.password, pw);
  }
  assert.ok(validateComplaintForm({ ...base, password2: 'abc12346' }).errors.password2);
});

test('통지 방법별 필수 연락처', () => {
  assert.ok(validateComplaintForm({ ...base, notifyMethod: '이메일' }).errors.email);
  assert.ok(validateComplaintForm({ ...base, notifyMethod: '팩스' }).errors.fax);
  assert.ok(validateComplaintForm({ ...base, mobile: '', notifyMethod: '문자' }).errors.notifyMethod);
  // 집 전화로는 문자를 받을 수 없다
  assert.ok(validateComplaintForm({ ...base, mobile: '', homePhone: '02-123-4567', notifyMethod: '문자' }).errors.notifyMethod);
  assert.ok(validateComplaintForm({ ...base, notifyMethod: '전보' }).errors.notifyMethod);
});

test('길이 제한', () => {
  assert.ok(validateComplaintForm({ ...base, name: '가'.repeat(101) }).errors.name);
  assert.ok(validateComplaintForm({ ...base, title: '가'.repeat(301) }).errors.title);
  assert.ok(validateComplaintForm({ ...base, content: '가'.repeat(20001) }).errors.content);
  assert.deepEqual(validateComplaintForm({ ...base, content: '가'.repeat(20000) }).errors, {});
});

test('조회 양식', () => {
  assert.deepEqual(validateLookupForm({ receiptNo: '2026-000123', password: 'abc12345' }).errors, {});
  assert.ok(validateLookupForm({ receiptNo: '26-12', password: 'x' }).errors.receiptNo);
  // 앞자리 0 은 빼고 써도, 하이픈 없이·띄어 써도 같은 번호로 본다
  const { normalizeReceiptNo } = require('../src/validation');
  assert.equal(normalizeReceiptNo('2026-12'), '2026-000012');
  assert.equal(normalizeReceiptNo('2026000123'), '2026-000123');
  assert.equal(normalizeReceiptNo(' 2026 000123 '), '2026-000123');
});

test('개인정보: 주민등록번호가 들어간 민원은 받지 않는다', () => {
  const { findResidentNo } = require('../src/validation');
  assert.ok(findResidentNo('제 번호는 900101-1234567 입니다'));
  assert.ok(!findResidentNo('접수번호 2026-000123, 전화 010-1234-5678'));
});

test('목록 쿼리: page 는 1 이상, q 는 100자까지', () => {
  assert.deepEqual(parseListQuery(new URLSearchParams('page=-3&q=' + 'a'.repeat(150))), { page: 1, q: 'a'.repeat(100) });
  assert.deepEqual(parseListQuery(new URLSearchParams('page=2&q=%20가로등%20')), { page: 2, q: '가로등' });
});

test('전화번호: 0505 팩스, 하이픈 없이·띄어쓰기도 받고 같은 꼴로 보낸다', () => {
  const { normalizeMobile, normalizePhone } = require('../src/phone');
  assert.equal(normalizeMobile('01012345678'), '010-1234-5678');
  assert.equal(normalizeMobile('010 1234 5678'), '010-1234-5678');
  assert.equal(normalizeMobile('010-1234-567'), null);
  assert.equal(normalizeMobile('02-123-4567'), null);
  assert.equal(normalizePhone('0505-123-4567'), '0505-123-4567');
  assert.equal(normalizePhone('050412345678'), '0504-1234-5678');
  assert.equal(normalizePhone('07012345678'), '070-1234-5678');
  assert.equal(normalizePhone('1588-1234'), '1588-1234');
  assert.equal(normalizePhone('039-123-4567'), null);
  const r = validateComplaintForm({ ...base, mobile: '010 1234 5678', fax: '0505.123.4567', notifyMethod: '팩스' });
  assert.deepEqual(r.errors, {});
  assert.equal(r.payload.mobile, '010-1234-5678');
  assert.equal(r.payload.fax, '0505-123-4567');
  assert.ok(validateComplaintForm({ ...base, mobile: 'abc' }).errors.mobile);
});

test('민원 분야: 고르지 않거나 없는 값이면 안내', () => {
  const { validateComplaintForm: v } = require('../src/validation');
  assert.match(v({ ...base, category: '' }).errors.category, /분야를 골라/);
  assert.match(v({ ...base, category: 'NOPE' }).errors.category, /분야를 골라/);
  assert.equal(v({ ...base, category: 'ANIMAL' }).payload.category, 'ANIMAL');
});

test('선택 동의와 만 14세 미만 법정대리인 동의', () => {
  const ok = validateComplaintForm({ ...base, thirdPartyConsent: 'true', surveyConsent: 'true' });
  assert.deepEqual(ok.errors, {});
  assert.equal(ok.payload.thirdPartyConsent, true);
  assert.equal(ok.payload.sensitiveConsent, false);
  assert.equal(ok.payload.surveyConsent, true);
  const minor = validateComplaintForm({ ...base, minor: 'true' });
  assert.ok(minor.errors.guardianName);
  assert.ok(minor.errors.guardianPhone);
  assert.ok(minor.errors.guardianConsent);
  const withGuardian = validateComplaintForm({ ...base, minor: 'true', guardianName: '홍부모', guardianPhone: '01098765432', guardianConsent: 'true' });
  assert.deepEqual(withGuardian.errors, {});
  assert.equal(withGuardian.payload.guardianPhone, '010-9876-5432');
  assert.equal(withGuardian.payload.minor, true);
});

