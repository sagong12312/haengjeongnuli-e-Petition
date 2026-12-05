/*
 * 공동인증서(NPKI) 파일을 브라우저 안에서 열어 서명합니다.
 *
 * - signCert.der(인증서)와 signPri.key(개인키)를 이용자가 고르면, 개인키는 이 브라우저 밖으로 나가지 않습니다.
 *   서버로는 인증서(공개 정보)와 서명값만 보냅니다.
 * - 개인키 암호: KISA 규격의 PBES1(seedCBCWithSHA1, seedCBC)과 PBES2(PBKDF2 + SEED-CBC)를 지원합니다.
 * - 서명: RSA PKCS#1 v1.5 + SHA-256 (WebCrypto).
 * - SEED 블록 암호 표(SS0~SS3)는 KISA SEED 규격(RFC 4269)의 값으로, PyPinkSign(MIT)에서 옮겼습니다.
 */
(function (root) {
  'use strict';
  var subtle = (root.crypto || {}).subtle;

  function h(hex) {
    var a = new Uint32Array(hex.length / 8);
    for (var i = 0; i < a.length; i++) a[i] = parseInt(hex.substr(i * 8, 8), 16);
    return a;
  }
  var SS0 = h("2989a1a80585818416c6d2d413c3d3d0144450541d0d111c2c8ca0ac250521241d4d515c03434340180810181e0e121c114151503cccf0fc0acac2c8234363602808202804444044200020201d8d919c20c0e0e022c2e2e008c8c0c8170713142585a1a40f8f838c030303003b4b73783b8bb3b81303131012c2d2d02ecee2ec304070700c8c808c3f0f333c2888a0a8320232301dcdd1dc36c6f2f4344470742ccce0ec158591940b0b0308174753541c4c505c1b4b53583d8db1bc01010100240420241c0c101c3343737018889098100010100cccc0cc32c2f2f019c9d1d82c0c202c27c7e3e432427270038383801b8b939811c1d1d00686828409c9c1c820406060104050502383a3a02bcbe3e80d0d010c3686b2b41e8e929c0f4f434c3787b3b41a4a525806c6c2c4384870782686a2a4120212102f8fa3ac15c5d1d42141616003c3c3c03484b0b401414140124252503d4d717c0d8d818c080800081f0f131c198991980000000019091118040400041343535037c7f3f421c1e1e03dcdf1fc364672742f0f232c270723243080b0b00b8b83880e0e020c2b8ba3a82282a2a02e4e626c138393900d4d414c294961683c4c707c090901080a0a02083f8fb3bc2fcfe3ec33c3f3f005c5c1c407878384140410143ecef2fc244460641eced2dc2e0e222c0b4b43481a0a121806060204210121202b4b6368264662640202020035c5f1f4128292900a8a82880c0c000c3383b3b03e4e727c10c0d0d03a4a7278074743441686929425c5e1e426062224008080802d8da1ac1fcfd3dc2181a1a030003030370733342e8ea2ac3606323415051114220222203808303834c4f0f42787a3a4054541440c4c404c0181818029c9e1e80484808417879394350531340bcbc3c80ecec2cc3c0c303c314171701101111007c7c3c409898188354571743bcbf3f81acad2d838c8f0f814849094194951580282828004c4c0c43fcff3fc09494148390931382747636400c0c0c00fcfc3cc17c7d3d43888b0b80f0f030c0e8e828c0242424023032320118191902c4c606c1bcbd3d82484a0a43404303431c1f1f00848404802c2c2c02f4f636c3d0d313c2d0d212c004040403e8eb2bc3e0e323c3c8cb0bc01c1c1c02a8aa2a83a8ab2b80e4e424c154551543b0b33381cccd0dc284860683f4f737c1c8c909c18c8d0d80a4a424816465254374773742080a0a02dcde1ec064642443585b1b42b0b2328254561643acaf2f823c3e3e03989b1b83181b1b01f8f939c1e4e525c39c9f1f826c6e2e43282b2b0310131302acae2e82d4d616c1f4f535c24c4e0e430c0f0f00dcdc1cc08888088160612143a0a32381848505814c4d0d42242626029092128070703043303333028c8e0e81b0b13180505010439497178108090902a4a62682a0a22281a8a9298");
  var SS1 = h("38380830e828c8e02c2d0d21a42686a2cc0fcfc3dc1eced2b03383b3b83888b0ac2f8fa36020406054154551c407c7c3440444406c2f4f63682b4b63581b4b53c003c3c36022426230330333b43585b128290921a02080a0e022c2e2a42787a3d013c3d39011819110110111040606021c1c0c10bc3c8cb034360632480b4b43ec2fcfe3880888806c2c4c60a82888a014170713c404c4c014160612f434c4f0c002c2c244054541e021c1e1d416c6d23c3f0f333c3d0d318c0e8e8298188890282808204c0e4e42f436c6f23c3e0e32a42585a1f839c9f10c0d0d01dc1fcfd3d818c8d0282b0b2364264662783a4a72242707232c2f0f23f031c1f17032427240024242d414c4d040014141c000c0c07033437364274763ac2c8ca0880b8b83f437c7f3ac2d8da1800080801c1f0f13c80acac22c2c0c20a82a8aa234340430d012c2d2080b0b03ec2ecee2e829c9e15c1d4d519414849018180810f838c8f054174753ac2e8ea208080800c405c5c110130313cc0dcdc184068682b83989b1fc3fcff37c3d4d71c001c1c130310131f435c5f1880a8a82682a4a62b03181b1d011c1d120200020d417c7d3000202022022022204040400682848607031417104070703d81bcbd39c1d8d919819899160214161bc3e8eb2e426c6e258194951dc1dcdd15011415190108090dc1cccd0981a8a92a02383a3a82b8ba3d010c0d0800181810c0f0f0344074743181a0a12e023c3e3ec2ccce08c0d8d81bc3f8fb394168692783b4b735c1c4c50a02282a2a02181a160234363202303234c0d4d41c808c8c09c1e8e929c1c8c90383a0a320c0c0c002c2e0e22b83a8ab26c2e4e629c1f8f93581a4a52f032c2f290128292f033c3f34809494178384870cc0cccc014150511f83bcbf370304070743545717c3f4f73343505311010001000030303642444606c2d4d61c406c6c274344470d415c5d1b43484b0e82acae2080909017436467218190911fc3ecef24000404010120212e020c0e0bc3d8db104050501f83acaf200010101f030c0f0282a0a225c1e4e52a82989a15416465240034343840585811414041088098981981b8b93b03080b0e425c5e1480848407839497194178793fc3cccf01c1e0e1280028282202101218c0c8c80181b0b135c1f4f537437477354144450b03282b21c1d0d11242505214c0f4f430000000044064642ec2dcde15818485050124252e82bcbe37c3e4e72d81acad2c809c9c1fc3dcdf13030003094158591642545613c3c0c30b43686b2e424c4e0b83b8bb37c3c4c700c0e0e025010405038390931242606223032023284048480682949619013839334370733e427c7e324240420a42484a0c80bcbc350134353080a0a0284078783d819c9d14c0c4c40800383838c0f8f83cc0ecec2383b0b33480a4a42b43787b3");
  var SS2 = h("a1a8298981840585d2d416c6d3d013c350541444111c1d0da0ac2c8c21242505515c1d4d4340034310181808121c1e0e51501141f0fc3cccc2c80aca63602343202828084044044420202000919c1d8de0e020c0e2e022c2c0c808c813141707a1a42585838c0f8f0300030373783b4bb3b83b8b13101303d2d012c2e2ec2ece70703040808c0c8c333c3f0fa0a8288832303202d1dc1dcdf2f436c670743444e0ec2ccc9194158503080b0b53541747505c1c4c53581b4bb1bc3d8d0100010120242404101c1c0c737033439098188810101000c0cc0cccf2f032c2d1d819c9202c2c0ce3e427c7727032428380038393981b8bd1d011c182840686c1c809c96060204050501040a3a02383e3e82bcb010c0d0db2b43686929c1e8e434c0f4fb3b4378752581a4ac2c406c670783848a2a4268612101202a3ac2f8fd1d415c561602141c3c003c3b0b434844140014152501242717c3d4d818c0d8d00080808131c1f0f9198198900000000111819090004040453501343f3f437c7e1e021c1f1fc3dcd72743646232c2f0f23242707b0b0308083880b8b020c0e0ea3a82b8ba2a02282626c2e4e93901383414c0d4d61682949707c3c4c0108090902080a0ab3bc3f8fe3ec2fcff3f033c3c1c405c58384078710141404f2fc3ece60642444d2dc1ece222c2e0e43480b4b12181a0a020406062120210163682b4b6264264602000202f1f435c59290128282880a8a000c0c0cb3b03383727c3e4ed0d010c072783a4a4344074792941686e1e425c52224260680800080a1ac2d8dd3dc1fcfa1a021813030300033343707a2ac2e8e32343606111415052220220230383808f0f434c4a3a4278741440545404c0c4c81800181e1e829c9808404849394178731343505c3c80bcbc2cc0ece303c3c0c7170314111101101c3c407c78188098971743545f3f83bcbd2d81acaf0f838c8909414845158194982800282c0c404c4f3fc3fcf414809493138390963642747c0c000c0c3cc0fcfd3d417c7b0b83888030c0f0f828c0e8e424002422320230391901181606c2c4cd3d81bcba0a4248430343404f1f031c140480848c2c002c2636c2f4f313c3d0d212c2d0d40400040b2bc3e8e323c3e0eb0bc3c8cc1c001c1a2a82a8ab2b83a8a424c0e4e5154154533383b0bd0dc1ccc60682848737c3f4f909c1c8cd0d818c842480a4a5254164673743747a0a02080e1ec2dcd42440646b1b4358523282b0b61642545f2f83acae3e023c3b1b83989b1b03181939c1f8f525c1e4ef1f839c9e2e426c6b2b0328231303101e2e82aca616c2d4d535c1f4fe0e424c4f0f030c0c1cc0dcd808808881214160632383a0a50581848d0d414c462602242212829090304070733303303e0e828c813181b0b01040505717839499090108062682a4a22282a0a92981a8a");
  var SS3 = h("08303838c8e0e8280d212c2d86a2a426cfc3cc0fced2dc1e83b3b03388b0b8388fa3ac2f4060602045515415c7c3c407444044044f636c2f4b63682b4b53581bc3c3c003426260220333303385b1b4350921282980a0a020c2e2e02287a3a427c3d3d0138191901101111011060204060c101c1c8cb0bc3c063234364b43480bcfe3ec2f888088084c606c2c88a0a82807131417c4c0c40406121416c4f0f434c2c2c00245414405c1e1e021c6d2d4160f333c3f0d313c3d8e828c0e88909818082028284e424c0ec6f2f4360e323c3e85a1a425c9f1f8390d010c0dcfd3dc1fc8d0d8180b23282b466264264a72783a072324270f232c2fc1f1f0314272703242424002c4d0d41441414001c0c0c00043737033476364278ca0ac2c8b83880bc7f3f4378da1ac2d808080000f131c1fcac2c80a0c202c2c8aa2a82a04303434c2d2d0120b03080bcee2ec2ec9e1e8294d515c1d8490941408101818c8f0f838475354178ea2ac2e08000808c5c1c40503131013cdc1cc0d8682840689b1b839cff3fc3f4d717c3dc1c1c00101313031c5f1f4358a82880a4a62682a81b1b031c1d1d01100202020c7d3d417020200020222202204000404486068284171703107030407cbd3d81b8d919c1d89919819416160218eb2bc3ec6e2e42649515819cdd1dc1d4151501180909010ccd0dc1c8a92981a83a3a0238ba3a82bc0d0d010818180010f030c0f474344070a12181ac3e3e023cce0ec2c8d818c0d8fb3bc3f869294164b73783b4c505c1c82a2a02281a1a02143636023032320234d414c0dc8c0c8088e929c1e8c909c1c0a32383a0c000c0c0e222c2e8ab2b83a4e626c2e8f939c1f4a52581ac2f2f03282929012c3f3f0334941480948707838ccc0cc0c05111415cbf3f83b40707030457174354f737c3f053134350010101003030003446064244d616c2dc6c2c40644707434c5d1d41584b0b434cae2e82a090108094672743609111819cef2fc3e4040400002121012c0e0e0208db1bc3d05010405caf2f83a01010001c0f0f0300a22282a4e525c1e89a1a82946525416434340038581840504101414898188098b93981b80b0b030c5e1e425484048084971783987939417ccf0fc3c0e121c1e82828002012120218c808c0c0b13181b4f535c1f477374374450541482b2b0320d111c1d052124254f434c0f0000000046424406cde1ec2d4850581842525012cbe3e82b4e727c3ecad2d81ac9c1c809cdf1fc3d0030303085919415456164250c303c3c86b2b436c4e0e4248bb3b83b4c707c3c0e020c0e4050501009313839062224260232303284808404496168298393901307333437c7e3e4270420242484a0a424cbc3c80b435350130a02080a87838407c9d1d8194c404c0c838380038f838c0fcec2cc0e0b33383b4a42480a87b3b437");

  var KC = new Uint32Array(16);
  KC[0] = 0x9e3779b9;
  for (var k = 1; k < 16; k++) KC[k] = ((KC[k - 1] << 1) | (KC[k - 1] >>> 31)) >>> 0;

  function G(x) {
    return (SS0[x & 0xff] ^ SS1[(x >>> 8) & 0xff] ^ SS2[(x >>> 16) & 0xff] ^ SS3[(x >>> 24) & 0xff]) >>> 0;
  }
  function u32(b, o) { return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; }
  function put(b, o, v) { b[o] = v >>> 24; b[o + 1] = v >>> 16; b[o + 2] = v >>> 8; b[o + 3] = v; }

  function seedKeys(key) {
    var A = u32(key, 0), B = u32(key, 4), C = u32(key, 8), D = u32(key, 12), rk = new Uint32Array(32), t;
    for (var i = 0; i < 16; i++) {
      rk[2 * i] = G((A + C - KC[i]) >>> 0);
      rk[2 * i + 1] = G((B - D + KC[i]) >>> 0);
      if (i % 2 === 0) { t = A; A = ((A >>> 8) | (B << 24)) >>> 0; B = ((B >>> 8) | (t << 24)) >>> 0; }
      else { t = C; C = ((C << 8) | (D >>> 24)) >>> 0; D = ((D << 8) | (t >>> 24)) >>> 0; }
    }
    return rk;
  }
  function seedBlock(rk, inp, decrypt) {
    var L0 = u32(inp, 0), L1 = u32(inp, 4), R0 = u32(inp, 8), R1 = u32(inp, 12), T0, T1, t;
    for (var r = 0; r < 16; r++) {
      var j = decrypt ? 15 - r : r;
      T0 = (R0 ^ rk[2 * j]) >>> 0; T1 = (R1 ^ rk[2 * j + 1]) >>> 0;
      T1 = G((T1 ^ T0) >>> 0);
      T0 = G((T0 + T1) >>> 0);
      T1 = G((T1 + T0) >>> 0);
      T0 = (T0 + T1) >>> 0;
      L0 = (L0 ^ T0) >>> 0; L1 = (L1 ^ T1) >>> 0;
      t = L0; L0 = R0; R0 = t; t = L1; L1 = R1; R1 = t;
    }
    var out = new Uint8Array(16);
    put(out, 0, R0); put(out, 4, R1); put(out, 8, L0); put(out, 12, L1);
    return out;
  }
  /** SEED-CBC 복호화 + PKCS#7 패딩 제거 */
  function seedCbcDecrypt(key, iv, data) {
    if (data.length === 0 || data.length % 16) throw new Error('bad_length');
    var rk = seedKeys(key), out = new Uint8Array(data.length), prev = iv;
    for (var o = 0; o < data.length; o += 16) {
      var blk = data.subarray(o, o + 16), p = seedBlock(rk, blk, true);
      for (var i = 0; i < 16; i++) out[o + i] = p[i] ^ prev[i];
      prev = blk;
    }
    var pad = out[out.length - 1];
    if (pad < 1 || pad > 16) throw new Error('bad_password');
    for (var q = out.length - pad; q < out.length; q++) if (out[q] !== pad) throw new Error('bad_password');
    return out.subarray(0, out.length - pad);
  }
  /** SEED-CBC 암호화 (시험용 인증서 파일을 만들 때만 씁니다) */
  function seedCbcEncrypt(key, iv, data) {
    var pad = 16 - (data.length % 16), buf = new Uint8Array(data.length + pad);
    buf.set(data); buf.fill(pad, data.length);
    var rk = seedKeys(key), out = new Uint8Array(buf.length), prev = iv;
    for (var o = 0; o < buf.length; o += 16) {
      var x = new Uint8Array(16);
      for (var i = 0; i < 16; i++) x[i] = buf[o + i] ^ prev[i];
      prev = seedBlock(rk, x, false);
      out.set(prev, o);
    }
    return out;
  }

  // ---- DER ----
  function node(b, o) {
    var tag = b[o], len = b[o + 1], hl = 2;
    if (len & 0x80) {
      var n = len & 0x7f; len = 0;
      if (n < 1 || n > 4) throw new Error('bad_der');
      for (var i = 0; i < n; i++) len = len * 256 + b[o + 2 + i];
      hl = 2 + n;
    }
    if (o + hl + len > b.length) throw new Error('bad_der');
    return { tag: tag, start: o, body: o + hl, end: o + hl + len, b: b };
  }
  function kids(n) {
    var out = [], o = n.body;
    while (o < n.end) { var c = node(n.b, o); out.push(c); o = c.end; }
    return out;
  }
  function bytes(n) { return n.b.subarray(n.body, n.end); }
  function whole(n) { return n.b.subarray(n.start, n.end); }
  function oid(n) {
    var v = bytes(n), parts = [Math.floor(v[0] / 40), v[0] % 40], x = 0;
    for (var i = 1; i < v.length; i++) { x = x * 128 + (v[i] & 0x7f); if (!(v[i] & 0x80)) { parts.push(x); x = 0; } }
    return parts.join('.');
  }
  function int(n) { var v = bytes(n), x = 0; for (var i = 0; i < v.length; i++) x = x * 256 + v[i]; return x; }
  function hex(u8) { var s = ''; for (var i = 0; i < u8.length; i++) s += (u8[i] < 16 ? '0' : '') + u8[i].toString(16); return s; }
  function text(n) {
    var v = bytes(n);
    if (n.tag === 0x1e) { var s = ''; for (var i = 0; i + 1 < v.length; i += 2) s += String.fromCharCode((v[i] << 8) | v[i + 1]); return s; }
    return new TextDecoder().decode(v);
  }
  function concat(a, b) { var o = new Uint8Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; }
  function enc(tag, body) {
    var l = body.length, head;
    if (l < 128) head = [tag, l];
    else if (l < 256) head = [tag, 0x81, l];
    else if (l < 65536) head = [tag, 0x82, l >> 8, l & 0xff];
    else head = [tag, 0x83, l >> 16, (l >> 8) & 0xff, l & 0xff];
    return concat(new Uint8Array(head), body);
  }

  async function sha1(u8) { return new Uint8Array(await subtle.digest('SHA-1', u8)); }
  async function pbkdf1(pw, salt, iter) {
    var t = await sha1(concat(pw, salt));
    for (var i = 1; i < iter; i++) t = await sha1(t);
    return t;
  }
  async function pbkdf2(pw, salt, iter, hash) {
    var base = await subtle.importKey('raw', pw, 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await subtle.deriveBits({ name: 'PBKDF2', salt: salt, iterations: iter, hash: hash }, base, 128));
  }
  var PRF = { '1.2.840.113549.2.7': 'SHA-1', '1.2.840.113549.2.9': 'SHA-256', '1.2.840.113549.2.11': 'SHA-512' };

  /**
   * signPri.key 를 비밀번호로 풀어 PKCS#8 개인키(서명용)와 본인확인용 난수(R)를 돌려줍니다.
   * 비밀번호가 틀리면 Error('bad_password').
   */
  async function openPrivateKey(file, password) {
    var b = new Uint8Array(file), pw = new TextEncoder().encode(password);
    var top = kids(node(b, 0)), alg = kids(top[0]), id = oid(alg[0]), data = bytes(top[1]), key, iv;
    if (id === '1.2.410.200004.1.15' || id === '1.2.410.200004.1.4') {
      var p = kids(alg[1]), dk = await pbkdf1(pw, bytes(p[0]), int(p[1]));
      key = dk.subarray(0, 16);
      iv = id === '1.2.410.200004.1.15' ? (await sha1(dk.subarray(16, 20))).subarray(0, 16)
                                        : new TextEncoder().encode('0123456789012345');
    } else if (id === '1.2.840.113549.1.5.13') {
      var ps = kids(alg[1]), kdf = kids(ps[0]), kp = kids(kdf[1]), sch = kids(ps[1]);
      if (oid(kdf[0]) !== '1.2.840.113549.1.5.12') throw new Error('unsupported');
      if (oid(sch[0]) !== '1.2.410.200004.1.4') throw new Error('unsupported');
      var prf = 'SHA-1';
      for (var i = 2; i < kp.length; i++) if (kp[i].tag === 0x30) prf = PRF[oid(kids(kp[i])[0])] || 'unsupported';
      if (prf === 'unsupported') throw new Error('unsupported');
      key = await pbkdf2(pw, bytes(kp[0]), int(kp[1]), prf);
      iv = bytes(sch[1]);
    } else {
      throw new Error('unsupported');
    }
    var plain;
    try { plain = seedCbcDecrypt(key, iv, data); } catch (e) { throw new Error('bad_password'); }
    // PrivateKeyInfo: version, algorithm, privateKey, [0] attributes(난수 R)
    var pk, parts;
    try { pk = node(plain, 0); parts = kids(pk); } catch (e) { throw new Error('bad_password'); }
    if (pk.tag !== 0x30 || parts.length < 3 || parts[0].tag !== 0x02) throw new Error('bad_password');
    var random = null;
    if (parts[3] && parts[3].tag === 0xa0) {
      kids(parts[3]).forEach(function (a) {
        var ak = kids(a);
        if (oid(ak[0]) === '1.2.410.200004.10.1.1.3') {
          var bs = kids(ak[1])[0];
          random = bytes(bs).subarray(1);
        }
      });
    }
    // WebCrypto 가 받는 모양(속성 없는 PKCS#8)으로 다시 묶습니다.
    var pkcs8 = enc(0x30, concat(concat(whole(parts[0]), whole(parts[1])), whole(parts[2])));
    return { pkcs8: pkcs8, random: random };
  }

  function name(n) {
    var out = {};
    kids(n).forEach(function (set) {
      kids(set).forEach(function (atv) { var a = kids(atv); out[oid(a[0])] = text(a[1]); });
    });
    return out;
  }
  function time(n) {
    var s = text(n);
    if (n.tag === 0x17) s = (parseInt(s.substr(0, 2), 10) < 50 ? '20' : '19') + s;
    return s.substr(0, 4) + '-' + s.substr(4, 2) + '-' + s.substr(6, 2) + 'T' + s.substr(8, 2) + ':' + s.substr(10, 2) + ':' + s.substr(12, 2) + 'Z';
  }
  /** signCert.der 를 읽어 화면에 보일 정보(이름·발급기관·유효기간·일련번호)를 돌려줍니다. */
  function readCert(file) {
    var b = new Uint8Array(file), tbs = kids(kids(node(b, 0))[0]), i = tbs[0].tag === 0xa0 ? 1 : 0;
    var issuer = name(tbs[i + 2]), validity = kids(tbs[i + 3]), subject = name(tbs[i + 4]);
    var cn = subject['2.5.4.3'] || '';
    return {
      serial: hex(bytes(tbs[i])),
      subject: cn,
      holder: cn.replace(/\(.*$/, '').replace(/\d+$/, ''),
      issuer: issuer['2.5.4.10'] || issuer['2.5.4.3'] || '',
      notBefore: time(validity[0]),
      notAfter: time(validity[1])
    };
  }

  /** 개인키(PKCS#8)로 문장에 서명합니다. RSA PKCS#1 v1.5 + SHA-256 */
  async function sign(pkcs8, message) {
    var key = await subtle.importKey('pkcs8', pkcs8, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(message)));
  }

  function b64(u8) {
    var s = '';
    for (var i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return root.btoa(s);
  }

  var api = {
    openPrivateKey: openPrivateKey, readCert: readCert, sign: sign, b64: b64,
    _seed: { encrypt: seedCbcEncrypt, decrypt: seedCbcDecrypt }, _pbkdf1: pbkdf1
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Npki = api;
})(typeof window !== 'undefined' ? window : globalThis);
