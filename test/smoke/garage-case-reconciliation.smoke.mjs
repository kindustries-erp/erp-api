// Smoke đối soát phiếu dịch vụ bằng file Excel: tải file một PDV (sáu sheet mới, hai sheet cũ xuống cuối và khóa) →
// điền ở sheet Đối soát 1 phiếu thu mới 1.000 + 1 hóa đơn smoke → xem trước → áp dụng (tạo phiếu trừ đúng khoản, cấn
// hóa đơn theo khoản) → lịch sử, tải lại file → lô 2: gắn sao kê cho phiếu vừa tạo → hoàn tác lô 2 rồi lô 1.
// G: Mã sao kê sai thành cảnh báo. G4: xóa sheet Đối soát khỏi file mới thì bị chặn (file của bản cũ: xem jest).
// H: lô chờ tự bỏ khi upload lại, bỏ tay, file kết quả sau khi áp một phần.
// I: hàng thiếu dữ liệu ở sheet Đối soát thành lỗi, không ghi.
// Hóa đơn smoke tạo qua API (nháp, chiều Ra) và xóa mềm ở cuối.
// GHI DB và R2: chỉ chạy khi GARAGE_RECON_SMOKE_WRITE=1, trên DB dev/demo, không chạy production.
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_ADMIN_EMAIL (mặc định ai-test-admin), E2E_PASSWORD.
import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD || process.env.GARAGE_RECON_SMOKE_WRITE !== '1') {
  console.error(
    'Cần E2E_PASSWORD và GARAGE_RECON_SMOKE_WRITE=1 (smoke này ghi DB).',
  );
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

async function call(path, { method = 'GET', body, form } = {}) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Idempotency-Key': randomUUID(),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });
  const binary = r.ok && r.headers.get('content-type')?.includes('spreadsheet');
  const data = binary
    ? Buffer.from(await r.arrayBuffer())
    : await r.json().catch(() => null);
  const payload = binary ? data : (data?.data ?? data);
  // Lệnh ghi (apply/revert/discard) trả FlowResult: phần riêng nằm ở `data`, lỗi ở `issues`.
  const flow =
    payload &&
    typeof payload === 'object' &&
    'operation' in payload &&
    'issues' in payload;
  return {
    status: r.status,
    ok: r.ok,
    d: flow ? payload.data : payload,
    issues: flow ? payload.issues : (data?.issues ?? []),
    disposition: r.headers.get('content-disposition') ?? '',
    message: binary ? '' : JSON.stringify(data?.message ?? '').slice(0, 250),
  };
}

const RECON = '/api/v2/cashflow-garage/reconciliation';
const INVOICES = '/api/v2/invoices';
const CASES = '/api/v2/cases-garage';
const MANAGEMENTS = '/api/v2/cashflow-vouchers-management';
const LEDGER = '/api/v2/cashflow-garage/debts/ledger';
const VOUCHERS = '/api/v2/cashflow-garage/vouchers';
const today = new Date().toISOString().slice(0, 10);
const AMOUNT = 1000;

const caseBalance = async (caseId) => {
  const r = await call(
    `${LEDGER}?caseId=${caseId}&direction=RECEIVABLE&pageSize=100`,
  );
  return (r.d?.items ?? []).reduce((s, x) => s + Number(x.balanceAmount), 0);
};

