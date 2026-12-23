// Smoke TK tiền theo chi nhánh + Loại sổ, cặp dòng "Chuyển giữa sổ" (1388) và báo cáo B03 (KINDU-5930/5931).
// GHI DB: chỉ chạy khi CASHFLOW_BOOKS_SMOKE_WRITE=1, trên DB dev/demo.
// - Bật tách và sinh TK con cho 1111, 1121, 1388 (idempotent, giữ lại sau bài: đây là cấu hình thật).
// - Sửa tạm Trạng thái hóa đơn của một dòng thu sổ quỹ và Loại sổ của sổ quỹ đó; cuối bài trả lại như cũ
//   và hạch toán lại dòng đó (bút toán chờ duyệt).
// Env: E2E_API_URL, E2E_ADMIN_EMAIL, E2E_PASSWORD, E2E_CASHFLOW_ID (tùy chọn: dòng thu CUSTOMER_PAYMENT của sổ quỹ).
import { randomUUID } from 'node:crypto';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD || process.env.CASHFLOW_BOOKS_SMOKE_WRITE !== '1') {
  console.error(
    'Cần E2E_PASSWORD và CASHFLOW_BOOKS_SMOKE_WRITE=1 (smoke này ghi DB).',
  );
  process.exit(2);
}
const failed = [];
const check = (name, ok, detail = '') => {
  if (!ok) failed.push(name);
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

async function call(path, method = 'GET', body) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Idempotency-Key': randomUUID(),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await r.json().catch(() => null);
  return {
    status: r.status,
    d: json?.data ?? json,
    info: `${r.status} ${JSON.stringify(json?.message ?? '').slice(0, 200)}`,
  };
}

const COA = '/api/v2/chart-of-accounts-management';
const CF = '/api/v2/cashflow-vouchers-management';

// 1. Bật tách và sinh TK con cho TK tiền và TK chuyển giữa sổ.
const options = (await call(`${COA}/options`)).d?.items ?? [];
const byCode = (code) =>
  options.find((a) => a.accountCode === code && !a.baseAccountId);
for (const code of ['1111', '1121', '1388']) {
  const acc = byCode(code);
  if (!acc) {
    check(`có TK ${code}`, false, 'không thấy trong danh mục');
    continue;
  }
  if (!acc.isSplit) {
    const r = await call(`${COA}/${acc.id}`, 'PATCH', { isSplit: true });
    check(`bật tách ${code}`, r.status < 300, r.info);
  }
  const g = await call(`${COA}/${acc.id}/generate-children`, 'POST', {});
  check(`sinh TK con ${code}`, g.status < 300, g.info);
}
const accounts = (await call(`${COA}/options`)).d?.items ?? [];
const codeOf = (id) => accounts.find((a) => a.id === id)?.accountCode ?? id;

// 2. Dòng thu sổ quỹ để thử.
let voucherId = process.env.E2E_CASHFLOW_ID;
if (!voucherId) {
  const list = await call(`${CF}?sourceType=CASH&page=1&pageSize=100`);
  voucherId = (list.d?.items ?? []).find(
    (r) =>
      r.voucherType === 'RECEIPT' &&
      r.cashflowPurpose === 'CUSTOMER_PAYMENT' &&
      r.status !== 'CANCELLED',
  )?.id;
}
if (!voucherId) {
  console.error('Không tìm được dòng thu CUSTOMER_PAYMENT của sổ quỹ.');
  process.exit(1);
}
const original = (await call(`${CF}/${voucherId}`)).d;
const day = String(original.transDate ?? original.transactedAt).slice(0, 10);
const cashBooks = (await call(`${CF}/cash-books`)).d ?? [];
const book = cashBooks.find((b) => b.id === original.cashBookId);
if (!book) {
  console.error('Dòng thử không thuộc sổ quỹ nào.');
  process.exit(1);
}
console.log(`dòng ${original.voucherCode} ngày ${day}, sổ quỹ ${book?.name}`);

const syncAndRead = async () => {
  const s = await call('/api/v2/posting-flow-finance/sync', 'POST', {
    scope: 'CASHFLOW',
    dateFrom: day,
    dateTo: day,
    ids: [voucherId],
  });
  if (s.status >= 300) check('sync', false, s.info);
  const p = (await call(`${CF}/${voucherId}/posting`)).d;
  return (p?.lines ?? []).map((l) => ({
    code: l.accountCode ?? codeOf(l.accountId),
    debit: Number(l.debit) || 0,
    credit: Number(l.credit) || 0,
  }));
};
const show = (lines) =>
  lines.map((l) => `${l.code} ${l.debit}/${l.credit}`).join('; ');
/** Mỗi (chi nhánh, Y) tự cân: gom theo 2 số chi nhánh + cờ Y ở cuối mã con. */
const booksBalanced = (lines) => {
  const net = new Map();
  for (const l of lines) {
    const key = /^\d{3,5}(\d{2})(\d)$/.exec(l.code)?.slice(1).join('');
    if (!key) return false;
    net.set(key, (net.get(key) ?? 0) + l.debit - l.credit);
  }
  return [...net.values()].every((v) => Math.abs(v) < 0.01);
};
const childOf = (base, flag) => new RegExp(`^${base}\\d{2}${flag}$`);

