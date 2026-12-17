// Smoke đối chiếu thu chi phiếu dịch vụ bằng file Excel: tải file một PDV → điền 1 phiếu thu 1.000
// → xem trước → áp dụng (tạo phiếu, trừ công nợ) → lịch sử, tải lại file → hoàn tác (hủy phiếu, trả nợ).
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
const debt = (ledger.d?.items ?? []).find(
  (d) => d.caseId && Number(d.balanceAmount) > 5000,
);
if (!debt) {
  console.error(`Không tìm được PDV còn phải thu (${ledger.status}).`);
  process.exit(1);
}
const caseId = debt.caseId;
let createdVoucherId = null;
let batchId = null;

try {
  // ---------- A. Tải file một PDV ----------
  const exported = await call(`${RECON}/export`, {
    method: 'POST',
    body: { caseIds: [caseId] },
  });
  check(
    'A1 tải file xlsx, có tên file',
    exported.ok &&
      Buffer.isBuffer(exported.d) &&
      /filename/i.test(exported.disposition),
    `${exported.status} ${exported.message}`,
  );
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(exported.d);
  const sheet = wb.getWorksheet('Đối chiếu');
  const headers = sheet.getRow(1).values;
  const col = (name) => headers.indexOf(name);
  check(
    'A2 có đủ cột chính',
    ['Mã PDV', 'Mã phiếu', 'Loại', 'Số tiền', 'Phương thức', 'Nội dung'].every(
      (h) => col(h) > 0,
    ),
    JSON.stringify(headers),
  );
  let blank = 0;
  sheet.eachRow((r, n) => {
    if (n === 1 || blank) return;
    const filled = ['Mã phiếu', 'Loại', 'Số tiền'].some(
      (h) => r.getCell(col(h)).value,
    );
    if (r.getCell(col('Mã PDV')).value && !filled) blank = n;
  });
  check('A3 có dòng trống của PDV để điền', blank > 1);

  // ---------- B. Điền 1 phiếu thu và xem trước ----------
  const row = sheet.getRow(blank);
  row.getCell(col('Loại')).value = 'Thu';
  row.getCell(col('Ngày')).value = new Date(`${today}T05:00:00Z`);
  row.getCell(col('Bên trả')).value = 'KH';
  row.getCell(col('Số tiền')).value = AMOUNT;
  row.getCell(col('Phương thức')).value = 'Tiền mặt';
  row.getCell(col('Nội dung')).value = '1. KH thanh toán';
  row.getCell(col('Ghi chú')).value = '[SMOKE] đối chiếu PDV';
  const edited = Buffer.from(await wb.xlsx.writeBuffer());
  const form = () => {
    const f = new FormData();
    f.append('file', new Blob([edited]), 'doi-chieu-pdv-smoke.xlsx');
    return f;
  };
  const preview = await call(`${RECON}/preview`, {
    method: 'POST',
    form: form(),
  });
  const changes = preview.d?.changes ?? [];
  const creates = changes.filter((c) => c.kind === 'CREATE');
  check(
    'B1 xem trước: đúng 1 phiếu tạo mới, không lỗi',
    preview.ok && creates.length === 1 && !preview.d?.errors?.length,
    `${preview.status} ${preview.message} ${JSON.stringify(preview.d?.errors)}`,
  );
  batchId = preview.d?.batchId;

  // ---------- C. Áp dụng ----------
  const before = await caseBalance(caseId);
  const applied = await call(`${RECON}/${batchId}/apply`, {
    method: 'POST',
    body: { changeIds: creates.map((c) => c.id) },
  });
  check(
    'C1 áp dụng tạo 1 phiếu',
    applied.ok && applied.d?.applied === 1,
    `${applied.status} ${applied.message}`,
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
    body: { changeIds: creates.map((c) => c.id) },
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

  // ---------- E. Hoàn tác ----------
  const dry = await call(`${RECON}/${batchId}/revert`, {
    method: 'POST',
    body: { dryRun: true },
  });
  check(
    'E1 dry-run: 1 phiếu hoàn tác được',
    dry.ok && dry.d?.revertable?.length === 1 && !dry.d?.skipped?.length,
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
} finally {
  // Còn phiếu do smoke tạo mà chưa hoàn tác được thì hủy tay để không để lại nợ sai.
  if (createdVoucherId) {
    const r = await call(`${VOUCHERS}/${createdVoucherId}/cancel`, {
      method: 'POST',
    });
    console.log(`CLEANUP hủy phiếu ${createdVoucherId} -> ${r.status}`);
  }
}

console.log(failed ? `FAILED ${failed}` : 'ALL PASS');
process.exit(failed ? 1 : 0);