const ledger = await call(
  `${LEDGER}?direction=RECEIVABLE&sort=-balanceAmount&pageSize=50`,
);
/** Dòng sổ quỹ smoke 5.000 đúng chi nhánh của PDV, nhập bằng file để rollback được cả lô. */
const importCashLine = async (branch) => {
  const books = await call(`${MANAGEMENTS}/cash-books`);
  const book = Array.isArray(books.d) ? books.d[0] : null;
  const stamp = Date.now();
  const file = new ExcelJS.Workbook();
  const ws = file.addWorksheet('Sổ quỹ');
  ws.addRow(['STT', 'Ngày GD', 'Thu', 'Chi', 'Số dư', 'Diễn giải']);
  const [y, m, d] = today.split('-');
  ws.addRow([1, `${d}/${m}/${y} 09:15:00`, 5000, 0, 5000, `[SMOKE] ${stamp}`]);
  const f = new FormData();
  f.append('files', new Blob([await file.xlsx.writeBuffer()]), 'smoke.xlsx');
  f.append('cashBookId', book?.id ?? '');
  const r = await call(`${MANAGEMENTS}/import`, { method: 'POST', form: f });
  cashBatchId = r.d?.importBatchId ?? null;
  const rows = await call(
    `${MANAGEMENTS}?importBatchId=${cashBatchId}&sourceType=CASH`,
  );
  const line = rows.d?.items?.[0] ?? null;
  if (line && branch)
    await call(`${MANAGEMENTS}/${line.id}`, {
      method: 'PATCH',
      body: { branchIds: [branch] },
    });
  check('01 nhập dòng sổ quỹ smoke', !!line, `${r.status} ${r.message}`);
  return line;
};
const debt = (ledger.d?.items ?? []).find(
  (x) =>
    x.caseId && x.partyType === 'CUSTOMER' && Number(x.balanceAmount) > 5000,
);
let cashBatchId = null;
let management = null;
if (!debt) {
  console.error(`Không tìm được PDV còn phải thu (${ledger.status}).`);
  process.exit(1);
}
const caseId = debt.caseId;
let createdVoucherId = null;
let batchId = null;
let linkBatchId = null;
let invoiceId = null;
let warnBatchId = null;
let warnVoucherId = null;
let resultBatchId = null;
let resultVoucherId = null;

/** Tiêu đề bỏ hậu tố bắt buộc ` (*)`. */
/** Sheet Đối soát: dòng 1–2 tổng, dòng 3 tiêu đề, dữ liệu từ dòng 4. */
const WORK_HEADER_ROW = 3;
const WORK_FIRST_ROW = 4;
const NEW_SHEETS = [
  'Đối soát',
  'Thông tin phiếu',
  'Thu chi',
  'HĐ đầu ra',
  'HĐ đầu vào',
  'Sao kê',
];
const CATEGORY = 'Thu khách hàng';
const headerOf = (ws, rowNo = 1) =>
  (ws.getRow(rowNo).values ?? []).map((h) =>
    typeof h === 'string' ? h.replace(/\s*\(\*\)$/, '') : h,
  );
const plain = (cell) => cell.value?.result ?? cell.value ?? '';
/** Sheet Đối soát của file vừa tải, kèm cách đọc và điền theo tên cột. */
const workOf = (wb) => {
  const ws = wb.getWorksheet('Đối soát');
  const headers = headerOf(ws, WORK_HEADER_ROW);
  const col = (h) => headers.indexOf(h);
  const at = (n, h) => plain(ws.getRow(n).getCell(col(h)));
  const rows = [];
  for (let n = WORK_FIRST_ROW; n <= ws.rowCount; n++) rows.push(n);
  const own = rows.filter((n) => at(n, 'Mã PDV'));
  const sample = own.find((n) => at(n, 'Hạng mục') === CATEGORY);
  const spare = rows.filter((n) => !at(n, 'Mã PDV'));
  const set = (n, values) => {
    for (const [h, v] of Object.entries(values))
      ws.getRow(n).getCell(col(h)).value = v;
  };
  /** Điền một phiếu mới vào hàng trống ở cuối sheet, cùng hạng mục và đối tượng với hàng mẫu. */
  const addVoucher = (index, amount, extra = {}) => {
    const n = spare[index];
    set(n, {
      'Mã PDV': at(sample, 'Mã PDV'),
      'Hạng mục': CATEGORY,
      'Đối tượng': at(sample, 'Đối tượng'),
      'Ngày (phiếu mới)': new Date(`${today}T05:00:00Z`),
      'Số tiền (phiếu mới)': amount,
      'Phương thức (phiếu mới)': 'Tiền mặt',
      ...extra,
    });
    return n;
  };
  return { ws, headers, col, at, own, sample, spare, set, addVoucher };
};
const upload = (buffer, name) => {
  const f = new FormData();
  f.append('file', new Blob([buffer]), name);
  return call(`${RECON}/preview`, { method: 'POST', form: f });
};
const exportCase = async () => {
  const r = await call(`${RECON}/export`, {
    method: 'POST',
    body: { caseIds: [caseId] },
  });
  const wb = new ExcelJS.Workbook();
  if (r.ok) await wb.xlsx.load(r.d);
  return { r, wb };
};
const outHeaderRow = (ws) => {
  for (let n = 1; n <= 5; n++)
    if (headerOf(ws, n).includes('Mã hóa đơn')) return n;
  return 1;
};
const linkedInvoiceIds = async () => {
  const r = await call(`${CASES}/${caseId}/linked-invoices`);
  const list = Array.isArray(r.d) ? r.d : (r.d?.items ?? []);
  return list.map((x) => x.invoiceId ?? x.invoice?.id ?? x.id);
};