const patch = async (name, path, body) => {
  const r = await call(path, 'PATCH', body);
  if (r.status >= 300) check(name, false, r.info);
  return r;
};
const patchBook = (bookType) =>
  patch(`Loại sổ ${bookType}`, `${CF}/cash-books/${book.id}`, {
    accountingAccountId: book.accountingAccountId,
    bookType,
  });

try {
  // 3. Có HĐ, dòng gán chi nhánh của sổ quỹ: vế tiền và vế đối ứng cùng sổ Y1, không có 1388.
  await patch('gán chi nhánh', `${CF}/${voucherId}`, {
    branchIds: [book.branchId],
    invoiceStatus: 'HAS',
  });
  let lines = await syncAndRead();
  check(
    'vế tiền vào TK con 1111<CN>1',
    lines.some((l) => childOf('1111', 1).test(l.code) && l.debit > 0),
    show(lines),
  );
  check(
    'Có HĐ cùng sổ thì không sinh 1388',
    !lines.some((l) => l.code.startsWith('1388')),
    show(lines),
  );
  check('mỗi (CN, Y) tự cân', booksBalanced(lines), show(lines));

  // 4. Không HĐ: vế đối ứng Y0, vế tiền Y1 → cặp dòng 1388.
  await patch('Không HĐ', `${CF}/${voucherId}`, { invoiceStatus: 'NONE' });
  lines = await syncAndRead();
  check(
    'Không HĐ: có 1388<CN>1 bên Có và 1388<CN>0 bên Nợ',
    lines.some((l) => childOf('1388', 1).test(l.code) && l.credit > 0) &&
      lines.some((l) => childOf('1388', 0).test(l.code) && l.debit > 0),
    show(lines),
  );
  check('Không HĐ: mỗi (CN, Y) tự cân', booksBalanced(lines), show(lines));

  // 5. Sổ quản trị: vế tiền Y0, cùng Y với vế đối ứng nên không còn 1388.
  await patchBook('MANAGEMENT');
  lines = await syncAndRead();
  check(
    'Sổ quản trị: vế tiền vào 1111<CN>0, không 1388',
    lines.some((l) => childOf('1111', 0).test(l.code) && l.debit > 0) &&
      !lines.some((l) => l.code.startsWith('1388')),
    show(lines),
  );
  await patchBook(book.bookType ?? 'FINANCIAL');

  // 6. Mục đích sai chiều bị chặn; nhóm do server suy.
  const wrong = await call(`${CF}/${voucherId}`, 'PATCH', {
    cashflowPurpose: 'INTEREST_EXPENSE',
  });
  check(
    'dòng thu không chọn được Trả lãi vay',
    wrong.status === 400,
    wrong.info,
  );
  const derived = await call(`${CF}/${voucherId}`, 'PATCH', {
    cashflowClassification: 'FINANCING',
    cashflowPurpose: 'CUSTOMER_PAYMENT',
  });
  check(
    'nhóm tự suy theo mục đích',
    derived.status < 300 && derived.d?.cashflowClassification === 'OPERATING',
    `${derived.info} ${derived.d?.cashflowClassification}`,
  );
} finally {
  // Trả lại như cũ rồi hạch toán lại dòng thử.
  await patchBook(book.bookType ?? 'FINANCIAL');
  await patch('trả lại dòng thử', `${CF}/${voucherId}`, {
    branchIds: original.branchIds ?? [],
    invoiceStatus: original.invoiceStatus ?? null,
    cashflowPurpose: original.cashflowPurpose,
  });
  await syncAndRead();
}

// 7. B03: 70 cuối năm khớp số dư danh mục cuối năm.
const year = Number(day.slice(0, 4));
const b03 = await call(`${CF}/reports/b03?year=${year}`);
const row = (code) => b03.d?.rows?.find((r) => r.code === code);
const balances = async (path) =>
  (
    (await call(`${CF}/${path}?startDate=${year}-01-01&endDate=${year}-12-31`))
      .d ?? []
  ).reduce((s, a) => s + (Number(a.currentBalance) || 0), 0);
const closing =
  (await balances('bank-accounts')) + (await balances('cash-books'));
check(
  'B03 trả đủ chỉ tiêu',
  b03.status === 200 && b03.d?.rows?.length >= 28,
  b03.info,
);
check(
  'B03: 70 = số dư danh mục cuối năm',
  Math.abs((row('70')?.total ?? NaN) - closing) < 1,
  `70=${row('70')?.total} số dư=${closing}`,
);
check(
  'B03: 50 = 20 + 30 + 40',
  Math.abs(
    row('50')?.total - (row('20')?.total + row('30')?.total + row('40')?.total),
  ) < 1,
  JSON.stringify(['20', '30', '40', '50'].map((c) => row(c)?.total)),
);

console.log(
  failed.length
    ? `\nFAIL ${failed.length}: ${failed.join(', ')}`
    : '\nPASS tất cả',
);
process.exitCode = failed.length ? 1 : 0;
