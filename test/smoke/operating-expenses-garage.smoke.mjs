// Smoke opex garage V2 (`/api/v2/operating-expenses-garage`) trên API đang chạy.
// Cấu hình (xem erp-api/.agents/skills/erp-e2e-api-smoke/SKILL.md):
//   E2E_API_URL    (mặc định suy từ PORT trong erp-api/.env)
//   E2E_ADMIN_EMAIL (mặc định ai-test-admin@example.com; cần quyền GARAGE)
//   E2E_PASSWORD   (BẮT BUỘC)
// Kiểm: hợp đồng list/column-options; chiếu V1 → V2 (tạo, sửa, lặp tháng, xóa); CRUD NATIVE + luật ghi;
// phiếu chi V1/V2 sinh opex → V2; POST /sync; xuất Excel.
// Dữ liệu tay ở kỳ năm 2098 (ghi chú `SMOKE-OPEX-<tag>`), phiếu chi ở ngày hôm nay; cuối bài xóa hết
// (V1 xóa cứng, V2 xóa mềm). KHÔNG chạy trên DB production.
// Chạy: bun run test:smoke:opex-garage
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD) {
  console.error('Thiếu E2E_PASSWORD.');
  process.exit(2);
}
const TAG = `SMOKE-OPEX-${Date.now() % 1_000_000}`;
const YEAR = 2098;
const results = [];
const cleanup = { v1Opex: new Set(), v2Opex: new Set(), v1Vouchers: new Set() };

const check = (name, ok, detail = '') => {
  results.push(!!ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  -> ${detail}`}`);
};

let TOKEN = null;
async function call(path, method = 'GET', body, extraHeaders = {}) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
      'Content-Type': 'application/json',
      ...extraHeaders,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => null);
  return {
    status: r.status,
    ok: r.ok,
    body: data,
    d: data?.data ?? data,
    message: JSON.stringify(data?.message ?? '').slice(0, 160),
  };
}
const V2 = '/api/v2/operating-expenses-garage';
const V1 = '/api/v1/greenway/dashboard/opex';
const v2Get = (id) => call(`${V2}/${id}`);
const v2List = (params) =>
  call(`${V2}?${new URLSearchParams({ pageSize: '50', ...params })}`);
const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
}).format(new Date());

const login = await call('/api/v2/auth-sessions/login', 'POST', {
  email: EMAIL,
  password: PASSWORD,
});
if (!login.ok) {
  console.error(`Đăng nhập thất bại: ${login.status}`);
  process.exit(2);
}
TOKEN = login.d.accessToken;

