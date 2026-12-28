// Smoke Thu dư và Còn phải thu tính riêng khách, bảo hiểm (KINDU-6550): khách trả dư mà bảo hiểm còn nợ thì
// danh sách, bộ lọc, tab Tài chính, công nợ theo khách, file Excel danh sách, Excel báo giá và Excel quyết toán
// (KINDU-6557) cùng một số; hủy phiếu thì về như cũ.
// CÓ GHI DB nên cần COLLECTION_SPLIT_SMOKE_WRITE=1; chỉ chạy trên dev/demo, KHÔNG staging hay production.
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_ADMIN_EMAIL (mặc định ai-test-admin), E2E_PASSWORD (bắt buộc).
import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD || process.env.COLLECTION_SPLIT_SMOKE_WRITE !== '1') {
  console.error(
    'Cần E2E_PASSWORD và COLLECTION_SPLIT_SMOKE_WRITE=1 (có ghi DB).',
  );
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
const token = (await login.json()).data?.accessToken;
const raw = (method, path, body) =>
  fetch(`${BASE}/api/v2${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Idempotency-Key': randomUUID(),
      'Content-Type': 'application/json',
    },
    body: body && JSON.stringify(body),
  });
async function call(method, path, body) {
  const r = await raw(method, path, body);
  const data = await r.json().catch(() => null);
  return {
    ok: r.ok,
    status: r.status,
    d: data?.data ?? data,
    text: JSON.stringify(data)?.slice(0, 300),
  };
}

const CASES = '/cases-garage';
const VOUCHERS = '/cashflow-garage/vouchers';
const OVER = 260_000;
const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
}).format(new Date());
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const near = (a, b) => Math.abs(a - b) <= 1;

const search = async (code, filters) =>
  (
    await call(
      'GET',
      `${CASES}?page=1&pageSize=50&summary_keys=outstandingAmount&search=${encodeURIComponent(code)}` +
        (filters
          ? `&column_filters=${encodeURIComponent(JSON.stringify(filters))}`
          : ''),
    )
  ).d;
const moneyOf = async (c) => {
  const row = (await search(c.caseCode)).items.find((i) => i.id === c.id);
  return {
    paid: row.paidAmount,
    outstanding: row.outstandingAmount,
    over: row.overCollectedAmount,
    customer: row.customerOutstandingAmount,
    insurer: row.insurerOutstandingAmount,
  };
};
const inStatus = async (c, status) =>
  (await search(c.caseCode, { receivableStatus: [status] })).items.some(
    (i) => i.id === c.id,
  );
const customerDebt = async (c) =>
  (await call('GET', `${CASES}/${c.id}/customer-cases?page=1&pageSize=1`)).d
    .extraData.debt.outstanding;

/** Phiếu hoàn thành mà khách và bảo hiểm cùng còn nợ, sổ khớp tổng phiếu. */
async function findCase() {
  for (let page = 1; page <= 8; page += 1) {
    const items =
      (await call('GET', `${CASES}?page=${page}&pageSize=100`)).d?.items ?? [];
    for (const c of items) {
      if (!(c.customerOutstandingAmount > 0 && c.insurerOutstandingAmount > 0))
        continue;
      if (c.excludeFromDebt || c.excludeFromReports) continue;
      const lines = (
        await call('GET', `${VOUCHERS}/case-debt-lines?caseId=${c.id}`)
      ).d;
      const due = lines.filter((l) => l.direction === 'RECEIVABLE');
      const total = due.reduce((sum, l) => sum + l.originalAmount, 0);
      const line = due.find((l) => l.partyType === 'CUSTOMER');
      if (line?.balance > 0 && near(total, c.totalAmountWithTax))
        return { id: c.id, caseCode: c.caseCode, line };
    }
    if (items.length < 100) return null;
  }
  return null;
}

/** Số Còn phải thu và Thu dư của phiếu trong file Excel theo bộ lọc hiện tại. */
async function excelMoney(c) {
  const base = `${CASES}/export/excel/background`;
  const job = await call('POST', base, {
    mode: 'by-current-filter',
    search: c.caseCode,
  });
  const jobId = job.d?.jobId ?? job.d?.id;
  for (let i = 0; i < 30; i += 1) {
    const file = await raw('GET', `${base}/${jobId}/download`);
    if (file.ok) {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await file.arrayBuffer());
      for (const ws of wb.worksheets) {
        const found = readSheet(ws, c.caseCode);
        if (found) return found;
      }
      return null;
    }
    await new Promise((done) => setTimeout(done, 1000));
  }
  return { error: job.text };
}
const textOf = (cell) => String(cell.text ?? '').trim();
function readSheet(ws, code) {
  const cols = {};
  let hit = null;
  ws.eachRow((row) => {
    row.eachCell((cell, col) => {
      const text = textOf(cell).toLowerCase();
      if (/^còn (lại )?phải thu/.test(text)) cols.outstanding ??= col;
      if (/^thu dư/.test(text)) cols.over ??= col;
      if (text === code.toLowerCase()) hit ??= row;
    });
  });
  if (!hit || !cols.outstanding || !cols.over) return null;
  const num = (col) => {
    const { value } = hit.getCell(col);
    return Number(value?.result ?? value ?? 0);
  };
  return { outstanding: num(cols.outstanding), over: num(cols.over) };
}

/** Các dòng Đã TT, Còn phải TT, Thu dư ở bảng chia của Excel báo giá xe bảo hiểm hoặc quyết toán lệnh. */
async function printedPayments(c, kind) {
  const file = await raw('GET', `${CASES}/${c.id}/export/${kind}`);
  if (!file.ok) return { error: file.status };
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const rows = {};
  wb.worksheets[0].eachRow((row) => {
    const label = textOf(row.getCell(1));
    if (!['Đã TT', 'Còn phải TT', 'Thu dư'].includes(label)) return;
    const values = [];
    row.eachCell((cell, col) => {
      if (col > 1 && (!cell.isMerged || cell.master === cell))
        values.push(cell.value);
    });
    rows[label] = values;
  });
  return rows;
}
const nearAll = (a, b) =>
  a?.length === b.length && a.every((v, i) => near(Number(v), b[i]));

let voucherId = null;
try {
  const c = await findCase();
  check('Có phiếu khách và bảo hiểm cùng còn nợ', !!c);
  const before = await moneyOf(c);
  const debtBefore = await customerDebt(c);
  const amount = c.line.balance + OVER;
  const v = await call('POST', VOUCHERS, {
    voucherType: 'RECEIPT',
    status: 'PAID',
    amount,
    transDate: today,
    paymentMethod: 'Tiền mặt',
    paymentContent: '2. Tất toán',
    partnerName: 'E2E smoke thu dư từng bên',
    note: `SMOKECS${Date.now()}`,
    caseSplits: [
      {
        caseId: c.id,
        amount,
        debtLines: [
          {
            partyType: c.line.partyType,
            partyKey: c.line.partyKey,
            amount,
            acceptOver: true,
          },
        ],
      },
    ],
  });
  voucherId = v.d?.id ?? null;
  check('Khách trả dư 260.000: lưu được', v.ok, v.text);

  const after = await moneyOf(c);
  check(
    'Danh sách: Thu dư là phần khách trả dư, Còn phải thu là phần bảo hiểm',
    near(after.over, before.over + OVER) &&
      near(after.outstanding, before.insurer) &&
      near(after.customer, 0) &&
      near(after.insurer, before.insurer) &&
      near(after.paid, before.paid + amount),
    JSON.stringify({ before, after }),
  );
  const [over, partial, full] = await Promise.all(
    ['OVER', 'PARTIAL', 'PAID'].map((s) => inStatus(c, s)),
  );
  check(
    'Bộ lọc tình trạng thu: có ở Thu dư và Thu một phần, không ở Đã thu đủ',
    over && partial && !full,
    JSON.stringify({ over, partial, full }),
  );
  const page = await search(c.caseCode);
  const sum = page.items.reduce((s, i) => s + (i.outstandingAmount ?? 0), 0);
  check(
    'Dòng tổng Còn phải thu bằng tổng các dòng',
    near(page.summaries.outstandingAmount.total, sum),
    JSON.stringify([page.summaries, sum]),
  );
  const fin = (await call('GET', `${CASES}/${c.id}/financial-summary`)).d
    ?.receivable;
  check(
    'Tab Tài chính cùng số với danh sách',
    near(fin?.outstanding, after.outstanding) &&
      near(fin?.overCollected, after.over),
    JSON.stringify(fin),
  );
  const debtAfter = await customerDebt(c);
  check(
    'Công nợ theo khách chỉ giảm đúng phần khách đã nợ',
    near(debtBefore - debtAfter, c.line.balance),
    JSON.stringify([debtBefore, debtAfter, c.line.balance]),
  );
  const excel = await excelMoney(c);
  check(
    'File Excel cùng số với danh sách',
    near(excel?.outstanding, after.outstanding) &&
      near(excel?.over, after.over),
    JSON.stringify(excel),
  );

  const split = (await call('GET', `${CASES}/${c.id}`)).d?.payerCollection;
  check(
    'Chi tiết phiếu trả tiền từng bên theo sổ',
    near(split?.customer.overCollected, after.over) &&
      near(split?.insurer.outstanding, after.insurer) &&
      near(split?.customer.paid + split?.insurer.paid, after.paid),
    JSON.stringify(split),
  );
  for (const [kind, name] of [
    ['repair-quote', 'Excel báo giá'],
    ['insurance-settlement', 'Excel quyết toán'],
  ]) {
    const rows = await printedPayments(c, kind);
    check(
      `${name}: Đã TT, Còn phải TT, Thu dư tách từng bên`,
      nearAll(rows['Đã TT'], [
        0,
        split.customer.paid,
        split.insurer.paid,
        after.paid,
      ]) &&
        nearAll(rows['Còn phải TT'], [
          0,
          0,
          after.insurer,
          after.outstanding,
        ]) &&
        nearAll(rows['Thu dư'], [0, after.over, 0, after.over]),
      JSON.stringify(rows),
    );
  }

  await call('POST', `${VOUCHERS}/${voucherId}/cancel`);
  check(
    'Hủy phiếu: mọi số về như cũ',
    same(await moneyOf(c), before) && (await customerDebt(c)) === debtBefore,
    JSON.stringify([before, await moneyOf(c)]),
  );
  const cleared = await printedPayments(c, 'insurance-settlement');
  check(
    'Hủy phiếu: Excel quyết toán hết dòng Thu dư',
    !!cleared['Đã TT'] && !cleared['Thu dư'],
    JSON.stringify(cleared),
  );
} catch (error) {
  check('Chạy hết kịch bản', false, error?.stack);
} finally {
  if (voucherId) {
    const now = await call('GET', `${VOUCHERS}/${voucherId}`);
    if (now.d?.status !== 'CANCELLED') {
      const x = await call('POST', `${VOUCHERS}/${voucherId}/cancel`);
      check('Dọn phiếu thử', x.ok, x.text);
    }
  }
}
const failed = results.filter((ok) => !ok).length;
console.log(`\nTOTAL ${results.length}, FAILED ${failed}`);
process.exit(failed ? 1 : 0);