try {
  const info = await call(`${CASES}/${caseId}`);
  management = await importCashLine(info.d?.branchId ?? null);
  // ---------- 0. Hóa đơn smoke (nháp, chiều Ra) ----------
  const serial = 'SMK26';
  const invoiceNo = `00${Date.now() % 10_000_000}`;
  const invoice = await call(INVOICES, {
    method: 'POST',
    body: {
      invoiceNo,
      serialNo: serial,
      invoiceDate: today,
      direction: 'OUT',
      preVatAmount: AMOUNT,
      vatAmount: 0,
      totalAmount: AMOUNT,
    },
  });
  invoiceId = invoice.d?.id ?? null;
  check(
    '00 tạo hóa đơn smoke',
    invoice.ok && !!invoiceId,
    `${invoice.status} ${invoice.message}`,
  );

  // ---------- A. Tải file một PDV ----------
  const { r: exported, wb } = await exportCase();
  check(
    'A1 tải file xlsx, có tên file',
    exported.ok &&
      Buffer.isBuffer(exported.d) &&
      /filename/i.test(exported.disposition),
    `${exported.status} ${exported.message}`,
  );
  const names = wb.worksheets
    .filter((w) => w.state === 'visible')
    .map((w) => w.name);
  check(
    'A2 thứ tự sheet: sáu sheet mới trước, Đối chiếu và Hóa đơn cuối',
    JSON.stringify(names) ===
      JSON.stringify([...NEW_SHEETS, 'Đối chiếu', 'Hóa đơn']),
    JSON.stringify(names),
  );
  check(
    'A2b hai sheet cũ bị khóa, tên file doi-soat-pdv',
    ['Đối chiếu', 'Hóa đơn'].every(
      (n) => wb.getWorksheet(n).sheetProtection?.sheet === true,
    ) && /doi-soat-pdv/.test(exported.disposition),
    exported.disposition,
  );
  const work = workOf(wb);
  const caseCode = work.sample ? work.at(work.sample, 'Mã PDV') : '';
  check(
    'A3 sheet Đối soát có hàng Thu khách hàng của PDV, Kết luận và Còn lại là công thức, còn hàng trống để điền',
    !!work.sample &&
      work.spare.length >= 200 &&
      ['Kết luận', 'Còn lại', 'Tiền thu chi'].every(
        (h) =>
          typeof work.ws.getRow(work.sample).getCell(work.col(h)).value
            ?.formula === 'string',
      ),
    `sample=${work.sample} spare=${work.spare.length} ${JSON.stringify(work.headers)}`,
  );
  const outSheet = wb.getWorksheet('HĐ đầu ra');
  const outHeaders = headerOf(outSheet, outHeaderRow(outSheet));
  let invoiceCode = '';
  outSheet.eachRow((r) => {
    const code = String(plain(r.getCell(outHeaders.indexOf('Mã hóa đơn'))));
    if (code.includes(serial) && code.includes(invoiceNo.replace(/^0+/, '')))
      invoiceCode = code;
  });
  check(
    'A4 hóa đơn smoke chưa gắn PDV vẫn có trong sheet HĐ đầu ra',
    !!invoiceCode,
    JSON.stringify(outHeaders),
  );

  // ---------- B. Điền 1 phiếu thu + 1 hóa đơn và xem trước ----------
  const newRow = work.addVoucher(0, AMOUNT, {
    'Mã hóa đơn': invoiceCode,
    'Ghi chú': '[SMOKE] đối soát PDV',
  });
  const edited = Buffer.from(await wb.xlsx.writeBuffer());
  const preview = await upload(edited, 'doi-soat-pdv-smoke.xlsx');
  const changes = preview.d?.changes ?? [];
  const creates = changes.filter((c) => c.kind === 'CREATE');
  const invoiceAdds = changes.filter(
    (c) => c.kind === 'LINK_ADD' && c.target === 'INVOICE',
  );
  check(
    'B1 xem trước: 1 phiếu tạo mới + 1 gắn hóa đơn đúng hàng, không thay đổi nào khác, không lỗi',
    preview.ok &&
      changes.length === 2 &&
      creates.length === 1 &&
      creates[0].rowNumber === newRow &&
      invoiceAdds.length === 1 &&
      invoiceAdds[0].invoiceId === invoiceId &&
      !preview.d?.errors?.length,
    `${preview.status} ${preview.message} ${JSON.stringify(preview.d?.errors)} ${JSON.stringify(changes).slice(0, 400)}`,
  );
  const review = preview.d?.review;
  const reviewRows = (review?.groups ?? []).flatMap((g) => g.rows);
  const caseGroup = (review?.groups ?? []).find((g) => g.caseId === caseId);
  check(
    'B2 xem trước có review: nhóm PDV, hàng của sheet Đối soát tạo mới, không lỗi',
    !!caseGroup &&
      review.counts.create === 1 &&
      review.counts.error === 0 &&
      reviewRows.some((r) => r.sheet === 'WORK' && r.status === 'CREATE') &&
      reviewRows.every((r) => Array.isArray(r.messages)),
    JSON.stringify(review?.counts ?? null),
  );
  batchId = preview.d?.batchId;
  const selected = [...creates, ...invoiceAdds].map((c) => c.id);

  // ---------- C. Áp dụng ----------
  const before = await caseBalance(caseId);
  const applied = await call(`${RECON}/${batchId}/apply`, {
    method: 'POST',
    body: { changeIds: selected },
  });
  check(
    'C1 áp dụng: tạo 1 phiếu, gắn 1 hóa đơn',
    applied.ok &&
      applied.d?.applied === 2 &&
      applied.d?.voucherIds?.length === 1,
    `${applied.status} ${applied.message}`,
  );
  check(
    'C1b hóa đơn smoke đã gắn vào PDV',
    (await linkedInvoiceIds()).includes(invoiceId),
  );
  createdVoucherId = applied.d?.voucherIds?.[0] ?? null;
  const after = await caseBalance(caseId);
  check(
    'C2 công nợ phải thu của PDV giảm 1.000',
    before - after === AMOUNT,
    `before=${before} after=${after}`,
  );
  const voucher = createdVoucherId
    ? await call(`${VOUCHERS}/${createdVoucherId}`)
    : { ok: false };
  check(
    'C3 phiếu PAID, nguồn RECONCILIATION',
    voucher.ok &&
      voucher.d?.status === 'PAID' &&
      voucher.d?.source === 'RECONCILIATION',
    `${voucher.status} ${JSON.stringify(voucher.d ?? {}).slice(0, 200)}`,
  );
  const again = await call(`${RECON}/${batchId}/apply`, {
    method: 'POST',
    body: { changeIds: selected },
  });
  check('C4 áp lần 2 bị chặn', !again.ok, `${again.status}`);

  // ---------- D. Lịch sử và file ----------
  const history = await call(`${RECON}/history?caseId=${caseId}&limit=20`);
  const item = (history.d?.items ?? []).find((b) => b.id === batchId);
  check(
    'D1 lịch sử theo PDV có lô APPLIED',
    history.ok && item?.status === 'APPLIED',
    `${history.status} ${history.message}`,
  );
  const file = await call(`${RECON}/${batchId}/file`);
  check(
    'D2 tải lại file đã upload',
    file.ok && Buffer.isBuffer(file.d),
    `${file.status}`,
  );

  // ---------- F. Lô 2: gắn sao kê cho phiếu vừa tạo ----------
  const second = await exportCase();
  const w2 = workOf(second.wb);
  const voucherCode = (await call(`${VOUCHERS}/${createdVoucherId}`)).d
    ?.voucherCode;
  const voucherRow =
    w2.own.find((n) => w2.at(n, 'Mã thu chi') === voucherCode) ?? 0;
  check(
    'F1 file mới có hàng mang mã phiếu vừa tạo, hóa đơn đã cấn nằm cùng hạng mục',
    voucherRow > 0 &&
      w2.at(voucherRow, 'Hạng mục') === CATEGORY &&
      Number(w2.at(voucherRow, 'Tiền thu chi')) === AMOUNT &&
      w2.own.some(
        (n) =>
          w2.at(n, 'Mã hóa đơn') === invoiceCode &&
          Number(w2.at(n, 'Tiền hóa đơn')) === AMOUNT,
      ),
    `row=${voucherRow} code=${voucherCode}`,
  );
  const same = await upload(second.r.d, 'doi-soat-pdv-smoke-same.xlsx');
  check(
    'F1b tải lên file không sửa gì: không có thay đổi, không lỗi',
    same.ok && !same.d?.changes?.length && !same.d?.errors?.length,
    `${same.status} ${same.message} ${JSON.stringify(same.d?.changes).slice(0, 300)} ${JSON.stringify(same.d?.errors)}`,
  );
  if (voucherRow) {
    w2.set(voucherRow, { 'Mã sao kê': management?.voucherCode });
    const p2 = await upload(
      Buffer.from(await second.wb.xlsx.writeBuffer()),
      'doi-soat-pdv-smoke-2.xlsx',
    );
    const links = (p2.d?.changes ?? []).filter(
      (c) => c.kind === 'LINK_ADD' && c.target === 'MANAGEMENT',
    );
    check(
      'F2 xem trước lô 2: đúng 1 gắn sao kê cho phiếu có sẵn',
      p2.ok &&
        links.length === 1 &&
        links[0].voucherId === createdVoucherId &&
        !p2.d?.errors?.length,
      `${p2.status} ${p2.message} ${JSON.stringify(p2.d?.errors)}`,
    );
    linkBatchId = p2.d?.batchId ?? null;
    const a2 = await call(`${RECON}/${linkBatchId}/apply`, {
      method: 'POST',
      body: { changeIds: links.map((c) => c.id) },
    });
    const linkedVoucher = await call(`${VOUCHERS}/${createdVoucherId}`);
    check(
      'F3 áp lô 2: phiếu đã gắn sao kê',
      a2.ok && linkedVoucher.d?.cashflowManagementId === management?.id,
      `${a2.status} ${a2.message}`,
    );
    const r2 = await call(`${RECON}/${linkBatchId}/revert`, {
      method: 'POST',
      body: { dryRun: false },
    });
    const unlinked = await call(`${VOUCHERS}/${createdVoucherId}`);
    check(
      'F4 hoàn tác lô 2: gỡ sao kê, phiếu vẫn PAID',
      r2.ok &&
        unlinked.d?.status === 'PAID' &&
        !unlinked.d?.cashflowManagementId,
      `${r2.status} ${r2.message}`,
    );
    if (r2.ok) linkBatchId = null;
  }

  // ---------- E. Hoàn tác lô 1 ----------
  const dry = await call(`${RECON}/${batchId}/revert`, {
    method: 'POST',
    body: { dryRun: true },
  });
  check(
    'E1 dry-run: phiếu và liên kết hóa đơn hoàn tác được',
    dry.ok && dry.d?.revertable?.length === 2 && !dry.d?.skipped?.length,
    `${dry.status} ${dry.message}`,
  );
  const reverted = await call(`${RECON}/${batchId}/revert`, {
    method: 'POST',
    body: { dryRun: false },
  });
  const restored = await caseBalance(caseId);
  check(
    'E2 hoàn tác: công nợ trở lại',
    reverted.ok && restored === before,
    `${reverted.status} ${reverted.message} before=${before} restored=${restored}`,
  );
  if (reverted.ok) createdVoucherId = null;
  const cancelled = await call(`${VOUCHERS}/${applied.d?.voucherIds?.[0]}`);
  check(
    'E3 phiếu đã hủy',
    cancelled.ok && cancelled.d?.status === 'CANCELLED',
    `${cancelled.status} ${cancelled.d?.status}`,
  );
  check(
    'E4 hóa đơn smoke đã gỡ khỏi PDV',
    !(await linkedInvoiceIds()).includes(invoiceId),
  );

  // ---------- G. Phiếu mới có Mã sao kê không tồn tại: cảnh báo, tạo phiếu không gắn ----------
  const third = await exportCase();
  const w3 = workOf(third.wb);
  const missingCode = `SMOKE-KHONG-CO-${Date.now() % 100000}`;
  const blank3 = w3.addVoucher(0, AMOUNT, {
    'Mã sao kê': missingCode,
    'Ghi chú': '[SMOKE] Mã sao kê sai',
  });
  const p3 = await upload(
    Buffer.from(await third.wb.xlsx.writeBuffer()),
    'doi-soat-pdv-smoke-3.xlsx',
  );
  const warned = (p3.d?.changes ?? []).filter((c) => c.kind === 'CREATE');
  const warnRow = (p3.d?.review?.groups ?? [])
    .flatMap((g) => g.rows)
    .find((r) => r.rowNumber === blank3 && r.sheet === 'WORK');
  check(
    'G1 Mã sao kê không tồn tại: cảnh báo kèm gợi ý, không phải lỗi',
    p3.ok &&
      warned.length === 1 &&
      warned[0].conflict === true &&
      warned[0].warning?.message?.includes('không tồn tại') &&
      warned[0].warning?.hint?.includes('Sổ dòng tiền') &&
      !p3.d?.errors?.length &&
      warnRow?.status === 'WARNING' &&
      warnRow.messages.some((m) => m.level === 'WARNING' && m.hint),
    `${p3.status} ${JSON.stringify(p3.d?.errors)} ${JSON.stringify(warned).slice(0, 300)}`,
  );
  warnBatchId = p3.d?.batchId ?? null;
  if (warned.length === 1) {
    const a3 = await call(`${RECON}/${warnBatchId}/apply`, {
      method: 'POST',
      body: { changeIds: [warned[0].id] },
    });
    warnVoucherId = a3.d?.voucherIds?.[0] ?? null;
    const v3 = warnVoucherId
      ? await call(`${VOUCHERS}/${warnVoucherId}`)
      : { ok: false };
    check(
      'G2 kế toán chọn dòng cảnh báo: tạo phiếu, không gắn dòng tiền',
      a3.ok && v3.ok && v3.d?.status === 'PAID' && !v3.d?.cashflowManagementId,
      `${a3.status} ${a3.message} ${JSON.stringify(v3.d ?? {}).slice(0, 200)}`,
    );
    const r3v = await call(`${RECON}/${warnBatchId}/revert`, {
      method: 'POST',
      body: { dryRun: false },
    });
    check('G3 hoàn tác lô cảnh báo', r3v.ok, `${r3v.status} ${r3v.message}`);
    if (r3v.ok) {
      warnBatchId = null;
      warnVoucherId = null;
    }
  }
  const noWork = await exportCase();
  noWork.wb.removeWorksheet(noWork.wb.getWorksheet('Đối soát').id);
  const p4 = await upload(
    Buffer.from(await noWork.wb.xlsx.writeBuffer()),
    'doi-soat-pdv-smoke-4.xlsx',
  );
  check(
    'G4 file mới bị xóa sheet Đối soát: chặn, nhắc tải lại file',
    p4.status === 400 && /tải lại file/.test(p4.message),
    `${p4.status} ${p4.message}`,
  );
  // ---------- H. Lô chờ tự bỏ, bỏ tay, file kết quả sau khi áp một phần ----------
  const fourth = await exportCase();
  const w4 = workOf(fourth.wb);
  const blank4 = w4.addVoucher(0, AMOUNT, { 'Ghi chú': '[SMOKE] H áp' });
  const spare4 = w4.addVoucher(1, 500, { 'Ghi chú': '[SMOKE] H bỏ qua' });
  const buf4 = Buffer.from(await fourth.wb.xlsx.writeBuffer());
  const historyOf = async (id) => {
    const h = await call(`${RECON}/history?page=1&limit=50&caseId=${caseId}`);
    return (h.d?.items ?? []).find((x) => x.id === id);
  };
  const pA = await upload(buf4, 'doi-soat-pdv-smoke-4a.xlsx');
  const pB = await upload(buf4, 'doi-soat-pdv-smoke-4b.xlsx');
  const histA = await historyOf(pA.d?.batchId);
  check(
    'H1 upload lại cùng file xuất: lô chờ trước thành DISCARDED',
    blank4 > 0 &&
      spare4 > 0 &&
      pA.ok &&
      pB.ok &&
      (pA.d?.changes ?? []).filter((c) => c.kind === 'CREATE').length === 2 &&
      histA?.status === 'DISCARDED',
    `blank=${blank4} spare=${spare4} ${pA.status} ${pB.status} ${JSON.stringify(histA ?? {})} ${JSON.stringify(pA.d?.errors ?? [])}`,
  );
  const dB = await call(`${RECON}/${pB.d?.batchId}/discard`, {
    method: 'POST',
  });
  const dB2 = await call(`${RECON}/${pB.d?.batchId}/discard`, {
    method: 'POST',
  });
  const aB = await call(`${RECON}/${pB.d?.batchId}/apply`, {
    method: 'POST',
    body: { changeIds: [(pB.d?.changes ?? [])[0]?.id ?? 'x'] },
  });
  check(
    'H2 bỏ lô chờ: DISCARDED; bỏ lại hoặc áp lô đã bỏ thì 409',
    dB.ok &&
      dB.d?.status === 'DISCARDED' &&
      dB2.status === 409 &&
      aB.status === 409,
    `${dB.status} ${dB2.status} ${aB.status} ${aB.message}`,
  );
  const pC = await upload(buf4, 'doi-soat-pdv-smoke-4c.xlsx');
  const pick = (pC.d?.changes ?? []).find(
    (c) => c.kind === 'CREATE' && c.rowNumber === blank4,
  );
  if (pick) {
    const aC = await call(`${RECON}/${pC.d.batchId}/apply`, {
      method: 'POST',
      body: { changeIds: [pick.id] },
    });
    if (aC.ok) {
      resultBatchId = pC.d.batchId;
      resultVoucherId = aC.d?.voucherIds?.[0] ?? null;
    }
  }
  const histC = await historyOf(pC.d?.batchId);
  check(
    'H3 áp 1/2 dòng: lịch sử appliedCount 1/2, có file kết quả',
    !!resultBatchId &&
      histC?.status === 'APPLIED' &&
      histC.appliedCount === 1 &&
      histC.changeCount === 2 &&
      histC.hasResultFile === true,
    JSON.stringify(histC ?? {}),
  );
  const resultCell = async () => {
    const f = await call(`${RECON}/${pC.d?.batchId}/file?variant=result`);
    const wb5 = new ExcelJS.Workbook();
    if (f.ok && Buffer.isBuffer(f.d)) await wb5.xlsx.load(f.d);
    const ws5 = wb5.getWorksheet('Đối soát');
    const hdr5 = ws5 ? ws5.getRow(WORK_HEADER_ROW).values : [];
    const col5 = (hdr5 ?? []).indexOf('Kết quả');
    const at = (n) =>
      ws5 && col5 > 0 ? ws5.getRow(n).getCell(col5).value : null;
    return { f, col5, applied: at(blank4), skipped: at(spare4) };
  };
  const res1 = await resultCell();
  check(
    'H4 file kết quả: cột Kết quả, dòng áp "Đã áp dụng", dòng không chọn "Bỏ qua"',
    res1.f.ok &&
      /ket-qua/.test(res1.f.disposition) &&
      res1.col5 > 0 &&
      res1.applied === 'Đã áp dụng' &&
      res1.skipped === 'Bỏ qua',
    `${res1.f.status} ${res1.f.message} col=${res1.col5} ${res1.applied} | ${res1.skipped}`,
  );
  if (resultBatchId) {
    const rv = await call(`${RECON}/${resultBatchId}/revert`, {
      method: 'POST',
      body: { dryRun: false },
    });
    const res2 = rv.ok ? await resultCell() : null;
    check(
      'H5 hoàn tác lô; file kết quả vẫn tải được',
      rv.ok && res2?.f.ok && res2.applied === 'Đã áp dụng',
      `${rv.status} ${rv.message} ${res2?.f.status}`,
    );
    if (rv.ok) {
      resultBatchId = null;
      resultVoucherId = null;
    }
  }
  // ---------- I. Hàng điền thiếu ----------
  const fifth = await exportCase();
  const w5 = workOf(fifth.wb);
  const bad = w5.addVoucher(0, AMOUNT, { 'Phương thức (phiếu mới)': null });
  const lonely = w5.spare[1];
  w5.set(lonely, {
    'Mã PDV': caseCode,
    'Hạng mục': CATEGORY,
    'Đối tượng': w5.at(w5.sample, 'Đối tượng'),
    'Mã hóa đơn': 'KHONG-CO-999',
  });
  const pI = await upload(
    Buffer.from(await fifth.wb.xlsx.writeBuffer()),
    'doi-soat-pdv-smoke-5.xlsx',
  );
  const failedRows = (pI.d?.errors ?? []).map((e) => e.rowNumber);
  check(
    'I1 thiếu Phương thức, hóa đơn không tồn tại: báo lỗi đúng hàng kèm gợi ý, không có thay đổi để áp',
    pI.ok &&
      !pI.d?.changes?.length &&
      failedRows.includes(bad) &&
      failedRows.includes(lonely) &&
      pI.d.errors.every((e) => e.sheet === 'WORK' && e.hint),
    `${pI.status} ${pI.message} ${JSON.stringify(pI.d?.errors)}`,
  );
  if (pI.d?.batchId)
    await call(`${RECON}/${pI.d.batchId}/discard`, { method: 'POST' });
} finally {
  if (resultBatchId && resultVoucherId) {
    const r = await call(`${RECON}/${resultBatchId}/revert`, {
      method: 'POST',
      body: { dryRun: false },
    });
    console.log(`CLEANUP hoàn tác lô file kết quả -> ${r.status}`);
    if (!r.ok) {
      const c = await call(`${VOUCHERS}/${resultVoucherId}/cancel`, {
        method: 'POST',
      });
      console.log(`CLEANUP hủy phiếu ${resultVoucherId} -> ${c.status}`);
    }
  }
  if (warnBatchId && warnVoucherId) {
    const r = await call(`${RECON}/${warnBatchId}/revert`, {
      method: 'POST',
      body: { dryRun: false },
    });
    console.log(`CLEANUP hoàn tác lô cảnh báo -> ${r.status}`);
    if (!r.ok) {
      const c = await call(`${VOUCHERS}/${warnVoucherId}/cancel`, {
        method: 'POST',
      });
      console.log(`CLEANUP hủy phiếu ${warnVoucherId} -> ${c.status}`);
    }
  }
  if (linkBatchId) {
    const r = await call(`${RECON}/${linkBatchId}/revert`, {
      method: 'POST',
      body: { dryRun: false },
    });
    console.log(`CLEANUP hoàn tác lô gắn sao kê -> ${r.status}`);
  }
  // Còn phiếu do smoke tạo mà chưa hoàn tác được thì hủy tay để không để lại nợ sai.
  if (createdVoucherId) {
    const r = await call(`${VOUCHERS}/${createdVoucherId}/cancel`, {
      method: 'POST',
    });
    console.log(`CLEANUP hủy phiếu ${createdVoucherId} -> ${r.status}`);
  }
  if (cashBatchId) {
    const r = await call(`${MANAGEMENTS}/batch/${cashBatchId}`, {
      method: 'DELETE',
    });
    console.log(`CLEANUP rollback dòng sổ quỹ smoke -> ${r.status}`);
  }
  if (invoiceId) {
    if ((await linkedInvoiceIds()).includes(invoiceId)) {
      const links = await call(`${CASES}/${caseId}/linked-invoices`);
      const list = Array.isArray(links.d) ? links.d : (links.d?.items ?? []);
      const link = list.find(
        (x) => (x.invoiceId ?? x.invoice?.id) === invoiceId,
      );
      if (link) {
        const r = await call(`${CASES}/${caseId}/linked-invoices/${link.id}`, {
          method: 'DELETE',
        });
        console.log(`CLEANUP gỡ hóa đơn smoke -> ${r.status}`);
      }
    }
    const r = await call(`${INVOICES}/${invoiceId}`, { method: 'DELETE' });
    console.log(`CLEANUP xóa mềm hóa đơn smoke -> ${r.status}`);
  }
}

console.log(failed ? `FAILED ${failed}` : 'ALL PASS');
process.exit(failed ? 1 : 0);
