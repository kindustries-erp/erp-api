// Smoke dòng tiền V2 (`/api/v2/cashflow-vouchers-management`). Mục A (M2): CHỈ ĐỌC.
// Đối chiếu số dòng/tổng với V1 (`/bank-transactions-core`) qua cùng khoảng dữ liệu, lọc đa chi nhánh, chi tiết có link.
// Mục B (M3, chỉ chạy khi CASHFLOW_SMOKE_WRITE=1): GHI DB. Tạo tay -> mirror V1 -> sửa -> hạch toán/gỡ ->
// import sổ quỹ -> khử trùng -> rollback lô -> import mới (file mẫu, kiểm tra trước, lịch sử) -> xuất Excel nền. Dòng tạo tay có ghi chú `[SMOKE]` để dọn sau.
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_ADMIN_EMAIL (mặc định ai-test-admin), E2E_PASSWORD.
import { randomUUID } from 'node:crypto';

import ExcelJS from 'exceljs';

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

const skipped = [];
/** Mục không kiểm được vì DB thiếu dữ liệu: báo riêng, không tính là đạt. */
const skip = (name, reason) => {
  skipped.push(name);
  console.log(`BỎ QUA ${name} :: ${reason}`);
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

// --- A6. Cột hóa đơn: lọc đã/chưa link (link v2 và cấn trừ V1), lọc số hóa đơn
const byStatus = async (value) =>
  call(
    `${V2}?${qs({ pageSize: 20, column_filters: JSON.stringify({ linkStatus: [value] }) })}`,
  );
const linkedRows = await byStatus('LINKED');
const unlinkedRows = await byStatus('UNLINKED');
check(
  'A6 LINKED + UNLINKED = tất cả',
  linkedRows.ok &&
    unlinkedRows.ok &&
    linkedRows.d.pagination.total + unlinkedRows.d.pagination.total === total,
  `${linkedRows.d?.pagination?.total}+${unlinkedRows.d?.pagination?.total} vs ${total} ${linkedRows.message}`,
);
check(
  'A6 dòng LINKED có hóa đơn, UNLINKED rỗng',
  (linkedRows.d?.items ?? []).every((r) => r.invoices?.length > 0) &&
    (unlinkedRows.d?.items ?? []).every((r) => r.invoices?.length === 0),
  JSON.stringify(linkedRows.d?.items?.[0]?.invoices ?? null).slice(0, 200),
);
/** Lọc và column-options theo số hóa đơn; chạy ở A6 (dữ liệu có sẵn) và C2c (dòng vừa link). */
const checkInvoiceNoColumn = async (label, invoiceNo) => {
  const byNo = await call(
    `${V2}?${qs({ pageSize: 20, column_operators: JSON.stringify({ invoiceNo: { operator: 'contains', value: invoiceNo } }) })}`,
  );
  check(
    `${label} lọc số hóa đơn chỉ trả dòng chứa số đó`,
    byNo.ok &&
      byNo.d.items.length > 0 &&
      byNo.d.items.every((r) =>
        r.invoices.some((i) => i.invoiceNo?.includes(invoiceNo)),
      ),
    `${invoiceNo} ${byNo.status} ${byNo.message}`,
  );
  const o = await call(`${V2}/column-options?${qs({ column: 'invoiceNo' })}`);
  check(
    `${label} column-options invoiceNo`,
    o.ok && (o.d?.items ?? []).length > 0,
    `${o.status} ${o.message}`,
  );
};
const statusOptions = await call(
  `${V2}/column-options?${qs({ column: 'linkStatus' })}`,
);
check(
  'A6 column-options linkStatus',
  statusOptions.ok && (statusOptions.d?.items ?? []).length > 0,
  `${statusOptions.status} ${statusOptions.message}`,
);
const invoiceNo = (linkedRows.d?.items ?? [])
  .flatMap((r) => r.invoices ?? [])
  .find((i) => i.invoiceNo)?.invoiceNo;
if (invoiceNo) {
  await checkInvoiceNoColumn('A6', invoiceNo);
} else if (linkedRows.ok && linkedRows.d?.pagination?.total === 0) {
  skip(
    'A6 lọc và column-options số hóa đơn',
    'DB không có dòng tiền nào gắn hóa đơn; chế độ ghi kiểm ở C2c',
  );
} else {
  check('A6 dòng LINKED có số hóa đơn', false, `${linkedRows.status}`);
}

// --- A7. Cột Đối tác lọc/sắp theo tên đang hiện (danh mục, rồi tên chép từ sao kê, rồi tên đối ứng)
const shownPartner = (r) =>
  r.partnerMasterName || r.partnerName || r.correspondentName || '';
const sorted = await call(`${V2}?${qs({ pageSize: 20, sort: 'partnerName' })}`);
check(
  'A7 sort partnerName 200',
  sorted.ok,
  `${sorted.status} ${sorted.message}`,
);
const sample = shownPartner(sorted.d?.items?.find(shownPartner) ?? {});
const byPartner = await call(
  `${V2}?${qs({ pageSize: 20, column_operators: JSON.stringify({ partnerName: { operator: 'contains', value: sample } }) })}`,
);
check(
  'A7 lọc Đối tác chỉ trả dòng hiện tên đó',
  sample &&
    byPartner.ok &&
    byPartner.d.items.length > 0 &&
    byPartner.d.items.every((r) =>
      shownPartner(r).toLowerCase().includes(sample.toLowerCase()),
    ),
  `${byPartner.status} ${byPartner.message} ${byPartner.d?.items?.length}`,
);
const partnerOptions = await call(
  `${V2}/column-options?${qs({ column: 'partnerName' })}`,
);
check(
  'A7 column-options partnerName',
  partnerOptions.ok && (partnerOptions.d?.items ?? []).length > 0,
  `${partnerOptions.status} ${partnerOptions.message}`,
);

if (process.env.CASHFLOW_SMOKE_WRITE === '1') {
  const send = async (method, path, body, extraHeaders = {}) => {
    const isForm = body instanceof FormData;
    const r = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        ...(isForm || body === undefined
          ? {}
          : { 'Content-Type': 'application/json' }),
        ...extraHeaders,
      },
      body: isForm
        ? body
        : body === undefined
          ? undefined
          : JSON.stringify(body),
    });
    const data = await r.json().catch(() => null);
    return {
      status: r.status,
      ok: r.ok,
      d: data?.data ?? data,
      message: JSON.stringify(data?.message ?? '').slice(0, 300),
    };
  };
  const stamp = Date.now();

  // --- B1. Danh mục sổ quỹ kèm số dư theo kỳ (tính từ v2)
  const books = await call(
    `${V2}/cash-books?${qs({ startDate: '2026-01-01' })}`,
  );
  const book = Array.isArray(books.d) ? books.d[0] : undefined;
  check(
    'B1 cash-books có số dư dạng number',
    books.ok && book && typeof book.currentBalance === 'number',
    `${books.status} ${books.message}`,
  );
  const accounts = await call(`${V2}/bank-accounts`);
  check(
    'B1 bank-accounts 200',
    accounts.ok && Array.isArray(accounts.d),
    `${accounts.status}`,
  );

  // --- B2. Tạo tay một dòng thu sổ quỹ (không còn mirror V1)
  const created = await send('POST', `${V2}/manual`, {
    sourceType: 'CASH',
    cashBookId: book?.id,
    transactedAt: new Date().toISOString(),
    direction: 'IN',
    amount: 12345,
    description: `[SMOKE] thu ${stamp}`,
    note: `[SMOKE] ${stamp}`,
  });
  const row = created.d;
  check(
    'B2 tạo tay 201, mã CSH-, phiếu thu PAID',
    created.status === 201 &&
      /^CSH-\d{8}-\d{4}$/.test(row?.voucherCode ?? '') &&
      row?.voucherType === 'RECEIPT' &&
      row?.status === 'PAID',
    `${created.status} ${created.message}`,
  );
  const v1 = await call(
    `/api/v1/bank-transactions-core/transactions/${row?.id}`,
  );
  const v1Row = v1.d?.transaction ?? v1.d;
  check(
    'B2 không còn mirror V1 (V1 trả 404)',
    !v1.ok && !v1Row?.id,
    `${v1.status} ${v1.message}`,
  );

  // --- B3. Sửa nhãn; diễn giải bị khóa (field lạ bị chặn)
  const patched = await send('PATCH', `${V2}/${row?.id}`, {
    note: `[SMOKE] sửa ${stamp}`,
    cashflowClassification: 'OPERATING',
    cashflowPurpose: 'CUSTOMER_PAYMENT',
  });
  check(
    'B3 sửa nhãn 200',
    patched.ok && patched.d?.note === `[SMOKE] sửa ${stamp}`,
    `${patched.status} ${patched.message}`,
  );
  const locked = await send('PATCH', `${V2}/${row?.id}`, {
    description: 'đổi',
  });
  check(
    'B3 không sửa được diễn giải gốc (400)',
    locked.status === 400,
    String(locked.status),
  );
  // Nhóm luôn suy từ mục đích; chỉ chặn mục đích sai chiều thu chi (KINDU-5930/5931).
  const capital = await send('PATCH', `${V2}/${row?.id}`, {
    cashflowPurpose: 'CAPITAL',
  });
  check(
    'B3 góp vốn trên phiếu thu: nhóm tự thành FINANCING',
    capital.ok &&
      capital.d?.cashflowPurpose === 'CAPITAL' &&
      capital.d?.cashflowClassification === 'FINANCING',
    `${capital.status} ${capital.message} ${capital.d?.cashflowClassification}`,
  );
  const wrongDirection = await send('PATCH', `${V2}/${row?.id}`, {
    cashflowPurpose: 'SUPPLIER_PAYMENT',
  });
  check(
    'B3 chặn mục đích sai chiều: trả NCC trên phiếu thu (400)',
    wrongDirection.status === 400,
    `${wrongDirection.status} ${wrongDirection.message}`,
  );
  const restored = await send('PATCH', `${V2}/${row?.id}`, {
    cashflowPurpose: 'CUSTOMER_PAYMENT',
  });
  check(
    'B3 đổi lại khách trả tiền: nhóm về OPERATING',
    restored.ok && restored.d?.cashflowClassification === 'OPERATING',
    `${restored.status} ${restored.message}`,
  );
  const v1After = await call(
    `/api/v1/bank-transactions-core/transactions/${row?.id}`,
  );
  check('B3 V1 không có bản sao dòng V2', !v1After.ok, String(v1After.status));

  // --- B4. Hạch toán / gỡ hạch toán
  const coa = await call(
    `/api/v1/accounting-core/chart-of-accounts?${qs({ pageSize: 50 })}`,
  );
  const coaItems =
    coa.d?.items ?? coa.d?.data ?? (Array.isArray(coa.d) ? coa.d : []);
  const [acc1, acc2] = coaItems.filter((a) => a?.id);
  const unposted = await call(`${V2}/${row?.id}/posting`);
  check(
    'B4 chưa hạch toán: UNPOSTED',
    unposted.d?.postingStatus === 'UNPOSTED',
    `${unposted.status} ${unposted.message}`,
  );
  if (acc1 && acc2) {
    const posted = await send('POST', `${V2}/${row?.id}/post`, {
      lines: [
        { accountId: acc1.id, debit: 12345, credit: 0 },
        { accountId: acc2.id, debit: 0, credit: 12345 },
      ],
    });
    check(
      'B4 hạch toán: PENDING (chờ duyệt) có bút toán',
      posted.ok &&
        posted.d?.postingStatus === 'PENDING' &&
        posted.d?.journalEntryId,
      `${posted.status} ${posted.message} ${JSON.stringify(posted.d).slice(0, 200)}`,
    );
    const unbalanced = await send('POST', `${V2}/${row?.id}/post`, {
      lines: [{ accountId: acc1.id, debit: 1, credit: 0 }],
    });
    check(
      'B4 chặn bút toán lệch (400)',
      unbalanced.status === 400,
      String(unbalanced.status),
    );
    const unpost = await send('POST', `${V2}/${row?.id}/unpost`);
    check(
      'B4 gỡ hạch toán: UNPOSTED',
      unpost.d?.postingStatus === 'UNPOSTED',
      `${unpost.status} ${unpost.message}`,
    );
  } else {
    check(
      'B4 có tài khoản kế toán để thử',
      false,
      `${coa.status} ${coa.message}`,
    );
  }

  // --- B5. Import sổ quỹ 2 dòng -> khử trùng -> rollback lô
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sổ quỹ');
  ws.addRow([
    'STT',
    'Ngày GD',
    'Thu',
    'Chi',
    'Số dư',
    'Diễn giải',
    'Tên đối ứng',
  ]);
  ws.addRow([
    1,
    '09/12/2026 09:15:00',
    50000,
    0,
    50000,
    `[SMOKE] import thu ${stamp}`,
    'KH smoke',
  ]);
  ws.addRow([
    2,
    '09/12/2026 10:30:00',
    0,
    20000,
    30000,
    `[SMOKE] import chi ${stamp}`,
    'NCC smoke',
  ]);
  const xlsx = Buffer.from(await wb.xlsx.writeBuffer());
  const form = () => {
    const f = new FormData();
    f.append('files', new Blob([xlsx]), `so-quy-smoke-${stamp}.xlsx`);
    f.append('cashBookId', book?.id ?? '');
    return f;
  };
  const imported = await send('POST', `${V2}/import`, form());
  check(
    'B5 import 2 dòng mới',
    imported.status === 201 &&
      imported.d?.count === 2 &&
      imported.d?.importBatchId,
    `${imported.status} ${imported.message}`,
  );
  const batchId = imported.d?.importBatchId;
  const again = await send('POST', `${V2}/import`, form());
  check(
    'B5 import lại cùng file: khử trùng (400)',
    again.status === 400,
    `${again.status} ${again.message}`,
  );
  const inBatch = await call(
    `${V2}?${qs({ importBatchId: batchId, sourceType: 'CASH' })}`,
  );
  check(
    'B5 list lọc theo lô = 2',
    inBatch.d?.pagination?.total === 2,
    `${inBatch.status} ${inBatch.d?.pagination?.total}`,
  );
  const rolled = await send('DELETE', `${V2}/batch/${batchId}`);
  check(
    'B5 rollback lô: 2 dòng',
    rolled.ok && rolled.d?.rolledBackCount === 2,
    `${rolled.status} ${rolled.message}`,
  );
  const afterRollback = await call(
    `${V2}?${qs({ importBatchId: batchId, sourceType: 'CASH' })}`,
  );
  check(
    'B5 sau rollback không còn dòng',
    afterRollback.d?.pagination?.total === 0,
    `${afterRollback.d?.pagination?.total}`,
  );
  const rolledTwice = await send('DELETE', `${V2}/batch/${batchId}`);
  check(
    'B5 rollback lần 2: 404',
    rolledTwice.status === 404,
    String(rolledTwice.status),
  );

  // --- B7. Import mới: file mẫu, kiểm tra trước, file chồng nhau, nghi trùng, số dư, lịch sử, hoàn tác
  const bookNow = async () =>
    ((await call(`${V2}/cash-books`)).d ?? []).find((b) => b.id === book?.id);
  const rowTotal = async () =>
    (await call(`${V2}?${qs({ cashBookId: book?.id, pageSize: 1 })}`)).d
      ?.pagination?.total;
  const tpl = await fetch(
    `${BASE}${V2}/import/template?${qs({ cashBookId: book?.id })}`,
    { headers: { Authorization: `Bearer ${TOKEN}` } },
  );
  const tplBytes = Buffer.from(await tpl.arrayBuffer());
  const tplBook = new ExcelJS.Workbook();
  if (tpl.ok) await tplBook.xlsx.load(tplBytes);
  const tplSheet = tplBook.worksheets[0];
  check(
    'B7 file mẫu: 3 sheet, cố định dòng đầu, có ghi chú',
    tplBook.worksheets.length === 3 &&
      tplSheet?.views?.[0]?.state === 'frozen' &&
      !!tplSheet?.getCell(1, 1).note,
    `${tpl.status} ${tplBook.worksheets.map((w) => w.name)}`,
  );
  // Điền đúng file mẫu vừa tải: ngày, tiền vào, tiền ra, số dư, số tham chiếu, diễn giải
  const fill = async (rows) => {
    const w = new ExcelJS.Workbook();
    await w.xlsx.load(tplBytes);
    rows.forEach((r, i) =>
      r.forEach((v, c) => {
        if (v !== null) w.worksheets[0].getCell(i + 2, c + 1).value = v;
      }),
    );
    return Buffer.from(await w.xlsx.writeBuffer());
  };
  const importForm = (buffers, extra = {}) => {
    const f = new FormData();
    buffers.forEach((b, i) =>
      f.append('files', new Blob([b]), `[SMOKE] mẫu ${stamp}-${i + 1}.xlsx`),
    );
    f.append('cashBookId', book?.id ?? '');
    for (const [k, v] of Object.entries(extra)) f.append(k, v);
    return f;
  };
  const line = (n, inAmount, outAmount, balance) => [
    `10/12/2026 0${n}:00:00`,
    inAmount,
    outAmount,
    balance,
    `SMOKE${stamp}-${n}`,
    `[SMOKE] mẫu ${n} ${stamp}`,
  ];
  const [l1, l2, l3] = [
    line(1, 50000, null, 1050000),
    line(2, null, 20000, 1030000),
    line(3, 7000, null, 1037000),
  ];
  const overlap = [await fill([l1, l2]), await fill([l2, l3])];
  const bookBefore = await bookNow();
  const rowsBefore = await rowTotal();
  const preview = await send(
    'POST',
    `${V2}/import/preview`,
    importForm(overlap),
  );
  check(
    'B7 kiểm tra 2 file chồng nhau: 3 mới, 1 trùng, số dư nối tiếp',
    preview.ok &&
      preview.d?.summary?.newCount === 3 &&
      preview.d?.summary?.duplicateCount === 1 &&
      preview.d?.balanceCheck?.breaks?.length === 0 &&
      preview.d?.balanceCheck?.fileClosing === 1037000,
    `${preview.status} ${preview.message} ${JSON.stringify(preview.d?.summary)} ${JSON.stringify(preview.d?.balanceCheck)}`,
  );
  const bookAfterPreview = await bookNow();
  check(
    'B7 kiểm tra không ghi DB',
    (await rowTotal()) === rowsBefore &&
      bookAfterPreview?.currentBalance === bookBefore?.currentBalance &&
      bookAfterPreview?.lastUploadDate === bookBefore?.lastUploadDate,
  );
  const tplImport = await send('POST', `${V2}/import`, importForm(overlap));
  const tplBatch = tplImport.d?.importBatchId;
  check(
    'B7 import: ghi 3 dòng, lưu được file gốc',
    tplImport.status === 201 &&
      tplImport.d?.count === 3 &&
      tplImport.d?.skippedCount === 1 &&
      tplImport.d?.filesStored === true,
    `${tplImport.status} ${tplImport.message} ${JSON.stringify(tplImport.d)}`,
  );
  const bookAfter = await bookNow();
  check(
    'B7 số dư tăng đúng 37.000, lần import cuối đổi',
    Math.abs(bookAfter?.currentBalance - bookBefore?.currentBalance - 37000) <
      0.01 && bookAfter?.lastUploadDate !== bookBefore?.lastUploadDate,
    `${bookBefore?.currentBalance} -> ${bookAfter?.currentBalance}`,
  );
  const replay = await send(
    'POST',
    `${V2}/import/preview`,
    importForm(overlap),
  );
  check(
    'B7 kiểm tra lại file đã import: trùng hết',
    replay.d?.summary?.newCount === 0 &&
      replay.d?.summary?.duplicateCount === 4,
    JSON.stringify(replay.d?.summary),
  );

  // Dòng tạo tay ở B2 (12.345 hôm nay) so với dòng file cùng ngày, cùng số tiền
  const today = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date());
  const twin = [
    await fill([
      [
        `${today} 00:00:01`,
        12345,
        null,
        null,
        `SMOKE${stamp}-T`,
        `[SMOKE] trùng tay ${stamp}`,
      ],
    ]),
  ];
  const suspect = await send('POST', `${V2}/import/preview`, importForm(twin));
  const suspectRow = suspect.d?.rows?.[0];
  check(
    'B7 nhập tay rồi import: nghi trùng, chỉ ra phiếu tay',
    suspectRow?.status === 'SUSPECT' &&
      suspectRow?.suspectOf?.voucherCode === row?.voucherCode,
    `${suspect.status} ${JSON.stringify(suspectRow)}`,
  );
  const skipped = await send(
    'POST',
    `${V2}/import`,
    importForm(twin, { skipKeys: JSON.stringify([suspectRow?.key]) }),
  );
  check(
    'B7 bỏ qua dòng nghi trùng: không ghi gì (400)',
    skipped.status === 400,
    `${skipped.status} ${skipped.message}`,
  );
  const stale = await send(
    'POST',
    `${V2}/import`,
    importForm(twin, { skipKeys: '["REF_KHONG_CO"]' }),
  );
  check(
    'B7 khóa bỏ qua đã cũ: 409',
    stale.status === 409,
    `${stale.status} ${stale.message}`,
  );
  const broken = [
    await fill([
      l1,
      ['32/12/2026', 1, null, null, null, 'sai ngày'],
      ['10/12/2026', 1, 2, null, null, 'cả thu lẫn chi'],
    ]),
  ];
  const brokenPreview = await send(
    'POST',
    `${V2}/import/preview`,
    importForm(broken),
  );
  const brokenImport = await send('POST', `${V2}/import`, importForm(broken));
  check(
    'B7 file mẫu sai: báo dòng 3, 4 và chặn import',
    JSON.stringify((brokenPreview.d?.issues ?? []).map((i) => i.row)) ===
      '[3,4]' && brokenImport.status === 400,
    `${JSON.stringify(brokenPreview.d?.issues)} ${brokenImport.status}`,
  );

  const history = async () =>
    (
      await call(`${V2}/import/batches?${qs({ cashBookId: book?.id })}`)
    ).d?.items?.find((b) => b.id === tplBatch);
  const logged = await history();
  check(
    'B7 lịch sử: người nhập, số dòng, 2 file',
    logged?.createdCount === 3 &&
      !!logged?.createdByName &&
      logged?.files?.length === 2 &&
      logged?.dateFrom === '2026-12-10',
    JSON.stringify(logged),
  );
  const original = await fetch(
    `${BASE}${V2}/import/batches/${tplBatch}/files/${logged?.files?.[0]?.id}`,
    { headers: { Authorization: `Bearer ${TOKEN}` } },
  );
  const originalBytes = Buffer.from(await original.arrayBuffer());
  check(
    'B7 tải lại đúng file gốc',
    original.ok && overlap.some((b) => b.equals(originalBytes)),
    String(original.status),
  );
  const foreign = await fetch(
    `${BASE}${V2}/import/batches/${batchId}/files/${logged?.files?.[0]?.id}`,
    { headers: { Authorization: `Bearer ${TOKEN}` } },
  );
  check(
    'B7 file của lô khác: 404',
    foreign.status === 404,
    `${foreign.status}`,
  );
  const tplRollback = await send('DELETE', `${V2}/batch/${tplBatch}`);
  const bookRestored = await bookNow();
  check(
    'B7 hoàn tác: số dư và lần import cuối về như cũ, lịch sử ghi người hoàn tác',
    tplRollback.d?.rolledBackCount === 3 &&
      bookRestored?.currentBalance === bookBefore?.currentBalance &&
      bookRestored?.lastUploadDate === bookBefore?.lastUploadDate &&
      !!(await history())?.rolledBackByName,
    `${tplRollback.status} ${bookRestored?.currentBalance}`,
  );

  // --- B8. Khoảng thiếu sao kê: import hở giữa, bù, hoàn tác lô bù
  const bankIds = ((await call(`${V2}/bank-accounts`)).d ?? []).map(
    (b) => b.id,
  );
  const bankGaps = await Promise.all(
    bankIds.map((id) => call(`${V2}/import/gaps?${qs({ bankAccountId: id })}`)),
  );
  check(
    'B8 tài khoản NH đủ sao kê thì không báo thiếu',
    bankGaps.length > 0 && bankGaps.every((g) => g.d?.status === 'COMPLETE'),
    JSON.stringify(bankGaps.map((g) => g.d ?? g.status)),
  );
  const gapOf = async () => {
    const g = await call(`${V2}/import/gaps?${qs({ cashBookId: book?.id })}`);
    return (g.d?.gaps ?? []).find(
      (x) => x.fromDate === '2026-12-03' && x.toDate === '2026-12-05',
    );
  };
  const day = (d, n, inAmount, balance) => [
    `0${d}/12/2026 08:00:00`,
    inAmount,
    null,
    balance,
    `SMOKE${stamp}-G${n}`,
    `[SMOKE] hở ${n} ${stamp}`,
  ];
  const holed = [
    await fill([day(3, 1, 1000, 9001000), day(5, 3, 300, 9001320)]),
  ];
  const patch = [await fill([day(4, 2, 20, 9001020)])];
  const holedPreview = await send(
    'POST',
    `${V2}/import/preview`,
    importForm(holed),
  );
  check(
    'B8 kiểm tra file hở: báo khoảng thiếu trước khi ghi',
    (holedPreview.d?.gapsAfter?.gaps ?? []).some(
      (x) =>
        x.fromDate === '2026-12-03' &&
        x.toDate === '2026-12-05' &&
        x.amount === 20,
    ) && !(await gapOf()),
    JSON.stringify(holedPreview.d?.gapsAfter),
  );
  const holedImport = await send('POST', `${V2}/import`, importForm(holed));
  const found = await gapOf();
  check(
    'B8 sau import: đúng ngày, đúng số tiền thiếu',
    holedImport.d?.count === 2 && found?.amount === 20,
    `${holedImport.status} ${JSON.stringify(found)}`,
  );
  const patchImport = await send('POST', `${V2}/import`, importForm(patch));
  check(
    'B8 import bù thì hết thiếu',
    patchImport.d?.count === 1 && !(await gapOf()),
    `${patchImport.status} ${patchImport.message}`,
  );
  await send('DELETE', `${V2}/batch/${patchImport.d?.importBatchId}`);
  check('B8 hoàn tác lô bù thì báo thiếu lại', (await gapOf())?.amount === 20);
  const gapCleanup = await send(
    'DELETE',
    `${V2}/batch/${holedImport.d?.importBatchId}`,
  );
  check(
    'B8 dọn lô thử',
    gapCleanup.d?.rolledBackCount === 2 && !(await gapOf()),
    `${gapCleanup.status}`,
  );
  const hugeSkip = importForm(patch);
  hugeSkip.append(
    'skipKeys',
    JSON.stringify(
      Array.from({ length: 6000 }, (_, i) => `${i}${'x'.repeat(300)}`),
    ),
  );
  const huge = await send('POST', `${V2}/import`, hugeSkip);
  check(
    'B8 skipKeys dài hơn 1 MB vẫn đọc được (409 vì khóa không có trong file)',
    huge.status === 409,
    `${huge.status} ${huge.message}`,
  );
  const noAccount = await call(`${V2}/import/gaps`);
  check(
    'B8 thiếu tài khoản: 400',
    noAccount.status === 400,
    `${noAccount.status}`,
  );

  // --- B6. Xuất Excel nền theo bộ lọc
  const job = await send('POST', `${V2}/export/excel/background`, {
    sourceType: 'CASH',
    search: `[SMOKE] sửa ${stamp}`,
  });
  check(
    'B6 bắt đầu xuất',
    job.ok && job.d?.jobId,
    `${job.status} ${job.message}`,
  );
  let ready = false;
  for (let i = 0; i < 30 && !ready; i += 1) {
    await new Promise((r) => setTimeout(r, 500));
    const h = await call(`${V2}/export/excel/background/history`);
    ready = (h.d?.items ?? []).some(
      (x) => x.jobId === job.d?.jobId && x.canDownload,
    );
  }
  check('B6 job xong, tải được', ready);
  const file = await fetch(
    `${BASE}${V2}/export/excel/background/${job.d?.jobId}/download`,
    {
      headers: { Authorization: `Bearer ${TOKEN}` },
    },
  );
  const bytes = Buffer.from(await file.arrayBuffer());
  check(
    'B6 file xlsx hợp lệ (PK)',
    file.ok && bytes.subarray(0, 2).toString() === 'PK',
    String(file.status),
  );
  const readBack = new ExcelJS.Workbook();
  await readBack.xlsx.load(bytes);
  const text = JSON.stringify(
    readBack.worksheets.map((w) => w.getSheetValues()),
  );
  check(
    'B6 file chứa dòng vừa tạo',
    text.includes(`[SMOKE] thu ${stamp}`),
    'không thấy dòng smoke trong file',
  );

  // --- C. Link dòng tiền ↔ hóa đơn (link-only, M4): không cấn trừ, gỡ được
  const LINKS = '/api/v2/cashflow-links-flow-finance';
  // Lệnh link trả `FlowResult` (có trường `data` riêng) và bắt buộc khóa.
  const sendLink = (method, path, body, key = randomUUID()) =>
    send(method, `${LINKS}${path}`, body, { 'Idempotency-Key': key });
  const sug = await call(
    `${LINKS}/vouchers/${row?.id}/invoice-suggestions?${qs({ limit: 5 })}`,
  );
  check(
    'C1 gợi ý hóa đơn: list v2',
    sug.ok && Array.isArray(sug.d?.items) && !!sug.d?.pagination,
    `${sug.status} ${sug.message}`,
  );
  const invoices = await call(`/api/v2/invoices?${qs({ pageSize: 5 })}`);
  const invoice =
    sug.d?.items?.[0]?.invoiceId ??
    (invoices.d?.items ?? []).find(
      (i) => ![4, 6].includes(Number(i.taxInvoiceStatus)),
    )?.id;
  const netoffsOf = (d) =>
    (d?.linkedInvoices ?? []).filter((l) => l.kind === 'NET_OFF').length;
  const before = await call(`${V2}/${row?.id}`);
  const linkPathOf = `/vouchers/${row?.id}/invoice-links`;
  const linkBody = { invoiceIds: [invoice], note: `[SMOKE] ${stamp}` };
  const tried = await sendLink('POST', linkPathOf, {
    ...linkBody,
    dryRun: true,
  });
  const untouched = await call(`${V2}/${row?.id}`);
  check(
    'C2 chạy thử trả cặp sẽ link, không ghi',
    tried.status === 201 &&
      tried.d?.linked?.length === 1 &&
      !(untouched.d?.linkedInvoices ?? []).some((l) => l.kind === 'LINK'),
    `${tried.status} ${tried.message}`,
  );
  const noKey = await send('POST', `${LINKS}${linkPathOf}`, linkBody);
  check('C2 thiếu Idempotency-Key: 400', noKey.status === 400, noKey.message);
  const linkKey = randomUUID();
  const linked = await sendLink('POST', linkPathOf, linkBody, linkKey);
  check(
    'C2 link 1 hóa đơn',
    linked.status === 201 && linked.d?.linked?.length === 1,
    `${linked.status} ${linked.message}`,
  );
  const replayed = await sendLink('POST', linkPathOf, linkBody, linkKey);
  check(
    'C2 gửi lại cùng khóa trả kết quả cũ (không thành bỏ qua)',
    replayed.status === 201 && replayed.d?.linked?.length === 1,
    `${replayed.status} ${replayed.message}`,
  );
  const after = await call(`${V2}/${row?.id}`);
  check(
    'C2 chi tiết có link LINK, cấn trừ không đổi',
    (after.d?.linkedInvoices ?? []).some(
      (l) => l.kind === 'LINK' && l.invoiceId === invoice,
    ) && netoffsOf(after.d) === netoffsOf(before.d),
    JSON.stringify(after.d?.linkedInvoices ?? []).slice(0, 200),
  );
  // C2b. Xuất Excel khi dòng đang có link-only: số hóa đơn phải xuất hiện, số tiền cấn trừ vẫn 0.
  // Dùng danh sách cột riêng để fingerprint khác B6 (job trùng fingerprint được tái dùng file cũ).
  const linkedNo = (after.d?.linkedInvoices ?? []).find(
    (l) => l.kind === 'LINK' && l.invoiceId === invoice,
  )?.invoiceNo;
  const linkJob = await send('POST', `${V2}/export/excel/background`, {
    sourceType: 'CASH',
    search: `[SMOKE] sửa ${stamp}`,
    selected_columns: ['stt', 'description', 'netOffAmount', 'invoiceNo'],
  });
  let linkReady = false;
  for (let i = 0; i < 30 && !linkReady; i += 1) {
    await new Promise((r) => setTimeout(r, 500));
    const h = await call(`${V2}/export/excel/background/history`);
    linkReady = (h.d?.items ?? []).some(
      (x) => x.jobId === linkJob.d?.jobId && x.canDownload,
    );
  }
  const linkFile = await fetch(
    `${BASE}${V2}/export/excel/background/${linkJob.d?.jobId}/download`,
    { headers: { Authorization: `Bearer ${TOKEN}` } },
  );
  const linkBook = new ExcelJS.Workbook();
  await linkBook.xlsx.load(Buffer.from(await linkFile.arrayBuffer()));
  const linkText = JSON.stringify(
    linkBook.worksheets.map((w) => w.getSheetValues()),
  );
  check(
    'C2b xuất Excel có số hóa đơn link-only',
    linkReady && !!linkedNo && linkText.includes(String(linkedNo)),
    `ready=${linkReady} invoiceNo=${linkedNo}`,
  );

  // C2c. Dòng vừa link phải lọc được theo số hóa đơn (A6 bỏ qua khi DB chưa có link nào)
  if (linkedNo) await checkInvoiceNoColumn('C2c', String(linkedNo));
  else check('C2c hóa đơn vừa link có số', false, 'thiếu invoiceNo');

  const relinked = await sendLink(
    'POST',
    `/invoices/${invoice}/voucher-links`,
    { voucherIds: [row?.id] },
  );
  check(
    'C3 link lại (chiều HĐ → dòng tiền): bỏ qua, không trùng',
    relinked.status === 201 &&
      relinked.d?.skipped?.length === 1 &&
      relinked.d?.linked?.length === 0,
    `${relinked.status} ${relinked.message}`,
  );
  const badBody = await sendLink('POST', linkPathOf, { invoiceIds: [] });
  check(
    'C4 danh sách rỗng: 400',
    badBody.status === 400,
    String(badBody.status),
  );
  const unlinked = await sendLink('DELETE', `${linkPathOf}/${invoice}`);
  const unlinkedAgain = await sendLink('DELETE', `${linkPathOf}/${invoice}`);
  const gone = await call(`${V2}/${row?.id}`);
  check(
    'C5 gỡ link 200, gỡ lần 2 404, chi tiết hết LINK',
    unlinked.ok &&
      unlinkedAgain.status === 404 &&
      !(gone.d?.linkedInvoices ?? []).some((l) => l.kind === 'LINK'),
    `${unlinked.status}/${unlinkedAgain.status}`,
  );

  // --- D. Gắn phiếu thu garage ↔ dòng tiền (debts-flow-garage), rồi gỡ về trạng thái cũ
  const GARAGE = '/api/v2/cashflow-garage/vouchers';
  const receipts = await call(
    `${GARAGE}?${qs({ voucherType: 'RECEIPT', status: 'PAID', pageSize: 100 })}`,
  );
  const garage = (receipts.d?.items ?? []).find(
    (g) => !g.cashflowManagementId && Number(g.amount) > 0,
  );
  const inflows = await call(
    `${V2}?${qs({ transactionType: 'IN', sourceType: 'BANK', pageSize: 50, sortField: 'amount', sortOrder: 'DESC' })}`,
  );
  let target = null;
  for (const m of inflows.d?.items ?? []) {
    if (Number(m.amount) < Number(garage?.amount ?? Infinity)) continue;
    const det = await call(`${V2}/${m.id}`);
    if (!(det.d?.linkedGarageVouchers ?? []).length) {
      target = m;
      break;
    }
  }
  const outflow = (
    await call(`${V2}?${qs({ transactionType: 'OUT', pageSize: 1 })}`)
  ).d?.items?.[0];
  check(
    'D0 có phiếu thu garage và dòng thu đủ tiền để thử',
    !!garage && !!target && !!outflow,
    `garage=${garage?.id} target=${target?.id}`,
  );
  const linkPath = `${GARAGE}/${garage?.id}/management-link`;
  const sendGarageLink = (method, body, key = randomUUID()) =>
    send(method, linkPath, body, { 'Idempotency-Key': key });
  const gLinked = await sendGarageLink('POST', {
    managementVoucherId: target?.id,
  });
  check(
    'D1 gắn phiếu garage vào dòng tiền',
    gLinked.status === 201 && gLinked.d?.cashflowManagementId === target?.id,
    `${gLinked.status} ${gLinked.message}`,
  );
  const tDetail = await call(`${V2}/${target?.id}`);
  check(
    'D2 chi tiết dòng tiền thấy phiếu garage',
    (tDetail.d?.linkedGarageVouchers ?? []).some((g) => g.id === garage?.id),
    JSON.stringify(tDetail.d?.linkedGarageVouchers ?? []).slice(0, 200),
  );
  const gAgain = await sendGarageLink('POST', {
    managementVoucherId: target?.id,
  });
  const gWrong = await sendGarageLink('POST', {
    managementVoucherId: outflow?.id,
  });
  check(
    'D3 gắn lại idempotent; gắn dòng khác khi đang gắn: chặn',
    gAgain.status === 201 && [400, 409].includes(gWrong.status),
    `${gAgain.status}/${gWrong.status} ${gWrong.message}`,
  );
  const gUnlinked = await sendGarageLink('DELETE');
  const gUnlinkedAgain = await sendGarageLink('DELETE');
  check(
    'D4 gỡ liên kết, gỡ lần 2 404',
    gUnlinked.ok &&
      gUnlinked.d?.cashflowManagementId === null &&
      gUnlinkedAgain.status === 404,
    `${gUnlinked.status}/${gUnlinkedAgain.status}`,
  );
  const gWrongDir = await sendGarageLink('POST', {
    managementVoucherId: outflow?.id,
  });
  check(
    'D5 phiếu thu gắn dòng chi: 400',
    gWrongDir.status === 400,
    `${gWrongDir.status} ${gWrongDir.message}`,
  );

  console.log(
    `\nDòng smoke tạo tay: ${row?.id} (ghi chú [SMOKE] ${stamp}) cần dọn bằng xóa mềm.` +
      `\nPhiếu garage thử gắn/gỡ: ${garage?.id} ↔ ${target?.id}.`,
  );
}

const failed = results.filter((r) => !r).length;
console.log(
  `\n${results.length - failed}/${results.length} PASS` +
    (skipped.length ? `, bỏ qua ${skipped.length}` : ''),
);
process.exit(failed ? 1 : 0);
