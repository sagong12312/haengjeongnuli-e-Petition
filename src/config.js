'use strict';
const fs = require('node:fs');

function bool(v, dflt) {
  if (v === undefined || v === '') return dflt;
  return /^(1|true|yes|on)$/i.test(v);
}

function int(v, dflt) {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : dflt;
}

/**
 * 환경변수에서 설정을 읽습니다. 잘못되면 시작하지 않도록 오류를 던집니다.
 * 서명 비밀값은 환경변수로만 받습니다 (규격 2·6).
 */
function loadConfig(env = process.env) {
  const errors = [];

  const nuriBaseUrl = env.NURI_BASE_URL || '';
  let parsed;
  try {
    parsed = new URL(nuriBaseUrl);
    if (!/^https?:$/.test(parsed.protocol)) errors.push('NURI_BASE_URL 은 http(s) 주소여야 합니다.');
    if (parsed.search || parsed.hash) errors.push('NURI_BASE_URL 에 ? 또는 # 를 넣지 마세요.');
  } catch {
    errors.push('NURI_BASE_URL 이 없거나 올바른 주소가 아닙니다.');
  }

  const secret = env.EP_SECRET || '';
  if (secret.length < 32 || !/^[\x21-\x7E]+$/.test(secret)) {
    errors.push('EP_SECRET 은 영문·숫자·기호로 32자 이상이어야 합니다 (한글 X, 행정누리 APP_EPETITION_SECRET 과 같은 값).');
  }
  // 이름·연락처·조회 비밀번호가 오가므로 행정누리와는 HTTPS로만 (내 PC 시험만 EP_ALLOW_HTTP=true)
  if (parsed && parsed.protocol === 'http:' && !bool(env.EP_ALLOW_HTTP, false)) {
    errors.push('NURI_BASE_URL 은 https:// 로 시작해야 합니다. 내 PC에서 시험할 때만 EP_ALLOW_HTTP=true 를 함께 주세요.');
  }

  let nuriCa;
  if (env.NURI_CA_FILE) {
    try { nuriCa = fs.readFileSync(env.NURI_CA_FILE); } catch { errors.push('NURI_CA_FILE 을 읽을 수 없습니다.'); }
  }

  let tls;
  if (env.TLS_PFX_FILE) {
    // 행정누리 켜기 스크립트가 keytool 로 만든 PKCS12(.p12) 인증서를 그대로 쓴다
    try {
      tls = { pfx: fs.readFileSync(env.TLS_PFX_FILE), passphrase: env.TLS_PFX_PASSPHRASE || '' };
    } catch {
      errors.push('TLS_PFX_FILE 을 읽을 수 없습니다.');
    }
  } else if (env.TLS_CERT_FILE || env.TLS_KEY_FILE) {
    try {
      tls = { cert: fs.readFileSync(env.TLS_CERT_FILE), key: fs.readFileSync(env.TLS_KEY_FILE) };
    } catch {
      errors.push('TLS_CERT_FILE / TLS_KEY_FILE 을 읽을 수 없습니다.');
    }
  }

  // 구글 플레이 앱(TWA): 앱 이름(패키지)과 서명 인증서 지문. 둘 다 있으면 /.well-known/assetlinks.json 으로 알려 준다
  const androidPackage = (env.EP_ANDROID_PACKAGE || '').trim();
  if (androidPackage && !/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(androidPackage)) {
    errors.push('EP_ANDROID_PACKAGE 는 kr.go.example.minwon 꼴(영문·숫자·밑줄, 점으로 나눔)이어야 합니다.');
  }
  const androidCertSha256 = [];
  for (const raw of (env.EP_ANDROID_CERT_SHA256 || '').split(/[,\s]+/).filter(Boolean)) {
    const hex = raw.replace(/:/g, '').toUpperCase();
    if (!/^[0-9A-F]{64}$/.test(hex)) {
      errors.push('EP_ANDROID_CERT_SHA256 은 SHA-256 지문(콜론으로 나눈 32바이트, 예: 14:6D:E9:...)을 쉼표로 이어 적어야 합니다.');
      break;
    }
    androidCertSha256.push(hex.match(/../g).join(':'));
  }
  if (androidCertSha256.length && !androidPackage) {
    errors.push('EP_ANDROID_CERT_SHA256 을 적었으면 EP_ANDROID_PACKAGE 도 적어야 합니다.');
  }

  if (errors.length) {
    const err = new Error('설정 오류:\n - ' + errors.join('\n - '));
    err.configErrors = errors;
    throw err;
  }

  return {
    nuriBaseUrl,
    secret,
    nuriCa,
    nuriTimeoutMs: int(env.NURI_TIMEOUT_MS, 10000),
    host: env.HOST || '0.0.0.0',
    port: int(env.PORT, 8080),
    tls,
    trustProxy: bool(env.TRUST_PROXY, false),
    // 암호화되지 않은(http) 연결은 같은 PC(127.0.0.1)에서 온 것만 받는다. 와이파이·인터넷에서 오는 http 는 막는다.
    requireHttps: bool(env.REQUIRE_HTTPS, true),
    cookieSecure: bool(env.COOKIE_SECURE, true),
    orgName: env.ORG_NAME || '○○기관',
    orgContact: env.ORG_CONTACT || '기관 민원실',
    orgAddress: env.ORG_ADDRESS || '',
    orgHours: env.ORG_HOURS || '',
    privacyRetention:
      env.PRIVACY_RETENTION || '행정누리 민원 기록 보존기간과 같은 기간 (기관 기록관리 기준)',
    androidPackage,
    androidCertSha256,
  };
}

module.exports = { loadConfig };
