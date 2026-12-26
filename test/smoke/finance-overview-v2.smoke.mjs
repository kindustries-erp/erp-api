// Smoke tổng quan hóa đơn, dòng tiền và dòng tiền theo đối tượng. CHỈ ĐỌC.
// Đối chiếu: hóa đơn với danh sách, dòng tiền với B03, đối tượng với tổng quan và danh sách giao dịch.
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_ADMIN_EMAIL, E2E_PASSWORD, SMOKE_TODAY (mặc định hôm nay).
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD) {
  console.error('Thiếu E2E_PASSWORD.');
  process.exit(2);
}
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` :: ${detail}`}`);
};
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 1;

const login = await fetch(`${BASE}/api/v2/auth-sessions/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
});
const TOKEN = (await login.json()).data?.accessToken;
const call = async (path, params = {}, headers = {}) => {
  const r = await fetch(`${BASE}${path}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${TOKEN}`, ...headers },
  });
  const body = await r.json().catch(() => null);
  return { status: r.status, d: body?.data ?? body };
};

const today =
  process.env.SMOKE_TODAY ??
  new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const year = today.slice(0, 4);
const month = { date_from: `${today.slice(0, 7)}-01`, date_to: today };
const whole = { date_from: `${year}-01-01`, date_to: today };
const INV = '/api/v2/invoices';
const CF = '/api/v2/cashflow-vouchers-management';

// --- Hóa đơn
for (const [label, period] of [
  ['tháng', month],
  ['năm', whole],
]) {
  const { status, d } = await call(`${INV}/overview`, period);
  check(`hóa đơn ${label}: 200`, status === 200, status);
  for (const [dir, key] of [
    ['OUT', 'out'],
    ['IN', 'in'],
  ]) {
    const list = await call(INV, {
      ...period,
      direction: dir,
      pageSize: 1,
      summary_keys: 'preVatAmount',
    });
    const listed = list.d?.summaries?.preVatAmount?.total;
    check(
      `hóa đơn ${label} ${dir}: tổng trước thuế khớp danh sách`,
      near(d?.totals?.[key]?.preVat, listed),
      `${d?.totals?.[key]?.preVat} vs ${JSON.stringify(list.d?.summaries)}`,
    );
  }
  const top = d?.customers;
  check(
    `hóa đơn ${label}: khách lớn + còn lại = bán ra`,
    near(
      top?.items.reduce((s, r) => s + r.amount, 0) + top?.others,
      d?.totals.out.preVat,
    ),
  );
  check(`hóa đơn ${label}: 12 tháng`, d?.months?.length === 12);
}

// --- Dòng tiền so với B03
const b03 = await call(`${CF}/reports/b03`, { year });
const row = (code) => b03.d.rows.find((r) => r.code === code);
const cash = await call(`${CF}/overview`, whole);
check('dòng tiền: 200', cash.status === 200, cash.status);
const m = Number(today.slice(5, 7)) - 1;
check(
  'dòng tiền: số dư cuối kỳ = B03 chỉ tiêu 70',
  near(cash.d.closingBalance, row('70').months[m]),
  `${cash.d.closingBalance} vs ${row('70').months[m]}`,
);
check(
  'dòng tiền: số dư đầu năm = B03 chỉ tiêu 60',
  near(cash.d.openingBalance, row('60').total),
  `${cash.d.openingBalance} vs ${row('60').total}`,
);
check(
  'dòng tiền: thu - chi cả năm = B03 (50 + chưa phân loại)',
  near(
    cash.d.totals.cashIn - cash.d.totals.cashOut,
    row('50').total + row('UNCLASSIFIED').total,
  ),
);
const monthsOfYear = cash.d.months.filter((x) => x.month.startsWith(year));
check(
  'dòng tiền: số dư từng tháng = B03 chỉ tiêu 70',
  monthsOfYear.every((x) =>
    near(x.balance, row('70').months[Number(x.month.slice(5)) - 1]),
  ),
  JSON.stringify(
    monthsOfYear.map((x) => [
      x.month,
      x.balance,
      row('70').months[Number(x.month.slice(5)) - 1],
    ]),
  ),
);
check(
  'dòng tiền: tổng theo tài khoản = số dư',
  near(
    cash.d.accounts.reduce((s, a) => s + a.balance, 0),
    cash.d.closingBalance,
  ),
);

