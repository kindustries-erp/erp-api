// Smoke file đối chiếu cấn trừ: tải → sửa → upload → bỏ lô → áp → file kết quả → hoàn tác. GHI DB và R2: chỉ chạy khi
// NETOFF_SMOKE_WRITE=1, trên DB dev/demo. Cấn 1.000 vào một dòng thu rồi hoàn tác.
// Env: E2E_API_URL, E2E_ADMIN_EMAIL (mặc định ai-test-admin), E2E_PASSWORD.
import ExcelJS from 'exceljs';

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
const auth = { Authorization: `Bearer ${TOKEN}` };

async function call(path, { method = 'GET', body, form } = {}) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...auth,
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
    message: binary ? '' : JSON.stringify(data?.message ?? '').slice(0, 250),
  };
}

const V2 = '/api/v2/netoff-flow-finance';
const RECON = `${V2}/reconciliation`;
const detail = async (id) => (await call(`${V2}/sources/${id}`)).d.source;

async function findCase() {
  const list = await call(
    '/api/v2/cashflow-vouchers-management?transactionType=IN&pageSize=200',
  );
  for (const row of list.d?.items ?? []) {
    if (row.branchIds?.length || row.amount < 5000) continue;
    const d = await call(`${V2}/sources/${row.id}`);
    const s = d.d?.source;
    if (!d.ok || s.blockedReason || s.journalPosted || s.used > 0) continue;
    const found = await call(
      `${V2}/sources/${row.id}/suggestions?search=1&limit=50`,
    );
    const invoice = (found.d?.items ?? []).find((i) => i.remaining >= 5000);
    if (!invoice) continue;
    const full = await call(`/api/v2/cashflow-vouchers-management/${row.id}`);
    return { row: full.d, invoice };
  }
  return null;
}

const found = await findCase();
if (!found) {
  console.error('Không tìm được dòng thu phù hợp để thử.');
  process.exit(1);
}
const { row, invoice } = found;
const day = String(row.transDate).slice(0, 10);
const sourceType = row.sourceType;
const accountId = row.bankAccountId ?? row.cashBookId;
const code = row.voucherCode;
console.log(`Dòng ${code} ngày ${day}, HĐ ${invoice.code}`);

const exported = await call(`${RECON}/export`, {
  method: 'POST',
  body: { sourceType, accountId, dateFrom: day, dateTo: day },
});
check(
  'A tải file',
  exported.ok && Buffer.isBuffer(exported.d),
  `${exported.status} ${exported.message}`,
);

const wb = new ExcelJS.Workbook();
await wb.xlsx.load(exported.d);
const sheet = wb.getWorksheet('Đối chiếu');
const headers = sheet.getRow(1).values;
const column = (name) => headers.indexOf(name);
let target = 0;
sheet.eachRow((r, n) => {
  if (r.getCell(column('Mã dòng tiền')).value === code) target = n;
});
check('A file có dòng cần thử', target > 1);
const lists = wb.getWorksheet('DanhMuc');
let label = '';
lists.getColumn(1).eachCell((c) => {
  if (String(c.value).startsWith(`${invoice.code} · `)) label = String(c.value);
});
check('A dropdown hóa đơn có HĐ cần cấn', !!label, invoice.code);
const cell = (name) => sheet.getRow(target).getCell(column(name));
check(
  'A ô hóa đơn có dropdown theo chiều',
  cell('Hóa đơn').dataValidation?.formulae?.[0]?.includes('hd_thu'),
);
const originalNote = cell('Ghi chú').value ?? '';
cell('Hóa đơn').value = label;
cell('Số tiền cấn trừ').value = 1000;
cell('Ghi chú').value = '[SMOKE] đối chiếu';
const edited = Buffer.from(await wb.xlsx.writeBuffer());

const form = () => {
  const f = new FormData();
  f.append('file', new Blob([edited]), 'doi-chieu-smoke.xlsx');
  return f;
};
const preview = await call(`${RECON}/preview`, {
  method: 'POST',
  form: form(),
});
check('B xem trước', preview.ok, `${preview.status} ${preview.message}`);
const changes = preview.d?.changes ?? [];
check(
  'B có đúng 2 thay đổi, không lỗi',
  changes.length === 2 &&
    preview.d.errors.length === 0 &&
    changes.some((c) => c.kind === 'LINK_ADD' && c.after === '1000.00') &&
    changes.some((c) => c.field === 'note'),
  JSON.stringify(preview.d).slice(0, 400),
);
check('B xem trước không ghi', (await detail(row.id)).used === 0);

const historyItem = async (id) =>
  ((await call(`${RECON}/history?limit=20`)).d?.items ?? []).find(
    (i) => i.id === id,
  );
