// Smoke bút toán được dựng lại khi chứng từ đổi (sự kiện DOCUMENT_CHANGED): sửa dòng sổ quỹ, sửa hóa đơn.
// GHI DB: chỉ chạy khi POSTING_SMOKE_WRITE=1, trên DB dev/demo. Dùng lại một dòng sổ quỹ [SMOKE] có sẵn
// (không có thì tạo), tạo một hóa đơn thử; cuối bài xóa bút toán và hóa đơn thử.
// Env: E2E_API_URL, E2E_ADMIN_EMAIL (mặc định ai-test-admin), E2E_PASSWORD.
import { randomUUID } from 'node:crypto';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD || process.env.POSTING_SMOKE_WRITE !== '1') {
  console.error(
    'Cần E2E_PASSWORD và POSTING_SMOKE_WRITE=1 (smoke này ghi DB).',
  );
  process.exit(2);
}
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` :: ${detail}`}`);
};

let token = null;
async function call(method, path, body, headers = {}) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const raw = await r.json().catch(() => null);
  return {
    ok: r.ok,
    d: raw?.data ?? raw,
    info: `${r.status} ${JSON.stringify(raw?.message ?? '').slice(0, 250)}`,
  };
}

const login = await call('POST', '/api/v2/auth-sessions/login', {
  email: EMAIL,
  password: PASSWORD,
});
token = login.d?.accessToken;
if (!token) {
  console.error(`login -> ${login.info}`);
  process.exit(1);
}

const CASHFLOW = '/api/v2/cashflow-vouchers-management';
const INVOICES = '/api/v2/invoices';
const JOURNAL = '/api/v2/journal-entries-finance';
const stamp = Date.now();

const pendingOf = async (sourceId, day) => {
  const list = await call(
    'GET',
    `${JOURNAL}?date_from=${day}&date_to=${day}&pageSize=200`,
  );
  return (list.d?.items ?? []).find(
    (e) => e.sourceId === sourceId && e.status === 'PENDING',
  );
};

/** Tạo bút toán chờ duyệt, sửa chứng từ qua API của nó, rồi kiểm bút toán đổi theo; cuối cùng xóa bút toán. */
async function verify(name, { scope, id, day, edit, matches }) {
  if (await pendingOf(id, day)) {
    console.log(`SKIP ${name}: chứng từ đã có bút toán chờ duyệt`);
    return;
  }
  const synced = await call(
    'POST',
    '/api/v2/posting-flow-finance/sync',
    { scope, dateFrom: day, dateTo: day, ids: [id] },
    { 'Idempotency-Key': randomUUID() },
  );
  const before = await pendingOf(id, day);
  check(
    `${name}: tạo bút toán chờ duyệt`,
    synced.ok && !!before && !matches(before),
    `${synced.info} ${JSON.stringify(synced.d)}`,
  );
  const edited = await edit();
  const after = await pendingOf(id, day);
  check(
    `${name}: sửa chứng từ thì bút toán đổi theo`,
    edited.ok && !!after && matches(after),
    `${edited.info} ${JSON.stringify(after)?.slice(0, 250)}`,
  );
  if (after) {
    const dropped = await call('DELETE', `${JOURNAL}/${after.id}`);
    check(`${name}: dọn bút toán thử`, dropped.ok, dropped.info);
  }
}

// A. Sổ quỹ: đổi ghi chú, là diễn giải của bút toán.
const found = await call(
  'GET',
  `${CASHFLOW}?search=${encodeURIComponent('[SMOKE]')}&pageSize=50`,
);
let cash = (found.d?.items ?? []).find(
  (r) => r.sourceType === 'CASH' && r.note?.startsWith('[SMOKE]'),
);
if (!cash) {
  const books = await call('GET', `${CASHFLOW}/cash-books`);
  const created = await call('POST', `${CASHFLOW}/manual`, {
    sourceType: 'CASH',
    cashBookId: books.d?.[0]?.id,
    transactedAt: new Date().toISOString(),
    direction: 'IN',
    amount: 12345,
    description: `[SMOKE] thu ${stamp}`,
    note: `[SMOKE] ${stamp}`,
  });
  check('A tạo dòng sổ quỹ', created.ok, created.info);
  cash = created.d;
}
const cashNote = `[SMOKE] bút toán ${stamp}`;
if (cash?.id) {
  await verify('A sổ quỹ', {
    scope: 'CASHFLOW',
    id: cash.id,
    day: String(cash.transDate).slice(0, 10),
    edit: () => call('PATCH', `${CASHFLOW}/${cash.id}`, { note: cashNote }),
    matches: (e) => e.description === cashNote,
  });
}

// B. Hóa đơn: đổi tổng tiền.
const today = new Date().toISOString().slice(0, 10);
const amounts = (total) => ({
  totalAmount: total,
  preVatAmount: total,
  vatAmount: 0,
});
const invoice = await call('POST', INVOICES, {
  invoiceNo: `SMK${stamp}`,
  serialNo: 'SMOKE',
  invoiceDate: today,
  direction: 'OUT',
  ...amounts(1000),
});
check('B tạo hóa đơn thử', invoice.ok && !!invoice.d?.id, invoice.info);
if (invoice.d?.id) {
  const { id } = invoice.d;
  try {
    await verify('B hóa đơn', {
      scope: 'INVOICE',
      id,
      day: today,
      edit: () => call('PATCH', `${INVOICES}/${id}`, amounts(2000)),
      matches: (e) => Number(e.totalAmount) === 2000,
    });
  } finally {
    const dropped = await call('DELETE', `${INVOICES}/${id}`);
    check('B dọn hóa đơn thử', dropped.ok, dropped.info);
  }
}

console.log(failed ? `${failed} FAIL` : 'ALL PASS');
process.exit(failed ? 1 : 0);