// --- Đối tượng
const partners = [];
let page = 1;
let first;
do {
  const r = await call(`${CF}/partners`, { ...whole, page, pageSize: 200 });
  first ??= r;
  partners.push(...(r.d?.items ?? []));
  page += 1;
} while (partners.length < (first.d?.pagination?.total ?? 0) && page < 20);
check('đối tượng: 200', first.status === 200, first.status);
check(
  'đối tượng: tổng = tổng quan',
  near(first.d.summary.cashIn, cash.d.totals.cashIn) &&
    near(first.d.summary.cashOut, cash.d.totals.cashOut),
);
check(
  'đối tượng: cộng mọi dòng = tổng',
  near(
    partners.reduce((s, r) => s + r.cashIn, 0),
    first.d.summary.cashIn,
  ) && partners.length === first.d.pagination.total,
  `${partners.length}/${first.d.pagination.total}`,
);
check(
  'đối tượng: không trùng khóa',
  new Set(partners.map((r) => r.partnerKey)).size === partners.length,
);
const linked = partners.find((r) => r.partnerId);
const unlinked = partners.find((r) => r.partnerKey.startsWith('name_'));
const blank = partners.find((r) => r.partnerKey === 'blank');
for (const [label, p] of Object.entries({ linked, unlinked, blank })) {
  if (!p) continue;
  const list = await call(CF, {
    ...whole,
    partnerKey: p.partnerKey,
    pageSize: 1,
    summary_keys: 'creditAmount,debitAmount',
  });
  check(
    `đối tượng (${label}): dòng = tổng giao dịch trong drawer`,
    list.d?.pagination?.total === p.count &&
      near(list.d?.summaries?.creditAmount?.total, p.cashIn) &&
      near(list.d?.summaries?.debitAmount?.total, p.cashOut),
    JSON.stringify([
      p.count,
      p.cashIn,
      list.d?.pagination?.total,
      list.d?.summaries,
    ]),
  );
  const detail = await call(`${CF}/partners/detail`, {
    ...whole,
    partnerKey: p.partnerKey,
  });
  check(
    `đối tượng (${label}): chi tiết khớp dòng`,
    detail.status === 200 && near(detail.d.cashIn, p.cashIn),
    detail.status,
  );
}
const onlyUnlinked = await call(`${CF}/partners`, {
  ...whole,
  flow: 'UNLINKED',
  pageSize: 50,
});
check(
  'đối tượng: lọc chưa gắn',
  onlyUnlinked.d.items.every((r) => !r.partnerId),
);

// --- Kiểm tham số
check(
  'thiếu kỳ → 400',
  (await call(`${CF}/overview`)).status === 400 &&
    (await call(`${INV}/overview`)).status === 400,
);
check(
  'ngày không có thật → 400',
  (
    await call(`${INV}/overview`, {
      date_from: '2026-02-31',
      date_to: '2026-03-01',
    })
  ).status === 400,
);
check(
  'cột sắp xếp lạ → 400',
  (await call(`${CF}/partners`, { ...whole, sortBy: 'x;drop' })).status === 400,
);

// --- Chi nhánh
const branches = await call('/api/v2/branches', { pageSize: 50 });
const ids = (branches.d?.items ?? []).map((b) => b.id);
let sum = 0;
for (const id of ids) {
  const r = await call(`${CF}/overview`, whole, { 'x-erp-branch-id': id });
  sum += r.d?.closingBalance ?? 0;
}
check(
  'chi nhánh: cộng số dư các chi nhánh = toàn công ty',
  near(sum, cash.d.closingBalance),
  `${sum} vs ${cash.d.closingBalance} (${ids.length} chi nhánh)`,
);

console.log(failed ? `\n${failed} FAIL` : '\nTất cả PASS');
process.exit(failed ? 1 : 0);
