// Smoke cấp số phiếu thu chi Garage và dòng ngân hàng, sổ quỹ (KINDU-6477): nhiều lệnh cùng lúc thì mỗi phiếu một số.
//   A. 15 phiếu thu, 15 phiếu chi, 15 dòng ngân hàng, 15 dòng sổ quỹ, mỗi nhóm tạo cùng lúc; hai lệnh cùng gõ một mã
//   B. hai người import cùng ngày vào hai tài khoản ngân hàng
//   C. vừa import vừa nhập tay vào cùng tài khoản, lặp lại để bắt khóa chéo
//   D. nhập tay trong lúc import file 500 dòng, in thời gian chờ
// CÓ GHI DB, chỉ DB dev/demo. Dọn: hủy phiếu thu chi (còn lại ở trạng thái Đã hủy), hoàn tác lô import, xóa mềm đúng
// các dòng nhập tay đã tạo (theo id, API không có lệnh xóa).
// Env: E2E_PASSWORD, SMOKE_DATABASE_URL (DB của đúng API đang chạy), CASHFLOW_VOUCHER_NO_WRITE=1, E2E_API_URL,
// E2E_ADMIN_EMAIL (mặc định ai-test-admin), SMOKE_EXPECT_DB (mặc định erp_demo).
import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import pg from 'pg';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
const DB_URL = process.env.SMOKE_DATABASE_URL;
const EXPECT_DB = process.env.SMOKE_EXPECT_DB ?? 'erp_demo';
/** Nhiều hơn số kết nối DB của API (10), để bắt cả lỗi giữ một kết nối rồi xin thêm làm treo API. */
const AT_ONCE = 15;
const ROUNDS = 5;
if (!PASSWORD || !DB_URL || process.env.CASHFLOW_VOUCHER_NO_WRITE !== '1') {
  console.error(
    'Cần E2E_PASSWORD, SMOKE_DATABASE_URL và CASHFLOW_VOUCHER_NO_WRITE=1 (smoke này ghi DB).',
  );
  process.exit(2);
}

const db = new pg.Client({
  connectionString: DB_URL.replace(/([?&])sslmode=[^&]*&?/, '$1').replace(
    /[?&]$/,
    '',
  ),
  ssl: /sslmode=disable|ssl=false/.test(DB_URL)
    ? false
    : { rejectUnauthorized: false },
});
await db.connect();
const dbName = (await db.query('SELECT current_database() AS db')).rows[0].db;
if (dbName !== EXPECT_DB || /production/i.test(dbName)) {
  console.error(`DB thực tế là ${dbName}, khác ${EXPECT_DB}: dừng.`);
  process.exit(2);
}
console.log(`[DB] ${dbName} · API ${BASE}`);

const tag = String(Date.now()).slice(-8);
const today = new Date().toLocaleDateString('sv-SE', {
  timeZone: 'Asia/Ho_Chi_Minh',
});
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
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
async function api(method, path, body) {
  const isForm = body instanceof FormData;
  const started = Date.now();
  const r = await fetch(`${BASE}/api/v2/${path}`, {
    method,
    signal: AbortSignal.timeout(20_000),
    headers: {
      Authorization: `Bearer ${token}`,
      'Idempotency-Key': randomUUID(),
      ...(isForm ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined || isForm ? body : JSON.stringify(body),
  });
  const json = await r.json().catch(() => null);
  return {
    status: r.status,
    ok: r.ok,
    ms: Date.now() - started,
    data: json?.data ?? json,
    text: JSON.stringify(json?.message ?? json).slice(0, 180),
  };
}

const GARAGE = 'cashflow-garage/vouchers';
const MONEY = 'cashflow-vouchers-management';
const vouchers = [];
const manualIds = [];
const batches = [];

const garage =
  (voucherType, extra = {}) =>
  async () => {
    const r = await api('POST', GARAGE, {
      voucherType,
      amount: 1000,
      transDate: today,
      status: 'PENDING',
      paymentMethod: 'Tiền mặt',
      paymentContent:
        voucherType === 'RECEIPT' ? '1. KH thanh toán' : '13. Khác',
      partnerName: `Smoke ${tag}`,
      note: `[SMOKE] cấp số ${tag}`,
      ...extra,
    });
    if (r.ok) vouchers.push(r.data.id);
    return r;
  };
const manual = (sourceType, account) => async () => {
  const r = await api('POST', `${MONEY}/manual`, {
    sourceType,
    ...account,
    transactedAt: new Date().toISOString(),
    direction: 'IN',
    amount: 1000,
    description: `[SMOKE] cấp số ${tag} ${randomUUID()}`,
  });
  if (r.ok) manualIds.push(r.data.id);
  return r;
};
/** File mẫu của hệ thống, dùng chung cho mọi tài khoản và sổ quỹ. */
let template;
async function importInto(account, rows = 5) {
  const [[key, id]] = Object.entries(account);
  template ??= fetch(
    `${BASE}/api/v2/${MONEY}/import/template?${key}=${encodeURIComponent(id)}`,
    { headers: { Authorization: `Bearer ${token}` } },
  ).then((r) => r.arrayBuffer());
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await template));
  const [y, m, d] = today.split('-');
  for (let i = 0; i < rows; i += 1)
    [
      `${d}/${m}/${y} 09:15:${String(i % 60).padStart(2, '0')}`,
      1000 + i,
      null,
      null,
      randomUUID().slice(0, 18),
      `[SMOKE] import ${tag} ${i}`,
    ].forEach((v, c) => {
      if (v !== null) wb.worksheets[0].getCell(i + 2, c + 1).value = v;
    });
  const form = new FormData();
  form.append(
    'files',
    new Blob([Buffer.from(await wb.xlsx.writeBuffer())]),
    `cap-so-${tag}.xlsx`,
  );
  form.append(key, id);
  const r = await api('POST', `${MONEY}/import`, form);
  if (r.ok) batches.push(r.data.importBatchId);
  return r;
}
const why = (all) => all.find((r) => !r.ok);
const summary = (all) => {
  const bad = why(all);
  return bad
    ? `${all.filter((r) => !r.ok).length}/${all.length} lỗi, ví dụ ${bad.status} ${bad.text}`
    : `lâu nhất ${Math.max(...all.map((r) => r.ms))} ms`;
};

