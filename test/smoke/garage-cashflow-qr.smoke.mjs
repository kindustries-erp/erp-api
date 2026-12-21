// Smoke lưu thông tin thanh toán QR của phiếu thu chi garage V2 (`api/v2/cashflow-garage/vouchers`, KINDU-2096, KINDU-4952).
// Chỉ chạy trên staging/dev, KHÔNG production. Env: E2E_API_URL (mặc định suy từ PORT),
// E2E_TAO_EMAIL (mặc định ai-test-admin), E2E_PASSWORD (bắt buộc). Cuối script hủy phiếu đã tạo (V2 không xóa cứng).
import { randomUUID } from 'node:crypto';
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_TAO_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD) {
  console.error('Thiếu E2E_PASSWORD.');
  process.exit(2);
}
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` :: ${detail}`}`);
};

const login = await fetch(`${BASE}/api/v2/auth-sessions/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
});
if (login.status !== 200 && login.status !== 201) {
  console.error(`login -> ${login.status}`);
  process.exit(1);
}
const token = (await login.json()).data?.accessToken;

const V2 = '/api/v2/cashflow-garage/vouchers';

async function api(method, path, body) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': randomUUID(),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try {
    data = await r.json();
  } catch {
    data = null;
  }
  return { status: r.status, d: data?.data ?? data };
}

const QR = {
  qrBankBin: '970418',
  qrBankCode: 'BIDV',
  qrAccountNumber: '1240000123456',
  qrAccountName: 'SMOKE QR',
  qrTransferContent: `SMOKE QR ${Date.now() % 100000}`,
};
const sameQr = (v, exp) =>
  Object.entries(exp).every(([k, val]) => (v?.[k] ?? null) === val);

let id = null;
try {
  // 1. Tạo phiếu thu đã thu kèm thông tin thanh toán: response trả lại đủ field qr*.
  const created = await api('POST', V2, {
    voucherType: 'RECEIPT',
    amount: 1000,
    transDate: new Date().toISOString().slice(0, 10),
    paymentMethod: 'Chuyển khoản',
    paymentContent: '13. Khác',
    note: 'SMOKE garage-cashflow-qr',
    ...QR,
  });
  id = created.d?.id ?? null;
  check(
    'POST tạo phiếu thu có QR -> 201',
    created.status === 201 && Boolean(id),
    `status=${created.status} ${JSON.stringify(created.d)?.slice(0, 200)}`,
  );
  if (!id) throw new Error('Không tạo được phiếu, dừng các bước sau.');
  check(
    'POST response có đủ field qr*',
    sameQr(created.d, QR),
    JSON.stringify(created.d),
  );

  // 2. Cập nhật một phần: field không gửi giữ nguyên, chuỗi rỗng thành null.
  const upd = await api('PATCH', `${V2}/${id}`, {
    qrAccountNumber: '999888777',
    qrTransferContent: '',
  });
  const expUpd = {
    ...QR,
    qrAccountNumber: '999888777',
    qrTransferContent: null,
  };
  check('PATCH cập nhật QR -> 200', upd.status === 200, `status=${upd.status}`);
  check(
    'PATCH giữ field không gửi, rỗng thành null',
    sameQr(upd.d, expUpd),
    JSON.stringify(upd.d),
  );

  // 3. Validate: BIN sai, số TK có ký tự lạ, tài khoản công ty không có -> 400.
  for (const [name, patch] of [
    ['qrBankBin sai', { qrBankBin: '12AB' }],
    ['qrAccountNumber sai', { qrAccountNumber: '12-34 56' }],
    [
      'qrCompanyAccountId không tồn tại',
      { qrCompanyAccountId: '00000000-0000-4000-8000-000000000000' },
    ],
  ]) {
    const bad = await api('PATCH', `${V2}/${id}`, patch);
    check(`PATCH ${name} -> 400`, bad.status === 400, `status=${bad.status}`);
  }

  // 3b. Khoảng trắng hai đầu được cắt trước validate (không 400).
  const padded = await api('PATCH', `${V2}/${id}`, { qrBankBin: ' 970418 ' });
  check(
    'PATCH qrBankBin có khoảng trắng -> 200, lưu đã cắt',
    padded.status === 200 && padded.d?.qrBankBin === '970418',
    `status=${padded.status} ${padded.d?.qrBankBin}`,
  );

  // 4. Đọc lại bằng GET :id: giá trị đã lưu DB.
  const got = await api('GET', `${V2}/${id}`);
  check(
    'GET :id trả QR đã lưu',
    got.status === 200 && sameQr(got.d, expUpd),
    `status=${got.status} ${JSON.stringify(got.d)?.slice(0, 200)}`,
  );

  // 5. Chọn tài khoản công ty V2: server ghi đè ngân hàng, số TK, tên TK theo tài khoản.
  const accounts = await api(
    'GET',
    '/api/v2/cashflow-vouchers-management/bank-accounts',
  );
  const list = Array.isArray(accounts.d) ? accounts.d : [];
  const account = list.find((a) => a.isActive !== false && !a.isDeleted);
  if (!account) {
    console.log('SKIP tài khoản công ty: chưa có tài khoản ngân hàng V2');
  } else {
    const pick = await api('PATCH', `${V2}/${id}`, {
      qrCompanyAccountId: account.id,
      qrAccountNumber: '111',
    });
    check(
      'PATCH chọn tài khoản công ty -> số TK, tên TK theo tài khoản V2',
      pick.status === 200 &&
        pick.d?.qrCompanyAccountId === account.id &&
        pick.d?.qrAccountNumber === account.accountNumber &&
        pick.d?.qrAccountName === account.accountName,
      `status=${pick.status} ${JSON.stringify(pick.d)?.slice(0, 200)}`,
    );
  }

  // 6. Xóa thông tin thanh toán bằng null.
  const clr = await api('PATCH', `${V2}/${id}`, {
    qrCompanyAccountId: null,
    qrBankBin: null,
    qrAccountNumber: null,
  });
  check(
    'PATCH null xóa QR',
    clr.status === 200 &&
      clr.d?.qrCompanyAccountId === null &&
      clr.d?.qrBankBin === null &&
      clr.d?.qrAccountNumber === null,
    `status=${clr.status} ${JSON.stringify(clr.d)}`,
  );
} catch (e) {
  console.log(`DỪNG: ${e.message}`);
} finally {
  if (id) {
    const cancel = await api('POST', `${V2}/${id}/cancel`);
    check(
      'Hủy phiếu smoke (V2 không xóa cứng)',
      cancel.status === 200 || cancel.status === 201,
      `status=${cancel.status}`,
    );
  }
}

const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} PASS`);
process.exit(failed ? 1 : 0);
