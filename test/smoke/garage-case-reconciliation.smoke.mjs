// Smoke đối chiếu thu chi phiếu dịch vụ bằng file Excel: tải file một PDV (tiêu đề (*), ghi chú, hàng VD,
// dòng PDV theo cột "Chi tiết trong kỳ", sheet Hóa đơn) → điền 1 phiếu thu 1.000 + 1 hóa đơn smoke → xem trước → áp dụng (tạo phiếu, trừ công nợ,
// gắn hóa đơn) → lịch sử, tải lại file → lô 2: gắn sao kê cho phiếu vừa tạo → hoàn tác lô 2 rồi lô 1.
// Hóa đơn smoke tạo qua API (nháp, chiều Ra) và xóa mềm ở cuối.
// GHI DB và R2: chỉ chạy khi GARAGE_RECON_SMOKE_WRITE=1, trên DB dev/demo, không chạy production.
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_ADMIN_EMAIL (mặc định ai-test-admin), E2E_PASSWORD.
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
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });
  const binary = r.ok && r.headers.get('content-type')?.includes('spreadsheet');
  const data = binary
    ? Buffer.from(await r.arrayBuffer())
    : await r.json().catch(() => null);
  return {
    status: r.status,
    ok: r.ok,
    d: binary ? data : (data?.data ?? data),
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
// Dòng sao kê thu đủ lớn; PDV chọn là PDV còn nợ mà chi nhánh dùng được một dòng trong số này.
const mList = await call(
  `${MANAGEMENTS}?transactionType=IN&sort=-amount&pageSize=200`,
);
const usable = (mList.d?.items ?? []).filter(
  (m) => m.voucherType === 'RECEIPT' && Number(m.amount) >= 1_000_000,
);
const managementFor = (branch) =>
  usable.find((m) => {
    const scoped = [m.branchId, ...(m.branchIds ?? [])].filter(Boolean);
    return !branch || !scoped.length || scoped.includes(branch);
  }) ?? null;
let debt = null;
let management = null;
for (const d of (ledger.d?.items ?? []).filter(
  (x) => x.caseId && Number(x.balanceAmount) > 5000,
)) {
  const info = await call(`/api/v2/cases-garage/${d.caseId}`);
  debt ??= d;
  management = managementFor(info.d?.branchId ?? null);
  if (management) {
    debt = d;
    break;
  }
}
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

/** Sheet Đối chiếu: dòng 1–2 tổng, dòng 3 dải vùng, dòng 4 tiêu đề, dòng 5 ví dụ, dữ liệu từ dòng 6. */
const RECON_HEADER_ROW = 4;
const RECON_FIRST_DATA_ROW = 6;
/** Tiêu đề bỏ hậu tố bắt buộc ` (*)`. */
const headerOf = (ws, rowNo = 1) =>
  (ws.getRow(rowNo).values ?? []).map((h) =>
    typeof h === 'string' ? h.replace(/\s*\(\*\)$/, '') : h,
  );
const noteOf = (cell) =>
  typeof cell.note === 'string'
    ? cell.note
    : (cell.note?.texts ?? []).map((t) => t.text).join('');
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
const linkedInvoiceIds = async () => {
  const r = await call(`${CASES}/${caseId}/linked-invoices`);
  const list = Array.isArray(r.d) ? r.d : (r.d?.items ?? []);
  return list.map((x) => x.invoiceId ?? x.invoice?.id ?? x.id);
};

try {
  // ---------- 0. Hóa đơn smoke (nháp, chiều Ra) ----------
  const serial = 'SMK26';
  const invoiceNo = `00${Date.now() % 10_000_000}`;
  const invoice = await call(INVOICES, {
    method: 'POST',
    body: { invoiceNo, serialNo: serial, invoiceDate: today, direction: 'OUT' },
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
  const sheet = wb.getWorksheet('Đối chiếu');
  const headers = headerOf(sheet, RECON_HEADER_ROW);
  const hdr = sheet.getRow(RECON_HEADER_ROW);
  const col = (name) => headers.indexOf(name);
  check(
    'A1b tiêu đề bắt buộc có (*), ô tiêu đề có ghi chú',
    hdr.getCell(col('Loại')).value === 'Loại (*)' &&
      hdr.getCell(col('Ghi chú')).value === 'Ghi chú' &&
      /Bắt buộc/.test(noteOf(hdr.getCell(col('Số tiền')))),
    JSON.stringify(hdr.values),
  );
  check(
    'A1c hàng 5 là ví dụ (Khóa dòng VD), cố định 4 hàng đầu và 2 cột đầu',
    sheet.getRow(5).getCell(col('Khóa dòng')).value === 'VD' &&
      sheet.views?.[0]?.ySplit === RECON_HEADER_ROW &&
      sheet.views?.[0]?.xSplit === 2,
    JSON.stringify(sheet.views),
  );
  const bandText = JSON.stringify(sheet.getRow(3).values ?? []);
  const revenueTotal = sheet.getRow(1).getCell(col('Tổng Doanh thu')).value;
  check(
    'A1e dòng 1 có SUM, dòng 3 có nhãn VÙNG ĐIỀN và CHỈ XEM, cột điền đứng trước cột xem',
    String(revenueTotal?.formula ?? '').startsWith('SUM(') &&
      bandText.includes('VÙNG ĐIỀN') &&
      bandText.includes('CHỈ XEM') &&
      col('Mã PDV') === 2 &&
      col('Loại') < col('Hóa đơn đã gắn') &&
      col('Mã phiếu') < col('Biển số xe'),
    `${JSON.stringify(revenueTotal)} ${bandText.slice(0, 200)}`,
  );
  const invSheet = wb.getWorksheet('Hóa đơn');
  const invHeaders = invSheet ? headerOf(invSheet) : [];
  const icol = (name) => invHeaders.indexOf(name);
  check(
    'A1d có sheet Hóa đơn đủ cột, hàng 2 ví dụ',
    !!invSheet &&
      ['Mã PDV', 'Chiều', 'Ký hiệu', 'Số HĐ', 'MST người bán'].every(
        (h) => icol(h) > 0,
      ) &&
      invSheet.getRow(2).getCell(icol('Khóa dòng')).value === 'VD',
    JSON.stringify(invHeaders),
  );
  check(
    'A2 có đủ cột chính',
    ['Mã PDV', 'Mã phiếu', 'Loại', 'Số tiền', 'Phương thức', 'Nội dung'].every(
      (h) => col(h) > 0,
    ),
    JSON.stringify(headers),
  );
  const isCaseRow = (r, c = col) =>
    String(r.getCell(c('Khóa dòng')).value ?? '').startsWith('CASE:');
  const caseRow = sheet.getRow(RECON_FIRST_DATA_ROW);
  const revenue = caseRow.getCell(col('Tổng Doanh thu')).value;
  check(
    'A2b hàng 6 là dòng PDV: đủ cột Chi tiết trong kỳ, in đậm, khóa dòng CASE:',
    isCaseRow(caseRow) &&
      [
        'STT',
        'Biển số xe',
        'Tổng Doanh thu',
        'Còn phải thu',
        'Lợi nhuận gộp',
        'Hóa đơn đã gắn',
      ].every((h) => col(h) > 0) &&
      caseRow.getCell(col('Mã PDV')).font?.bold === true &&
      (typeof revenue === 'number' || typeof revenue?.formula === 'string'),
    JSON.stringify(caseRow.values).slice(0, 300),
  );
  let blank = 0;
  let childRows = 0;
  let childOutlined = true;
  sheet.eachRow((r, n) => {
    if (n <= RECON_FIRST_DATA_ROW) return;
    if (!r.getCell(col('Mã PDV')).value) return;
    if (isCaseRow(r)) return;
    childRows++;
    if (r.outlineLevel !== 1) childOutlined = false;
  });
  check(
    'A2c dòng phiếu và dòng trống là cấp 2 dưới dòng PDV',
    childRows > 0 && childOutlined && !caseRow.outlineLevel,
    `children=${childRows} caseOutline=${caseRow.outlineLevel}`,
  );
  sheet.eachRow((r, n) => {
    if (n < RECON_FIRST_DATA_ROW || blank || isCaseRow(r)) return;
    const filled = ['Mã phiếu', 'Loại', 'Số tiền'].some(
      (h) => r.getCell(col(h)).value,
    );
    if (r.getCell(col('Mã PDV')).value && !filled) blank = n;
  });
  check('A3 có dòng trống của PDV để điền', blank > RECON_FIRST_DATA_ROW);

  // ---------- B. Điền 1 phiếu thu + 1 hóa đơn và xem trước ----------
  const row = sheet.getRow(blank);
  row.getCell(col('Loại')).value = 'Thu';
  row.getCell(col('Ngày')).value = new Date(`${today}T05:00:00Z`);
  row.getCell(col('Bên trả')).value = 'KH';
  row.getCell(col('Số tiền')).value = AMOUNT;
  row.getCell(col('Phương thức')).value = 'Tiền mặt';
  row.getCell(col('Nội dung')).value = '1. KH thanh toán';
  row.getCell(col('Ghi chú')).value = '[SMOKE] đối chiếu PDV';
  if (invSheet) {
    let free = 3;
    while (invSheet.getRow(free).getCell(icol('Mã PDV')).value) free++;
    const ir = invSheet.getRow(free);
    ir.getCell(icol('Mã PDV')).value = sheet
      .getRow(blank)
      .getCell(col('Mã PDV')).value;
    ir.getCell(icol('Chiều')).value = 'Ra';
    ir.getCell(icol('Ký hiệu')).value = serial;
    ir.getCell(icol('Số HĐ')).value = invoiceNo.replace(/^0+/, '');
    ir.getCell(icol('Ghi chú')).value = '[SMOKE] gắn hóa đơn';
  }
  const edited = Buffer.from(await wb.xlsx.writeBuffer());
  const preview = await upload(edited, 'doi-chieu-pdv-smoke.xlsx');
  const changes = preview.d?.changes ?? [];
  const creates = changes.filter((c) => c.kind === 'CREATE');
  const invoiceAdds = changes.filter(
    (c) => c.kind === 'LINK_ADD' && c.target === 'INVOICE',
  );
  check(
    'B1 xem trước: 1 phiếu tạo mới + 1 gắn hóa đơn, không lỗi',
    preview.ok &&
      creates.length === 1 &&
      invoiceAdds.length === 1 &&
      invoiceAdds[0].invoiceId === invoiceId &&
      !preview.d?.errors?.length,
    `${preview.status} ${preview.message} ${JSON.stringify(preview.d?.errors)} ${JSON.stringify(changes).slice(0, 300)}`,
  );
  const review = preview.d?.review;
  const reviewRows = (review?.groups ?? []).flatMap((g) => g.rows);
  const caseGroup = (review?.groups ?? []).find((g) => g.caseId === caseId);
  check(
    'B2 xem trước có review: nhóm PDV, dòng tạo mới và dòng gắn hóa đơn, không lỗi',
    !!caseGroup &&
      review.counts.create === 1 &&
      review.counts.error === 0 &&
      reviewRows.some((r) => r.sheet === 'RECON' && r.status === 'CREATE') &&
      reviewRows.some((r) => r.sheet === 'INVOICE' && r.status === 'LINK') &&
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
  // DB không có sao kê thu cùng chi nhánh với PDV còn nợ (vd. erp_demo): bỏ qua, không tạo dữ liệu giả.
  if (!management) {
    console.log(
      `SKIP F gắn sao kê: không có dòng sao kê thu dùng được cho chi nhánh của PDV (usable=${usable.length})`,
    );
  }
  const second = await exportCase();
  const s2 = second.wb.getWorksheet('Đối chiếu');
  const h2 = headerOf(s2, RECON_HEADER_ROW);
  const voucherCode = (await call(`${VOUCHERS}/${createdVoucherId}`)).d
    ?.voucherCode;
  let voucherRow = 0;
  s2.eachRow((r, n) => {
    if (r.getCell(h2.indexOf('Mã phiếu')).value === voucherCode) voucherRow = n;
  });
  check(
    'F1 file mới có dòng phiếu vừa tạo, hóa đơn đã gắn nằm ở sheet Hóa đơn',
    voucherRow > RECON_FIRST_DATA_ROW &&
      JSON.stringify(
        second.wb.getWorksheet('Hóa đơn')?.getSheetValues() ?? [],
      ).includes(serial),
    `row=${voucherRow} code=${voucherCode}`,
  );
  check(
    'F1b dòng PDV liệt kê hóa đơn vừa gắn ở cột Hóa đơn đã gắn',
    String(
      s2.getRow(RECON_FIRST_DATA_ROW).getCell(h2.indexOf('Hóa đơn đã gắn'))
        .value ?? '',
    ).includes(serial),
    String(
      s2.getRow(RECON_FIRST_DATA_ROW).getCell(h2.indexOf('Hóa đơn đã gắn'))
        .value,
    ),
  );
  if (management && voucherRow) {
    s2.getRow(voucherRow).getCell(h2.indexOf('Mã dòng tiền')).value =
      management.voucherCode;
    const p2 = await upload(
      Buffer.from(await second.wb.xlsx.writeBuffer()),
      'doi-chieu-pdv-smoke-2.xlsx',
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
      a2.ok && linkedVoucher.d?.cashflowManagementId === management.id,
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

  // ---------- G. Phiếu mới có Mã dòng tiền không tồn tại: cảnh báo, tạo phiếu không gắn ----------
  const third = await exportCase();
  const s3 = third.wb.getWorksheet('Đối chiếu');
  const h3 = headerOf(s3, RECON_HEADER_ROW);
  const c3 = (h) => h3.indexOf(h);
  let blank3 = 0;
  s3.eachRow((r, n) => {
    if (n < RECON_FIRST_DATA_ROW || blank3) return;
    if (String(r.getCell(c3('Khóa dòng')).value ?? '').startsWith('CASE:'))
      return;
    const filled = ['Mã phiếu', 'Loại', 'Số tiền'].some(
      (h) => r.getCell(c3(h)).value,
    );
    if (r.getCell(c3('Mã PDV')).value && !filled) blank3 = n;
  });
  const missingCode = `SMOKE-KHONG-CO-${Date.now() % 100000}`;
  const r3 = s3.getRow(blank3);
  r3.getCell(c3('Loại')).value = 'Thu';
  r3.getCell(c3('Ngày')).value = new Date(`${today}T05:00:00Z`);
  r3.getCell(c3('Bên trả')).value = 'KH';
  r3.getCell(c3('Số tiền')).value = AMOUNT;
  r3.getCell(c3('Phương thức')).value = 'Tiền mặt';
  r3.getCell(c3('Mã dòng tiền')).value = missingCode;
  r3.getCell(c3('Nội dung')).value = '1. KH thanh toán';
  r3.getCell(c3('Ghi chú')).value = '[SMOKE] Mã dòng tiền sai';
  const p3 = await upload(
    Buffer.from(await third.wb.xlsx.writeBuffer()),
    'doi-chieu-pdv-smoke-3.xlsx',
  );
  const warned = (p3.d?.changes ?? []).filter((c) => c.kind === 'CREATE');
  const warnRow = (p3.d?.review?.groups ?? [])
    .flatMap((g) => g.rows)
    .find((r) => r.rowNumber === blank3 && r.sheet === 'RECON');
  check(
    'G1 Mã dòng tiền không tồn tại: cảnh báo kèm gợi ý, không phải lỗi',
    p3.ok &&
      blank3 > 0 &&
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
} finally {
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