try {
  const books = (await api('GET', `${MONEY}/cash-books`)).data ?? [];
  const banks = (await api('GET', `${MONEY}/bank-accounts`)).data ?? [];
  check('Có 1 sổ quỹ và 2 tài khoản để thử', books.length && banks.length > 1);
  const [bankA, bankB] = banks.map((b) => ({ bankAccountId: b.id }));

  // --- A
  for (const [name, make] of [
    ['Phiếu thu Garage', garage('RECEIPT')],
    ['Phiếu chi Garage', garage('PAYMENT')],
    ['Dòng ngân hàng', manual('BANK', bankA)],
    ['Dòng sổ quỹ', manual('CASH', { cashBookId: books[0]?.id })],
  ]) {
    const all = await Promise.all(Array.from({ length: AT_ONCE }, make));
    const codes = new Set(
      all.filter((r) => r.ok).map((r) => r.data.voucherCode),
    );
    check(
      `${name}: ${AT_ONCE} lệnh cùng lúc, đủ ${AT_ONCE} số`,
      codes.size === AT_ONCE,
      summary(all),
    );
  }
  const typed = garage('RECEIPT', { voucherCode: `SMK-${tag}` });
  const pair = await Promise.all([typed(), typed()]);
  check(
    'Hai lệnh cùng gõ một mã: một được, một báo 400',
    pair
      .map((r) => r.status)
      .sort()
      .join() === '201,400',
    pair.map((r) => r.status).join('/'),
  );

  // --- B
  const two = await Promise.all([importInto(bankA), importInto(bankB)]);
  check('Hai người import cùng ngày đều xong', !why(two), summary(two));

  // --- C
  const mixed = [];
  for (let i = 0; i < ROUNDS; i += 1)
    mixed.push(
      ...(await Promise.all([
        importInto(bankA, 30),
        manual('BANK', bankA)(),
        importInto(bankB, 30),
        manual('BANK', bankB)(),
      ])),
    );
  check(
    `Import lẫn nhập tay cùng tài khoản, ${ROUNDS} vòng: không lệnh nào hỏng`,
    !why(mixed),
    summary(mixed),
  );

  // --- D. Thời gian người nhập tay phải chờ khi có file lớn đang import
  const big = importInto(bankA, 500);
  await new Promise((done) => setTimeout(done, 300));
  const wait = await manual('BANK', bankB)();
  const bigDone = await big;
  check(
    'Nhập tay trong lúc import 500 dòng: cả hai xong',
    bigDone.ok && wait.ok,
    `import ${bigDone.ms} ms, nhập tay ${wait.ms} ms`,
  );
} catch (error) {
  check('Chạy hết kịch bản', false, error?.message ?? String(error));
} finally {
  const undone = [];
  for (const id of vouchers)
    undone.push(await api('POST', `${GARAGE}/${id}/cancel`));
  for (const id of batches)
    undone.push(await api('DELETE', `${MONEY}/batch/${id}`));
  const { rowCount } = await db.query(
    `UPDATE cashflow_vouchers_management SET is_deleted = true, updated_at = now()
      WHERE id = ANY($1::uuid[]) AND description LIKE $2`,
    [manualIds, `[SMOKE] cấp số ${tag}%`],
  );
  check(
    `Dọn ${vouchers.length} phiếu, ${batches.length} lô, ${manualIds.length} dòng nhập tay`,
    !why(undone) && rowCount === manualIds.length,
    why(undone) ? summary(undone) : '',
  );
  await db.end();
}
console.log(failed ? `${failed} FAIL` : 'Tất cả PASS');
process.exit(failed ? 1 : 0);
