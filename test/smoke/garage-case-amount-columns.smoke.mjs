// Smoke KINDU-5774 (CHỈ staging/demo/dev): cột tiền kiểu KGara của list `api/v2/cases-garage`.
// Kiểm trên từng phiếu của trang: chưa thuế + thuế = tổng phải thu; phụ tùng + dịch vụ = Σ dòng còn
// hiệu lực (đối chiếu DB) và = quote_detail.preTaxAmount khi có; sắp theo partsAmount; nhận đủ
// summary của mọi cột tổng (quá 10 khóa). KINDU-5811: lọc `receivableStatus` / `payableStatus` (chưa thu,
// thu 1 phần, đã thu hết, thu dư) đúng điều kiện trên từng phiếu và các nhóm rời nhau. KINDU-5837: bốn cột
// tách phải trả cộng bằng Tổng phải trả, khớp cơ cấu chi phí của `:id/gross-profit`, sắp, lọc được, không có dòng tổng; lọc nhiều
// tình trạng cùng lúc = hợp các nhóm. Chỉ đọc.
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_PASSWORD (đọc từ .env nếu shell chưa có).
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { resolveApiUrl } from './e2e-ports.mjs';

const envText = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../../.env'),
  'utf8',
);
const envVar = (k) =>
  envText
    .match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1]
    ?.trim()
    .replace(/^["']|["']$/g, '');

const dbUrl = envVar('DATABASE_URL') ?? '';
const dbName = dbUrl.split('?')[0].split('/').pop() ?? '';
if (!dbName || /prod/i.test(dbName)) {
  console.error(`Từ chối chạy: DB "${dbName}" không phải staging/dev.`);
  process.exit(2);
}
const BASE = resolveApiUrl();
const PASSWORD = process.env.E2E_PASSWORD ?? envVar('E2E_PASSWORD');
if (!PASSWORD) {
  console.error('Thiếu E2E_PASSWORD.');
  process.exit(2);
}

let fails = 0;
const check = (name, ok, detail = '') => {
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` :: ${detail}`}`);
};
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.01;

const sslOff = /sslmode=disable|ssl=false/.test(dbUrl);
const db = new pg.Client({
  connectionString: sslOff
    ? dbUrl
    : dbUrl
        .replace(/([?&])(sslmode|ssl|uselibpqcompat)=[^&]*&?/gi, '$1')
        .replace(/[?&]$/, ''),
  ssl: sslOff ? false : { rejectUnauthorized: false },
});
await db.connect();
console.log(`DB: ${(await db.query('select current_database() d')).rows[0].d}`);

const login = await fetch(`${BASE}/api/v2/auth-sessions/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    email: 'ai-test-admin@example.com',
    password: PASSWORD,
  }),
});
if (![200, 201].includes(login.status)) {
  console.error(`login -> ${login.status}`);
  process.exit(1);
}
const H = {
  Authorization: `Bearer ${(await login.json()).data?.accessToken}`,
  'Content-Type': 'application/json',
};
const list = async (qs) => {
  const res = await fetch(`${BASE}/api/v2/cases-garage?${qs}`, { headers: H });
  const body = await res.json();
  return { status: res.status, ...(body.data ?? body) };
};

const KEYS = [
  'revenue',
  'cost',
  'costProgress',
  'profit',
  'totalAmountWithTax',
  'paidAmount',
  'outstandingAmount',
  'remainingPayable',
  'customerOutstandingAmount',
  'insurerOutstandingAmount',
  'customerReceivableAmount',
  'insurerReceivableAmount',
  'partsAmount',
  'serviceAmount',
  'discountAmount',
  'preTaxAmount',
  'vatAmount',
];
const page = await list(`pageSize=50&summary_keys=${KEYS.join(',')}`);
check('list 200', page.status === 200, String(page.status));
const items = page.items ?? [];
check('trang có phiếu', items.length > 0);
check(
  'item có đủ 5 trường tiền mới',
  items.every((i) =>
    [
      'partsAmount',
      'serviceAmount',
      'discountAmount',
      'preTaxAmount',
      'vatAmount',
    ].every((k) => k in i),
  ),
);
const badTax = items.filter(
  (i) =>
    i.totalAmountWithTax !== null &&
    !near(i.preTaxAmount + (i.vatAmount ?? 0), i.totalAmountWithTax),
);
check(
  'chưa thuế + thuế = tổng phải thu',
  badTax.length === 0,
  badTax.map((i) => i.caseCode).join(','),
);

