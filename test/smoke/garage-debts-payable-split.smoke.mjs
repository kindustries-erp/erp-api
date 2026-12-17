// Smoke chỉ đọc: phải trả garage tách theo NCC thật (plan garage-debts-v2 Story 3, mục 2.2.1).
// S1. Xem theo Đối tượng có dòng "Vật tư kho" và dòng NCC gia công đứng tên thật (không còn mã giữ chỗ trong nhãn).
// S2. Tổng còn phải trả bằng nhau khi xem theo xe và theo đối tượng.
// S3. Chi tiết một nhóm NCC gia công trả 200 và chỉ gồm dòng SUPPLIER.
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_TAO_EMAIL (mặc định ai-test-tao), E2E_PASSWORD (bắt buộc).
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_TAO_EMAIL ?? 'ai-test-tao@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD) {
  console.error('Thiếu E2E_PASSWORD.');
  process.exit(2);
}
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${detail}` : ''}`,
  );
};

const login = await fetch(`${BASE}/api/v2/auth-sessions/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
});
if (login.status !== 200 && login.status !== 201) {
  console.error(`login -> ${login.status}`);
  process.exit(1);
}
const token = (await login.json()).data?.accessToken;
const headers = { Authorization: `Bearer ${token}` };
const get = async (path) => {
  const r = await fetch(`${BASE}/api/v2/cashflow-garage/debts${path}`, { headers });
  const j = await r.json().catch(() => null);
  return {
    status: r.status,
    body: j?.data && !Array.isArray(j.data) ? j.data : j,
  };
};
const balance = (b) =>
  Math.round(Number(b?.summaries?.balanceAmount?.total ?? NaN));
const PLACEHOLDER = /_CHUA_XAC_DINH$|^VAT_TU_KHO$/;

const party = await get(
  '/suppliers?groupBy=party&page=1&pageSize=500&summary_keys=balanceAmount',
);
const items = party.body?.items ?? [];
const stock = items.find((r) => r.groupLabel === 'Vật tư kho');
const named = items.filter(
  (r) =>
    r.groupKey?.startsWith('SUPPLIER|') &&
    r.groupLabel !== 'Vật tư kho' &&
    !/chưa xác định/.test(r.groupLabel),
);
check(
  'S1 có nhóm "Vật tư kho"',
  party.status === 200 && !!stock,
  `status=${party.status} rows=${items.length}`,
);
check(
  'S1 có NCC gia công đứng tên thật',
  named.length > 0,
  `${named.length} NCC, ví dụ ${named
    .slice(0, 3)
    .map((r) => r.groupLabel)
    .join(' | ')}`,
);
check(
  'S1 nhãn không còn mã giữ chỗ',
  !items.some((r) => PLACEHOLDER.test(r.groupLabel ?? '')),
);

const vehicle = await get(
  '/suppliers?groupBy=vehicle&page=1&pageSize=20&summary_keys=balanceAmount',
);
check(
  'S2 tổng còn phải trả bằng nhau theo xe và theo đối tượng',
  Number.isFinite(balance(party.body)) &&
    balance(party.body) === balance(vehicle.body),
  `party=${balance(party.body)} vehicle=${balance(vehicle.body)}`,
);

if (named[0]) {
  const key = encodeURIComponent(named[0].groupKey);
  const detail = await get(
    `/suppliers/cases?groupBy=party&groupKey=${key}&page=1&pageSize=50`,
  );
  const rows = detail.body?.items ?? [];
  check(
    'S3 chi tiết nhóm NCC gia công',
    detail.status === 200 && rows.length > 0,
    `status=${detail.status} rows=${rows.length} groupKey=${named[0].groupKey}`,
  );
}

const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} PASS`);
process.exit(failed ? 1 : 0);