try {
  // ---------- A. Hợp đồng ----------
  const list = await v2List({ page: '1', pageSize: '5' });
  check(
    'A1 list {items, pagination, summaries.amount.total}',
    list.ok &&
      Array.isArray(list.body?.items) &&
      typeof list.body?.pagination?.total === 'number' &&
      typeof list.body?.summaries?.amount?.total === 'number',
    `${list.status} ${list.message}`,
  );
  const opts = await call(`${V2}/column-options?column=costGroup`);
  check(
    'A2 column-options costGroup',
    opts.ok && Array.isArray(opts.body?.items),
    `${opts.status}`,
  );
  const bad = await call(`${V2}?costGroup=X`);
  check('A3 costGroup sai → 400', bad.status === 400, `${bad.status}`);
  const noAuth = await fetch(`${BASE}${V2}`);
  check('A4 không token → 401', noAuth.status === 401, `${noAuth.status}`);

  // ---------- B. V1 → V2 ----------
  const v1c = await call(V1, 'POST', {
    periodYear: YEAR,
    periodMonth: 1,
    categoryKey: 'THUE_MAT_BANG',
    categoryName: 'Thuê mặt bằng',
    amount: 1000000,
    ojAmount: 100000,
    note: TAG,
  });
  const v1Id = v1c.d?.id;
  if (v1Id) cleanup.v1Opex.add(v1Id);
  check('B1 V1 tạo opex', v1c.ok && v1Id, `${v1c.status} ${v1c.message}`);
  let g = await v2Get(v1Id);
  check(
    'B2 V2 thấy dòng V1 (cùng id, KGARA_V1, OPEX, chi nhánh PQ, tiền khớp)',
    g.ok &&
      g.d?.source === 'KGARA_V1' &&
      g.d?.costGroup === 'OPEX' &&
      g.d?.amount === '1000000.00' &&
      g.d?.ojAmount === '100000.00' &&
      g.d?.branches?.some((b) => b.code === 'PQ'),
    `${g.status} ${JSON.stringify(g.d)?.slice(0, 200)}`,
  );
  await call(`${V1}/${v1Id}`, 'PUT', { amount: 1200000 });
  g = await v2Get(v1Id);
  check('B3 V1 sửa → V2 cập nhật', g.d?.amount === '1200000.00', g.d?.amount);

  const rec = await call(`${V1}/${v1Id}/apply-recurring`, 'POST', {
    applyScope: 'this_and_future',
    amount: 1300000,
    untilYear: YEAR,
    untilMonth: 3,
  });
  check('B4 V1 lặp tháng đến 03', rec.ok, `${rec.status} ${rec.message}`);
  const series = await v2List({
    periodFrom: `${YEAR}-01`,
    periodTo: `${YEAR}-03`,
    column_filters: JSON.stringify({ categoryKey: ['THUE_MAT_BANG'] }),
  });
  const seriesRows = (series.body?.items ?? []).filter(
    (r) => r.source === 'KGARA_V1',
  );
  seriesRows.forEach((r) => cleanup.v1Opex.add(r.id));
  check(
    'B5 V2 thấy 3 tháng 01..03, cùng số tiền và neo',
    seriesRows.length === 3 &&
      seriesRows.every((r) => r.amount === '1300000.00') &&
      seriesRows
        .filter((r) => r.id !== v1Id)
        .every((r) => r.recurrenceAnchorId === v1Id),
    JSON.stringify(
      seriesRows.map((r) => [r.period, r.amount, r.recurrenceAnchorId]),
    ),
  );
  for (const id of [...cleanup.v1Opex]) {
    await call(`${V1}/${id}`, 'DELETE');
  }
  const gone = await Promise.all([...cleanup.v1Opex].map((id) => v2Get(id)));
  check(
    'B6 V1 xóa → V2 không còn (404, xóa mềm)',
    gone.every((r) => r.status === 404),
    gone.map((r) => r.status).join(','),
  );
  cleanup.v1Opex.clear();

  // ---------- C. NATIVE ----------
  const auto = await call(V2, 'POST', {
    periodYear: YEAR,
    periodMonth: 6,
    categoryKey: 'HOA_HONG_SALE',
    categoryName: 'HH Sale',
    amount: '1',
  });
  check('C1 tạo HOA_HONG_SALE → 400', auto.status === 400, `${auto.status}`);
  const ojOver = await call(V2, 'POST', {
    periodYear: YEAR,
    periodMonth: 6,
    categoryKey: 'LAI_VAY',
    categoryName: 'Lãi vay',
    amount: '100',
    ojAmount: '101',
  });
  check('C2 OJ > số tiền → 400', ojOver.status === 400, `${ojOver.status}`);
  const nat = await call(V2, 'POST', {
    periodYear: YEAR,
    periodMonth: 6,
    categoryKey: 'LAI_VAY',
    categoryName: 'Lãi vay',
    amount: '500000',
    note: TAG,
  });
  const natId = nat.d?.id;
  if (natId) cleanup.v2Opex.add(natId);
  check(
    'C3 tạo NATIVE: nhóm FINANCIAL, nguồn NATIVE, kỳ 06',
    nat.ok &&
      nat.d?.costGroup === 'FINANCIAL' &&
      nat.d?.source === 'NATIVE' &&
      nat.d?.periodStart === `${YEAR}-06-01`,
    `${nat.status} ${nat.message}`,
  );
  const upd = await call(`${V2}/${natId}`, 'PATCH', { amount: '600000' });
  check(
    'C4 PATCH',
    upd.ok && upd.d?.amount === '600000.00',
    `${upd.status} ${upd.message}`,
  );
  const recur = await call(`${V2}/${natId}/apply-recurring`, 'POST', {
    scope: 'this_and_future',
    recurrenceUntilYear: YEAR,
    recurrenceUntilMonth: 8,
  });
  check(
    'C5 apply-recurring tạo 2 tháng',
    recur.ok && recur.d?.created === 2 && recur.d?.anchorId === natId,
    `${recur.status} ${JSON.stringify(recur.d)?.slice(0, 160)}`,
  );
  const nats = await v2List({
    periodFrom: `${YEAR}-06`,
    periodTo: `${YEAR}-08`,
    source: 'NATIVE',
    summary_keys: 'amount',
  });
  (nats.body?.items ?? []).forEach((r) => cleanup.v2Opex.add(r.id));
  check(
    'C6 lọc kỳ 06..08 + nguồn: 3 dòng, tổng 1.800.000',
    nats.body?.pagination?.total === 3 &&
      nats.body?.summaries?.amount?.total === 1800000,
    `${nats.body?.pagination?.total} ${JSON.stringify(nats.body?.summaries)}`,
  );
  for (const id of cleanup.v2Opex) await call(`${V2}/${id}`, 'DELETE');
  const natGone = await v2Get(natId);
  check('C7 xóa mềm → 404', natGone.status === 404, `${natGone.status}`);
  cleanup.v2Opex.clear();

  // ---------- D. Phiếu chi sinh opex ----------
  const voucherBody = {
    voucherType: 'PAYMENT',
    paymentStatus: 'PAID',
    paymentMethod: 'Chuyển khoản khác',
    paymentContent: '10. Vật tư tiêu hao',
    amount: 1234,
    transDate: today,
    note: TAG,
  };
  const pv1 = await call(
    '/api/v1/greenway/cashflow-vouchers',
    'POST',
    voucherBody,
  );
  const pv1Id = pv1.d?.id;
  if (pv1Id) cleanup.v1Vouchers.add(pv1Id);
  check(
    'D1 V1 tạo phiếu chi 10. Vật tư tiêu hao',
    pv1.ok && pv1Id,
    `${pv1.status} ${pv1.message}`,
  );
  const byVoucher = (id) =>
    v2List({
      column_filters: JSON.stringify({ sourceCashflowVoucherId: [id] }),
    });
  let pv = await byVoucher(pv1Id);
  check(
    'D2 V2 thấy opex từ phiếu V1 (chỉ đọc)',
    pv.body?.items?.length === 1 && pv.body.items[0].isReadOnly === true,
    JSON.stringify(pv.body?.items)?.slice(0, 200),
  );
  const ro = pv.body?.items?.[0]
    ? await call(`${V2}/${pv.body.items[0].id}`, 'PATCH', { note: 'x' })
    : { status: 0 };
  check('D3 sửa dòng từ phiếu chi → 400', ro.status === 400, `${ro.status}`);

  const pv2 = await call('/api/v2/cashflow-vouchers-garage', 'POST', {
    ...voucherBody,
    paymentStatus: undefined,
    status: 'PAID',
  });
  const pv2Id = pv2.d?.id;
  if (pv2Id) cleanup.v1Vouchers.add(pv2Id);
  check(
    'D4 V2 tạo phiếu chi 10. Vật tư tiêu hao',
    pv2.ok && pv2Id,
    `${pv2.status} ${pv2.message}`,
  );
  pv = await byVoucher(pv2Id);
  check(
    'D5 V2 thấy opex từ phiếu V2 (qua mirror + sự kiện sau commit)',
    pv.body?.items?.length === 1,
    JSON.stringify(pv.body?.items)?.slice(0, 200),
  );
  for (const id of cleanup.v1Vouchers) {
    await call(`/api/v1/greenway/cashflow-vouchers/${id}`, 'DELETE');
  }
  const after = await Promise.all(
    [...cleanup.v1Vouchers].map((id) => byVoucher(id)),
  );
  check(
    'D6 xóa phiếu → opex V2 của phiếu không còn',
    after.every((r) => r.body?.items?.length === 0),
    after.map((r) => r.body?.items?.length).join(','),
  );
  cleanup.v1Vouchers.clear();

  // ---------- E. Sync + Excel ----------
  const sync = await call(`${V2}/sync`, 'POST', {
    periodFrom: `${YEAR}-01`,
    periodTo: `${YEAR}-12`,
  });
  check(
    'E1 POST /sync theo khoảng kỳ',
    sync.ok && typeof sync.d?.upserted === 'number' && sync.d?.deleted === 0,
    `${sync.status} ${JSON.stringify(sync.d)}`,
  );
  const exp = await call(`${V2}/export/excel/background`, 'POST', {
    periodFrom: `${YEAR}-01`,
    periodTo: `${YEAR}-12`,
  });
  check('E2 bắt đầu job xuất Excel', exp.ok, `${exp.status} ${exp.message}`);
} finally {
  for (const id of cleanup.v1Vouchers)
    await call(`/api/v1/greenway/cashflow-vouchers/${id}`, 'DELETE');
  for (const id of cleanup.v1Opex) await call(`${V1}/${id}`, 'DELETE');
  for (const id of cleanup.v2Opex) await call(`${V2}/${id}`, 'DELETE');
}

const failed = results.filter((ok) => !ok).length;
console.log(`\nTOTAL ${results.length}, FAILED ${failed}`);
process.exit(failed ? 1 : 0);