const ids = items.map((i) => i.id);
const { rows } = await db.query(
  `select l.case_id id,
     sum(l.amount_before_tax) filter (where l.product_type_code = 'PT') pt,
     sum(l.amount_before_tax) filter (where l.product_type_code is distinct from 'PT') dv
   from case_lines_garage l
   where l.case_id = any($1::uuid[]) and l.external_deleted_at is null
     and coalesce(l.overrides->>'_deleted','false') <> 'true'
   group by l.case_id`,
  [ids],
);
const dbSplit = new Map(rows.map((r) => [r.id, r]));
const badSplit = items.filter((i) => {
  const r = dbSplit.get(i.id);
  if (!r) return i.partsAmount !== null || i.serviceAmount !== null;
  return !near(i.partsAmount, r.pt ?? 0) || !near(i.serviceAmount, r.dv ?? 0);
});
check(
  'phụ tùng/dịch vụ khớp Σ dòng còn hiệu lực trong DB',
  badSplit.length === 0,
  badSplit.map((i) => i.caseCode).join(','),
);

const { rows: quotes } = await db.query(
  `select id, (quote_detail->>'preTaxAmount')::numeric pre from cases_garage
   where id = any($1::uuid[]) and quote_detail->>'preTaxAmount' is not null`,
  [ids],
);
const quoteMismatch = quotes.filter((q) => {
  const i = items.find((x) => x.id === q.id);
  return (
    i.partsAmount !== null && !near(i.partsAmount + i.serviceAmount, q.pre)
  );
});
console.log(
  `phụ tùng + dịch vụ = quote preTaxAmount: ${quotes.length - quoteMismatch.length}/${quotes.length} phiếu` +
    (quoteMismatch.length
      ? ` (lệch: ${quoteMismatch.map((q) => items.find((x) => x.id === q.id).caseCode).join(',')})`
      : ''),
);
check(
  'đa số phiếu có báo giá khớp phụ tùng + dịch vụ',
  quoteMismatch.length * 10 <= quotes.length || quotes.length === 0,
);

check(
  `nhận đủ ${KEYS.length} summary (quá 10 khóa)`,
  KEYS.every(
    (k) => page.summaries?.[k] && typeof page.summaries[k].total === 'number',
  ),
  JSON.stringify(Object.keys(page.summaries ?? {})),
);

const sorted = await list('pageSize=20&sort=-partsAmount');
const parts = (sorted.items ?? [])
  .map((i) => i.partsAmount)
  .filter((v) => v !== null);
check(
  'sắp giảm dần theo partsAmount',
  sorted.status === 200 && parts.every((v, k) => k === 0 || parts[k - 1] >= v),
  JSON.stringify(parts.slice(0, 5)),
);

// Tình trạng thu/chi: mỗi nhóm trả đúng phiếu thỏa điều kiện, các nhóm không trùng phiếu.
const STATUS_RULES = {
  UNPAID: (paid, total) => paid <= 0 && total > 0,
  PARTIAL: (paid, total) => paid > 0 && paid < total - 0.005,
  PAID: (paid, total) => total > 0 && near(paid, total),
  OVER: (paid, total) => paid > total + 0.005,
};
const byStatus = async (key, status) =>
  list(
    `pageSize=200&column_filters=${encodeURIComponent(JSON.stringify({ [key]: [status] }))}`,
  );