// Upload lại cùng file xuất: lô chờ trước tự thành Đã bỏ, chỉ lô mới nhất áp được.
const second = await call(`${RECON}/preview`, { method: 'POST', form: form() });
check(
  'F1 upload lại: lô chờ trước thành DISCARDED',
  second.ok && (await historyItem(preview.d.batchId))?.status === 'DISCARDED',
  `${second.status} ${second.message}`,
);
const third = await call(`${RECON}/preview`, { method: 'POST', form: form() });
const discarded = await call(`${RECON}/${third.d?.batchId}/discard`, {
  method: 'POST',
  body: {},
});
const discardTwice = await call(`${RECON}/${third.d?.batchId}/discard`, {
  method: 'POST',
  body: {},
});
const applyDiscarded = await call(`${RECON}/${preview.d.batchId}/apply`, {
  method: 'POST',
  body: { changeIds: changes.map((c) => c.id) },
});
check(
  'F2 bỏ lô tay: DISCARDED; bỏ lại hoặc áp lô đã bỏ thì 409',
  discarded.ok &&
    discarded.d?.status === 'DISCARDED' &&
    discardTwice.status === 409 &&
    applyDiscarded.status === 409,
  `${discarded.status} ${discardTwice.status} ${applyDiscarded.status}`,
);
check('F2 bỏ lô không ghi', (await detail(row.id)).used === 0);
// `second` bị `third` bỏ khi upload; upload lần cuối để có lô chờ áp được.
const latest = await call(`${RECON}/preview`, { method: 'POST', form: form() });
const latestChanges = latest.d?.changes ?? [];

const batchId = latest.d.batchId;
const apply = () =>
  call(`${RECON}/${batchId}/apply`, {
    method: 'POST',
    body: { changeIds: latestChanges.map((c) => c.id) },
  });
const applied = await apply();
check(
  'C áp dụng (FlowResult, không issue)',
  applied.ok && applied.d?.applied === 2 && applied.issues.length === 0,
  `${applied.status} ${applied.message}`,
);
check('C đã cấn 1.000', (await detail(row.id)).used === 1000);
const noteNow = async () =>
  (await call(`/api/v2/cashflow-vouchers-management/${row.id}`)).d.note ?? '';
check('C ghi chú đã đổi', (await noteNow()) === '[SMOKE] đối chiếu');
const twice = await apply();
check('C áp lần hai trả 409', twice.status === 409, String(twice.status));

const history = await call(`${RECON}/history?limit=5`);
check(
  'D lịch sử có lô vừa áp',
  history.ok &&
    history.d.items.some((i) => i.id === batchId && i.status === 'APPLIED'),
  `${history.status} ${history.message}`,
);
const item = await historyItem(batchId);
check(
  'D lịch sử: đã áp 2/2, có file kết quả',
  item?.appliedCount === 2 && item?.changeCount === 2 && item?.hasResultFile,
  JSON.stringify(item ?? null),
);
const result = await call(`${RECON}/${batchId}/file?variant=result`);
let resultLabel = '';
if (result.ok) {
  const rwb = new ExcelJS.Workbook();
  await rwb.xlsx.load(result.d);
  const rs = rwb.getWorksheet('Đối chiếu');
  const col = rs.getRow(1).values.indexOf('Kết quả');
  resultLabel = col > 0 ? String(rs.getRow(target).getCell(col).value) : '';
}
check(
  'D tải file kết quả: *-ket-qua.xlsx, dòng sửa ghi "Đã áp dụng"',
  result.ok && resultLabel === 'Đã áp dụng',
  `${result.status} ${result.message} label=${resultLabel}`,
);
const again = await call(`${RECON}/${batchId}/file`);
check(
  'D tải lại được file đã upload',
  again.ok && again.d.length === edited.length,
  `${again.status} ${again.message}`,
);

const dry = await call(`${RECON}/${batchId}/revert`, {
  method: 'POST',
  body: { dryRun: true },
});
check(
  'E xem trước hoàn tác',
  dry.ok && dry.d.revertable.length === 2 && dry.d.skipped.length === 0,
  `${dry.status} ${dry.message}`,
);
check('E xem trước hoàn tác không ghi', (await detail(row.id)).used === 1000);
const reverted = await call(`${RECON}/${batchId}/revert`, {
  method: 'POST',
  body: {},
});
check('E hoàn tác', reverted.ok, `${reverted.status} ${reverted.message}`);
check('E số cấn về 0', (await detail(row.id)).used === 0);
check('E ghi chú về như cũ', (await noteNow()) === originalNote);

console.log(failed ? `${failed} FAIL` : 'ALL PASS');
console.log(`SOURCE=${row.id} INVOICE=${invoice.invoiceId} BATCH=${batchId}`);
process.exit(failed ? 1 : 0);
