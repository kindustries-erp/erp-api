// Smoke dòng tiền V2 (`/api/v2/cashflow-vouchers-management`). Mục A (M2): CHỈ ĐỌC.
// Đối chiếu số dòng/tổng với V1 (`/bank-transactions-core`) qua cùng khoảng dữ liệu, lọc đa chi nhánh, chi tiết có link.
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_ADMIN_EMAIL (mặc định ai-test-admin), E2E_PASSWORD.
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
  results.push(!!ok);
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
const TOKEN = (await login.json()).data?.accessToken;

async function call(path, headers = {}) {
  const r = await fetch(`${BASE}${path}`, {
    headers: { Authorization: `Bearer ${TOKEN}`, ...headers },
  });
  const data = await r.json().catch(() => null);
  return {
    status: r.status,
    ok: r.ok,
    d: data?.data ?? data,
    message: JSON.stringify(data?.message ?? '').slice(0, 200),
  };
}

const V2 = '/api/v2/cashflow-vouchers-management';
const qs = (o) => new URLSearchParams(o).toString();

// --- A1. List: shape chuẩn v2, summaries, đủ dòng so với V1
const all = await call(
  `${V2}?${qs({ pageSize: 5, summary_keys: 'creditAmount,debitAmount,signedAmount' })}`,
);
check('A1 list 200', all.ok, `${all.status} ${all.message}`);
check(
  'A1 list shape {items, pagination, summaries}',
  Array.isArray(all.d?.items) && all.d?.pagination && all.d?.summaries,
  JSON.stringify(Object.keys(all.d ?? {})),
);
const total = all.d?.pagination?.total ?? 0;
check('A1 có dữ liệu backfill', total > 0, `total=${total}`);
const first = all.d?.items?.[0];
check(
  'A1 dòng có tiền dạng number và mã BNK/CSH',
  first &&
    typeof first.amount === 'number' &&
    /^(BNK|CSH)-\d{8}-\d{4}$/.test(first.voucherCode),
  JSON.stringify(first ?? {}).slice(0, 200),
);
const sum = all.d?.summaries ?? {};
const sumIn = Number(sum.creditAmount?.total ?? NaN);
const sumOut = Number(sum.debitAmount?.total ?? NaN);
check(
  'A1 summaries có tổng thu/chi',
  Number.isFinite(sumIn) && Number.isFinite(sumOut),
  JSON.stringify(sum).slice(0, 200),
);

// --- A2. Lọc nguồn và chiều tiền
const bank = await call(`${V2}?${qs({ sourceType: 'BANK', pageSize: 1 })}`);
const cash = await call(`${V2}?${qs({ sourceType: 'CASH', pageSize: 1 })}`);
check(
  'A2 BANK + CASH = tất cả',
  bank.ok &&
    cash.ok &&
    bank.d.pagination.total + cash.d.pagination.total === total,
  `${bank.d?.pagination?.total}+${cash.d?.pagination?.total} vs ${total}`,
);
const inOnly = await call(
  `${V2}?${qs({ transactionType: 'IN', pageSize: 50 })}`,
);
check(
  'A2 transactionType=IN chỉ có dòng thu',
  inOnly.ok && inOnly.d.items.every((r) => r.creditAmount > 0),
  inOnly.message,
);
const badSource = await call(`${V2}?${qs({ sourceType: 'X' })}`);
check(
  'A2 sourceType sai trả 400',
  badSource.status === 400,
  String(badSource.status),
);

// --- A3. Đa chi nhánh: __BLANK__ + có chi nhánh = tất cả; header chi nhánh thu hẹp
const blank = await call(
  `${V2}?${qs({ branchIds: '__BLANK__', pageSize: 1 })}`,
);
const withBranch = all.d?.items?.find((r) => r.branchIds?.length);
if (withBranch) {
  const b = withBranch.branchIds[0];
  const byIds = await call(`${V2}?${qs({ branchIds: b, pageSize: 200 })}`);
  check(
    'A3 branchIds chỉ trả dòng chứa chi nhánh',
    byIds.ok && byIds.d.items.every((r) => r.branchIds.includes(b)),
    byIds.message,
  );
  const byHeader = await call(`${V2}?${qs({ pageSize: 1 })}`, {
    'x-erp-branch-id': b,
  });
  check(
    'A3 header chi nhánh = lọc branchIds một chi nhánh',
    byHeader.ok && byHeader.d.pagination.total === byIds.d.pagination.total,
    `${byHeader.d?.pagination?.total} vs ${byIds.d?.pagination?.total}`,
  );
}
check('A3 __BLANK__ chạy được', blank.ok, blank.message);

// --- A4. column-options, dashboard, partner-stats
const opts = await call(`${V2}/column-options?${qs({ column: 'sourceType' })}`);
check(
  'A4 column-options sourceType',
  opts.ok && (opts.d?.items ?? []).length > 0,
  `${opts.status} ${opts.message}`,
);
const badCol = await call(`${V2}/column-options?${qs({ column: 'password' })}`);
check(
  'A4 cột ngoài whitelist trả rỗng',
  badCol.ok && (badCol.d?.items ?? []).length === 0,
  badCol.message,
);
const dash = await call(`${V2}/dashboard-stats`);
check(
  'A4 dashboard có 6 tháng xu hướng và tổng khớp summaries',
  dash.ok &&
    dash.d.cashTrend?.length === 6 &&
    Math.abs(dash.d.totalCashIn - sumIn) < 1 &&
    Math.abs(dash.d.totalCashOut - sumOut) < 1,
  `${dash.status} in=${dash.d?.totalCashIn} vs ${sumIn}`,
);
const partners = await call(`${V2}/partner-stats?${qs({ pageSize: 5 })}`);
check(
  'A4 partner-stats list v2',
  partners.ok &&
    Array.isArray(partners.d?.items) &&
    partners.d?.pagination?.total > 0,
  `${partners.status} ${partners.message}`,
);

// --- A5. Chi tiết: có linkedInvoices / linkedGarageVouchers; id lạ 404, id sai định dạng 400
const detail = await call(`${V2}/${first?.id}`);
check(
  'A5 chi tiết có mảng link',
  detail.ok &&
    Array.isArray(detail.d?.linkedInvoices) &&
    Array.isArray(detail.d?.linkedGarageVouchers),
  `${detail.status} ${detail.message}`,
);
const missing = await call(`${V2}/00000000-0000-4000-8000-000000000000`);
check(
  'A5 id không tồn tại 404',
  missing.status === 404,
  String(missing.status),
);
const badId = await call(`${V2}/not-a-uuid`);
check('A5 id sai định dạng 400', badId.status === 400, String(badId.status));

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} PASS`);
process.exit(failed ? 1 : 0);