const all = await list('pageSize=1');
const checkStatus = async (key, pick, extra = () => true) => {
  const seen = new Map();
  for (const [status, rule] of Object.entries(STATUS_RULES)) {
    const res = await byStatus(key, status);
    const rows = res.items ?? [];
    const bad = rows.filter((i) => {
      const [paid, total] = pick(i);
      return !extra(i) || !rule(Number(paid ?? 0), Number(total ?? 0));
    });
    check(
      `${key}=${status}: ${res.pagination?.total ?? rows.length} phiếu, đúng điều kiện`,
      res.status === 200 && bad.length === 0,
      bad
        .slice(0, 5)
        .map((i) => `${i.caseCode}:${pick(i).join('/')}`)
        .join(','),
    );
    rows.forEach((i) => seen.set(i.id, [...(seen.get(i.id) ?? []), status]));
  }
  const dup = [...seen].filter(([, v]) => v.length > 1);
  check(
    `${key}: các nhóm không trùng phiếu`,
    dup.length === 0,
    JSON.stringify(dup.slice(0, 3)),
  );
  const junk = await byStatus(key, 'NOPE');
  check(
    `${key}: giá trị lạ bị bỏ qua`,
    junk.status === 200 && junk.pagination?.total === all.pagination?.total,
    `${junk.pagination?.total} vs ${all.pagination?.total}`,
  );
};
// Thu (KINDU-6857): theo số còn phải thu của API; phiếu chưa hoàn thành (chưa có số còn lại) nằm riêng.
const RECEIVABLE_KEYS = {
  receivableStatus: ['paidAmount', 'totalAmountWithTax', 'outstandingAmount'],
  customerReceivableStatus: [
    'customerPaidAmount',
    'customerReceivableAmount',
    'customerOutstandingAmount',
  ],
  insurerReceivableStatus: [
    'insurerPaidAmount',
    'insurerReceivableAmount',
    'insurerOutstandingAmount',
  ],
};
const receivableRule = {
  UNPAID: (paid, total, due) => due > 0 && paid <= 0,
  PARTIAL: (paid, total, due) => due > 0 && paid > 0,
  PAID: (paid, total, due) => total > 0 && due !== null && due <= 0,
  NOT_COMPLETED: (paid, total, due) => total > 0 && due === null,
};
for (const [key, fields] of Object.entries(RECEIVABLE_KEYS)) {
  const seen = new Set();
  let repeated = 0;
  for (const [status, rule] of Object.entries(receivableRule)) {
    const res = await byStatus(key, status);
    const rows = res.items ?? [];
    const bad = rows.filter((i) => {
      const [paid, total, due] = fields.map((name) => i[name] ?? null);
      return !rule(
        Number(paid ?? 0),
        Number(total ?? 0),
        due === null ? null : Number(due),
      );
    });
    check(
      `${key}=${status}: ${res.pagination?.total} phiếu, đúng điều kiện`,
      res.status === 200 && bad.length === 0,
      bad
        .slice(0, 5)
        .map((i) => i.caseCode)
        .join(','),
    );
    for (const { id } of rows) {
      if (seen.has(id)) repeated += 1;
      seen.add(id);
    }
  }
  const junk = await byStatus(key, 'NOPE');
  check(
    `${key}: các nhóm rời nhau, giá trị lạ bị bỏ qua`,
    repeated === 0 && junk.pagination?.total === all.pagination?.total,
    `${repeated} phiếu trùng`,
  );
}
await checkStatus(
  'payableStatus',
  (i) => [i.paidOutAmount, i.payableAmount],
  (i) => i.cost !== null,
);

// Tình trạng chọn nhiều: tổng phiếu = tổng từng nhóm (các nhóm rời nhau).
const byStatusMulti = async (values) =>
  list(
    `pageSize=1&column_filters=${encodeURIComponent(JSON.stringify({ receivableStatus: values }))}`,
  );
const unpaidN = (await byStatus('receivableStatus', 'UNPAID')).pagination
  ?.total;
const partialN = (await byStatus('receivableStatus', 'PARTIAL')).pagination
  ?.total;
const both = await byStatusMulti(['UNPAID', 'PARTIAL']);
check(
  `receivableStatus=[UNPAID,PARTIAL]: ${both.pagination?.total} = ${unpaidN} + ${partialN}`,
  both.status === 200 && both.pagination?.total === unpaidN + partialN,
);

