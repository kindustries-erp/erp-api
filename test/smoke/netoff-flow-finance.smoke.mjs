// Smoke cấn trừ V2 (`/api/v2/netoff-flow-finance`). GHI DB: chỉ chạy khi NETOFF_SMOKE_WRITE=1,
// trên DB dev/demo. Cấn số nhỏ vào dòng thu chưa hạch toán, kiểm V1 ↔ V2, rồi đảo hết.
// Env: E2E_API_URL, E2E_ADMIN_EMAIL (mặc định ai-test-admin), E2E_PASSWORD.
import { randomUUID } from 'node:crypto';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD || process.env.NETOFF_SMOKE_WRITE !== '1') {
  console.error('Cần E2E_PASSWORD và NETOFF_SMOKE_WRITE=1 (smoke này ghi DB).');
  process.exit(2);
}
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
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

async function call(path, { method = 'GET', body, headers = {} } = {}) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => null);
  return {
    status: r.status,
    ok: r.ok,
    d: data?.data ?? data,
    message: JSON.stringify(data?.message ?? '').slice(0, 250),
  };
}

const V2 = '/api/v2/netoff-flow-finance';
const detail = (id) => call(`${V2}/sources/${id}`);
const allocate = (body, key = randomUUID()) =>
  call(`${V2}/allocations`, {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': key },
  });
const reverse = (id) =>
  call(`${V2}/allocations/${id}/reverse`, {
    method: 'POST',
    body: { reason: '[SMOKE] dọn' },
  });

// Tìm dòng thu chưa hạch toán, không chi nhánh (tránh gán chi nhánh HĐ), còn dư, có 2 HĐ để cấn.
async function findCase() {
  const list = await call(
    '/api/v2/cashflow-vouchers-management?transactionType=IN&pageSize=200',
  );
  for (const row of list.d?.items ?? []) {
    if (row.branchIds?.length || row.amount < 5000) continue;
    const d = await detail(row.id);
    const s = d.d?.source;
    if (!d.ok || s.blockedReason || s.journalPosted || s.remaining < 5000) {
      continue;
    }
    const found = await call(
      `${V2}/sources/${row.id}/suggestions?search=1&limit=50`,
    );
    const invoices = (found.d?.items ?? []).filter((i) => i.remaining >= 5000);
    if (invoices.length >= 2) return { id: row.id, start: d.d, invoices };
  }
  return null;
}

const found = await findCase();
if (!found) {
  console.error('Không tìm được dòng thu phù hợp để thử.');
  process.exit(1);
}
const { id: sourceId, start, invoices } = found;
const [a, b] = invoices;
const line = (inv, amount) => ({
  sourceId,
  targetType: 'INVOICE',
  targetId: inv.invoiceId,
  amount,
});
const used = async () => (await detail(sourceId)).d.source.used;
const base = start.source.used;
console.log(`Dòng ${start.source.code}, HĐ ${a.code} và ${b.code}`);

const over = await call(`${V2}/preview`, {
  method: 'POST',
  body: { lines: [line(a, start.source.amount + 1)] },
});
check(
  'B xem trước vượt số tiền trả lỗi',
  over.ok && over.d.errors.some((e) => e.code.startsWith('OVER_')),
  `${over.status} ${over.message}`,
);
check('B xem trước không ghi', (await used()) === base);

const noKey = await call(`${V2}/allocations`, {
  method: 'POST',
  body: { lines: [line(a, 1000)] },
});
check('C thiếu Idempotency-Key trả 400', noKey.status === 400, noKey.message);

const key = randomUUID();
const first = await allocate({ lines: [line(a, 1000)] }, key);
check(
  'D cấn 1.000',
  first.ok && first.d.created.length === 1,
  `${first.status} ${first.message}`,
);
check('D đã cấn tăng 1.000', (await used()) === base + 1000);
const again = await allocate({ lines: [line(a, 1000)] }, key);
check(
  'E gửi lại cùng khóa không ghi thêm',
  again.ok && again.d.replayed === true && (await used()) === base + 1000,
  again.message,
);

const changed = await allocate({
  lines: [line(a, 500), line(b, 200)],
  reversalIds: [first.d.created?.[0]?.id],
});
check(
  'F đổi số và thêm HĐ thứ hai trong một lệnh',
  changed.ok && (await used()) === base + 700,
  `${changed.status} ${changed.message}`,
);
const overB = await allocate({ lines: [line(b, b.remaining)] });
check('G vượt số còn của HĐ bị chặn 400', overB.status === 400, overB.message);

for (const row of changed.d?.created ?? []) {
  const r = await reverse(row.id);
  check(`H đảo ${row.amount}`, r.ok, `${r.status} ${r.message}`);
}
check('H đã cấn về như ban đầu', (await used()) === base);
const twice = await reverse(changed.d?.created?.[0]?.id);
check('I đảo lần hai trả 409', twice.status === 409, String(twice.status));

// J. V1 ghi rồi V2 đọc đúng; V1 xóa thì V2 cũng bỏ.
const v1 = `/api/v1/bank-transactions-core/transactions/${sourceId}/net-off-invoices`;
const linked = await call(v1, {
  method: 'POST',
  body: { invoiceId: a.invoiceId, netOffAmount: 300 },
});
check('J V1 cấn 300', linked.ok, `${linked.status} ${linked.message}`);
const seen = await detail(sourceId);
const legacy = seen.d.items.find((i) => i.targetId === a.invoiceId);
check(
  'J V2 thấy phân bổ LEGACY 300',
  legacy?.origin === 'LEGACY' && legacy.amount === 300,
  JSON.stringify(legacy ?? seen.message),
);
const removed = await call(`${v1}/${a.invoiceId}`, { method: 'DELETE' });
check('J V1 gỡ', removed.ok, `${removed.status} ${removed.message}`);
const after = await detail(sourceId);
check(
  'J V2 bỏ theo V1',
  after.d.source.used === base &&
    !after.d.items.some((i) => i.targetId === a.invoiceId),
  JSON.stringify(after.d.source),
);

console.log(failed ? `${failed} FAIL` : 'ALL PASS');
console.log(`SOURCE=${sourceId} INVOICES=${a.invoiceId},${b.invoiceId}`);
process.exit(failed ? 1 : 0);
