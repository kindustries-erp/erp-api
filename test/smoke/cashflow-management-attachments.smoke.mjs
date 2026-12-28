// Smoke tệp đính kèm của dòng sao kê / sổ quỹ (KINDU-6521, 6522): tối đa 3 tệp, xem, xóa, chặn hoàn tác lô có tệp.
// CÓ GHI DB và kho tệp nên cần ATTACH_SMOKE_WRITE=1; chỉ chạy trên dev/demo, KHÔNG staging hay production.
// Tự tạo dòng sổ quỹ bằng một lô import; cuối script xóa tệp và hoàn tác lô.
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_ADMIN_EMAIL (mặc định ai-test-admin), E2E_PASSWORD (bắt buộc).
import { randomUUID } from 'node:crypto';

import ExcelJS from 'exceljs';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD || process.env.ATTACH_SMOKE_WRITE !== '1') {
  console.error('Cần E2E_PASSWORD và ATTACH_SMOKE_WRITE=1 (có ghi DB).');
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

async function call(method, path, body) {
  const isForm = body instanceof FormData;
  const r = await fetch(`${BASE}/api/v2${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Idempotency-Key': randomUUID(),
      ...(isForm ? {} : { 'Content-Type': 'application/json' }),
    },
    body: isForm ? body : body && JSON.stringify(body),
  });
  const data = await r.json().catch(() => null);
  return {
    status: r.status,
    ok: r.ok,
    d: data?.data ?? data,
    text: JSON.stringify(data)?.slice(0, 300),
  };
}

const BASE_PATH = '/cashflow-vouchers-management';
const TAG = `SMOKEATT${Date.now()}`;
const PDF =
  '%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF';

async function importLine() {
  const books = await call('GET', `${BASE_PATH}/cash-books`);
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
  const day = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date());
  ws.addRow([1, `${day} 09:00:00`, 1000, 0, 0, TAG, 'KHACH SMOKE']);
  const form = new FormData();
  form.append('files', new Blob([await wb.xlsx.writeBuffer()]), `${TAG}.xlsx`);
  form.append('cashBookId', books.d?.[0]?.id ?? '');
  return call('POST', `${BASE_PATH}/import`, form);
}

const upload = (id, ...names) => {
  const form = new FormData();
  for (const name of names)
    form.append('files', new Blob([PDF], { type: 'application/pdf' }), name);
  return call('POST', `${BASE_PATH}/${id}/attachments`, form);
};
const list = (id) => call('GET', `${BASE_PATH}/${id}/attachments`);
const itemsOf = (r) => r.d?.items ?? r.d ?? [];
const remove = (id, fileId) =>
  call('DELETE', `${BASE_PATH}/${id}/attachments/${fileId}`);
const revert = (batchId) => call('DELETE', `${BASE_PATH}/batch/${batchId}`);

let batchId;
let lineId;
try {
  const imported = await importLine();
  batchId = imported.d?.importBatchId;
  check('Tạo dòng sổ quỹ thử', imported.d?.count === 1, imported.text);
  const found = await call(
    'GET',
    `${BASE_PATH}?sourceType=CASH&page=1&pageSize=5&search=${TAG}`,
  );
  lineId = itemsOf(found)[0]?.id;
  check('Tìm thấy dòng thử', !!lineId, found.text);

  const three = await upload(lineId, 'a.pdf', 'b.pdf', 'c.pdf');
  const files = itemsOf(await list(lineId));
  check('Tải 3 tệp', three.ok && files.length === 3, three.text);

  const fourth = await upload(lineId, 'd.pdf');
  check(
    'Tệp thứ 4 bị chặn',
    fourth.status === 400 && itemsOf(await list(lineId)).length === 3,
    `${fourth.status} ${fourth.text}`,
  );

  const content = await fetch(
    `${BASE}/api/v2${BASE_PATH}/${lineId}/attachments/${files[0]?.id}/content`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  check(
    'Xem lại đúng nội dung tệp',
    content.ok && (await content.text()) === PDF,
    content.status,
  );
  const anonymous = await fetch(
    `${BASE}/api/v2${BASE_PATH}/${lineId}/attachments`,
  );
  check('Không đăng nhập: 401', anonymous.status === 401, anonymous.status);
  const missing = await list(randomUUID());
  check(
    'Dòng không tồn tại: không trả tệp',
    [403, 404].includes(missing.status),
    missing.text,
  );

  const blocked = await revert(batchId);
  check(
    'Hoàn tác lô có tệp bị chặn',
    blocked.status >= 400 && blocked.status < 500,
    `${blocked.status} ${blocked.text}`,
  );

  for (const file of files) await remove(lineId, file.id);
  check('Xóa hết tệp', itemsOf(await list(lineId)).length === 0);
  const reverted = await revert(batchId);
  check('Xóa tệp xong thì hoàn tác được', reverted.ok, reverted.text);
  if (reverted.ok) batchId = undefined;
} finally {
  if (batchId) {
    if (lineId)
      for (const file of itemsOf(await list(lineId)))
        await remove(lineId, file.id);
    const cleaned = await revert(batchId);
    check(`Dọn lô ${batchId}`, cleaned.ok, cleaned.text);
  }
}

const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} PASS`);
process.exit(failed ? 1 : 0);
