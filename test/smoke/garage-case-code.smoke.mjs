// Smoke mã phiếu dịch vụ GR/OJ-PDVYYMM-XXXX trên API đang chạy (KINDU-5060).
// - next-code: MAIN → GR-PDV<YYMM>-XXXX, OJ → OJ-PDV<YYMM>-XXXX, YYMM theo giờ VN.
// - Tạo phiếu không gửi mã: server cấp số kế tiếp; tạo lại (nhân bản) ra số +1, không có hậu tố Copy.
// - Tạo song song không trùng mã.
// Chỉ dùng phiếu do smoke tạo, cuối bài xóa mềm phiếu và khách thử. GHI DB: chỉ chạy trên DB dev/demo.
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_ADMIN_EMAIL (mặc định ai-test-admin), E2E_PASSWORD (bắt buộc).
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD) {
  console.error('Thiếu E2E_PASSWORD.');
  process.exit(2);
}
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` :: ${detail}`}`);
};

const login = await fetch(`${BASE}/api/v2/auth-sessions/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
});
if (!login.ok) {
  console.error(`login -> ${login.status}`);
  process.exit(1);
}
const token = (await login.json()).data?.accessToken;
const authH = { Authorization: `Bearer ${token}` };

async function api(method, path, body) {
  const r = await fetch(`${BASE}/api/v2/cases-garage${path}`, {
    method,
    headers: { ...authH, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => null);
  return { status: r.status, ok: r.ok, d: data?.data ?? data };
}

const tag = Date.now();
const PHONE = `09${String(tag).slice(-8)}`;
const createdIds = [];
const customerIds = new Set();
const create = async (extra = {}) => {
  const r = await api('POST', '', {
    licensePlate: `SMKC-${tag % 100000}`,
    customerName: 'Smoke mã phiếu',
    customerPhone: PHONE,
    ...extra,
  });
  if (r.d?.id) createdIds.push(r.d.id);
  if (r.d?.customerId) customerIds.add(r.d.customerId);
  return r;
};

// YYMM theo giờ Việt Nam.
const vn = new Date(Date.now() + 7 * 3600_000);
const YYMM = `${String(vn.getUTCFullYear()).slice(2)}${String(vn.getUTCMonth() + 1).padStart(2, '0')}`;
const re = (prefix) => new RegExp(`^${prefix}-PDV${YYMM}-(\\d{4})$`);
const seq = (code, prefix) => Number(re(prefix).exec(code ?? '')?.[1] ?? NaN);
const codeOf = (r) => (typeof r.d === 'string' ? r.d : r.d?.caseCode ?? r.d?.code);

try {
  // 1. Xem trước mã.
  const nMain = await api('GET', '/next-code');
  const nOj = await api('GET', '/next-code?classification=OJ');
  check(
    '1a next-code MAIN dạng GR-PDVYYMM-XXXX',
    nMain.ok && re('GR').test(codeOf(nMain)),
    `${nMain.status} ${JSON.stringify(nMain.d)}`,
  );
  check(
    '1b next-code OJ dạng OJ-PDVYYMM-XXXX',
    nOj.ok && re('OJ').test(codeOf(nOj)),
    `${nOj.status} ${JSON.stringify(nOj.d)}`,
  );

  // 2. Tạo MAIN không gửi mã, rồi tạo lại (như nhân bản) → số kế tiếp.
  const first = await create();
  const firstCode = first.d?.caseCode;
  check(
    '2a tạo MAIN không gửi mã → GR-PDV<YYMM>-XXXX',
    first.ok && re('GR').test(firstCode ?? ''),
    `${first.status} ${firstCode}`,
  );
  const clone = await create({ licensePlate: `SMKC-${tag % 100000}` });
  const cloneCode = clone.d?.caseCode;
  check(
    '2b nhân bản → số +1, không có Copy',
    clone.ok &&
      seq(cloneCode, 'GR') === seq(firstCode, 'GR') + 1 &&
      !/copy/i.test(cloneCode ?? ''),
    `${firstCode} → ${cloneCode}`,
  );

  // 3. Phân loại OJ → dãy OJ riêng.
  const oj = await create({ classification: 'OJ' });
  check(
    '3a tạo OJ → OJ-PDV<YYMM>-XXXX',
    oj.ok && re('OJ').test(oj.d?.caseCode ?? ''),
    `${oj.status} ${oj.d?.caseCode}`,
  );

  // 4. Tạo song song không trùng mã.
  const parallel = await Promise.all([create(), create(), create()]);
  const codes = parallel.map((r) => r.d?.caseCode);
  check(
    '4a 3 phiếu tạo song song: đủ, đúng dạng, không trùng',
    parallel.every((r) => r.ok) &&
      codes.every((c) => re('GR').test(c ?? '')) &&
      new Set(codes).size === 3,
    JSON.stringify(codes),
  );

  // 5. Mã nhập tay vẫn được ưu tiên.
  const manual = await create({ caseCode: `SMK-MANUAL-${tag}` });
  check(
    '5a mã nhập tay được giữ nguyên',
    manual.ok && manual.d?.caseCode === `SMK-MANUAL-${tag}`,
    `${manual.status} ${manual.d?.caseCode}`,
  );
} finally {
  for (const id of createdIds) {
    const r = await api('DELETE', `/${id}`);
    check(`dọn phiếu thử ${id}`, r.ok, `${r.status}`);
  }
  for (const cid of customerIds) {
    const r = await fetch(`${BASE}/api/v2/customers-garage/${cid}`, {
      method: 'DELETE',
      headers: authH,
    });
    check(`dọn khách thử ${cid}`, r.ok, `${r.status}`);
  }
}

const failed = results.filter((x) => !x).length;
console.log(`TOTAL ${results.length}, FAILED ${failed}`);
process.exit(failed ? 1 : 0);