// Tách phải trả.
const SPLIT = [
  'payablePartsAmount',
  'payableOutsourceAmount',
  'payableCommissionAmount',
  'payableOtherAmount',
];
const costed = await list(
  `pageSize=50&sort=-completedAt&column_operators=${encodeURIComponent(JSON.stringify({ payablePartsAmount: { operator: 'is_not_empty' } }))}`,
);
const fallback = costed.status === 200 && costed.items?.length ? costed : page;
const splitRows = (fallback.items ?? []).filter(
  (i) => i.payablePartsAmount !== null && i.payablePartsAmount !== undefined,
);
check(
  'item có đủ 4 trường tách phải trả',
  (page.items ?? []).every((i) => SPLIT.every((k) => k in i)),
);
check(
  'có phiếu tách được phải trả',
  splitRows.length > 0,
  String(splitRows.length),
);
const badSum = splitRows.filter(
  (i) =>
    !near(
      SPLIT.reduce((a, k) => a + i[k], 0),
      i.payableAmount,
    ),
);
check(
  `4 cột tách cộng = Tổng phải trả (${splitRows.length} phiếu)`,
  badSum.length === 0,
  badSum.map((i) => i.caseCode).join(','),
);
const noSplit = (page.items ?? []).filter(
  (i) => i.cost === null && SPLIT.some((k) => i[k] !== null),
);
check(
  'phiếu chưa có chi phí: 4 cột null',
  noSplit.length === 0,
  noSplit.map((i) => i.caseCode).join(','),
);
let gpBad = [];
for (const i of splitRows.slice(0, 10)) {
  const res = await fetch(`${BASE}/api/v2/cases-garage/${i.id}/gross-profit`, {
    headers: H,
  });
  const body = await res.json();
  const gp = body.data ?? body;
  const b = gp?.costBreakdown;
  const ok =
    b &&
    near(b.parts, i.payablePartsAmount) &&
    near(b.outsource, i.payableOutsourceAmount) &&
    near(b.commission, i.payableCommissionAmount) &&
    near(b.other + b.unreconciled, i.payableOtherAmount);
  if (!ok) gpBad.push(`${i.caseCode}:${JSON.stringify(b)}`);
}
check(
  `khớp cơ cấu chi phí của gross-profit (${Math.min(10, splitRows.length)} phiếu)`,
  gpBad.length === 0,
  gpBad.slice(0, 3).join(' | '),
);
{
  const t = Date.now();
  const asked = await list(`pageSize=1&summary_keys=${SPLIT.join(',')}`);
  check(
    `API bỏ qua khóa tổng của 4 cột tách (${Date.now() - t}ms)`,
    asked.status === 200 && SPLIT.every((k) => !asked.summaries?.[k]),
    JSON.stringify(Object.keys(asked.summaries ?? {})),
  );
}
let t0 = Date.now();
const sortedSplit = await list('pageSize=20&sort=-payablePartsAmount');
const sortMs = Date.now() - t0;
const sp = (sortedSplit.items ?? [])
  .map((i) => i.payablePartsAmount)
  .filter((v) => v !== null);
check(
  `sắp -payablePartsAmount giảm dần (${sortMs}ms)`,
  sortedSplit.status === 200 &&
    sp.length > 0 &&
    sp.every((v, k) => k === 0 || sp[k - 1] >= v),
  JSON.stringify(sp.slice(0, 5)),
);
t0 = Date.now();
const filtered = await list(
  `pageSize=20&column_operators=${encodeURIComponent(JSON.stringify({ payableCommissionAmount: { operator: 'gt', value: '0' } }))}`,
);
const filterMs = Date.now() - t0;
check(
  `lọc payableCommissionAmount > 0 (${filterMs}ms, ${filtered.pagination?.total} phiếu)`,
  filtered.status === 200 &&
    (filtered.items ?? []).every((i) => i.payableCommissionAmount > 0),
);
console.log(`thời gian: sắp ${sortMs}ms, lọc ${filterMs}ms`);

await db.end();
console.log(fails ? `\n${fails} FAIL` : '\nALL PASS');
process.exit(fails ? 1 : 0);
