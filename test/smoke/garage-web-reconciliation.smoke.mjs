// Smoke phiên đối soát phiếu dịch vụ trên web (KINDU-7013): mở theo kỳ, lưu nháp, khóa version, quyền chủ phiên, làm
// mới, kiểm tra khi nháp trống. Chỉ ghi nháp của tài khoản thử, xóa ô đã điền ở cuối; không tạo phiếu thu chi.
// Luồng ghi tiền và hoàn tác: E2E `garage-web-reconciliation` ở erp-web.
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_PASSWORD. Chỉ chạy trên DB dev/demo.
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD) {
  console.error('Cần E2E_PASSWORD.');
  process.exit(2);
}
const RECON = '/api/v2/cashflow-garage/reconciliation/web-sessions';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` :: ${detail}`}`);
};

async function clientOf(email) {
  const login = await fetch(`${BASE}/api/v2/auth-sessions/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (!login.ok) throw new Error(`login ${email} -> ${login.status}`);
  const token = (await login.json()).data?.accessToken;
  return async (method, path, body) => {
    const r = await fetch(`${BASE}${RECON}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: body && JSON.stringify(body),
    });
    const json = await r.json().catch(() => null);
    return { status: r.status, d: json?.data ?? json };
  };
}

const mine = await clientOf('ai-test-admin@example.com');
const other = await clientOf('ai-test-tao@example.com');
const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
}).format(new Date());
// Lấy từ đầu tháng trước: ngày đầu tháng có thể chưa có phiếu nào.
const [year, month] = today.split('-').map(Number);
const from = new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10);
const scope = { dateFrom: from, dateTo: today };

const first = await mine('POST', '', scope);
const view = first.d;
check(
  'Mở theo kỳ: sáu sheet, mỗi hàng Đối soát có khóa',
  first.status < 300 &&
    view.sheets.map((s) => s.key).join() === 'work,info,cash,out,in,bank' &&
    view.rowIds.length === view.sheets[0].rows.length,
  JSON.stringify(first.d).slice(0, 200),
);
const again = await mine('POST', '', scope);
check('Mở lại cùng kỳ: trả đúng phiên cũ', again.d.id === view.id);
// Mở lại lấy số liệu mới nên version tăng; nháp phải lưu theo version này.
const opened = again.d.version;
check(
  'Kỳ ngược chiều: 400',
  (await mine('POST', '', { dateFrom: today, dateTo: '2020-01-01' })).status ===
    400,
);

const path = `/${view.id}`;
const [target] = again.d.sheets[0].rows;
const rows = [
  {
    id: again.d.rowIds[0],
    caseCode: target.caseCode,
    category: target.category,
    party: target.party ?? '',
    cells: { note: 'smoke đối soát web' },
  },
];
const saved = await mine('PUT', `${path}/draft`, {
  version: opened,
  rows,
});
check(
  'Lưu nháp: version tăng một',
  saved.status < 300 && saved.d.version === opened + 1,
  JSON.stringify(saved.d).slice(0, 200),
);
check(
  'Lưu bằng version cũ: 409',
  (await mine('PUT', `${path}/draft`, { version: opened, rows: [] })).status ===
    409,
);
const { version } = saved.d;
const denied = [
  await other('GET', path),
  await other('PUT', `${path}/draft`, { version, rows: [] }),
  await other('POST', `${path}/preview`, { version }),
].map((r) => r.status);
check(
  'Người khác không đọc, không lưu, không kiểm tra được',
  denied.every((s) => s === 403 || s === 404),
  denied.join(),
);
const fresh = await mine('POST', `${path}/refresh`, {
  version: saved.d.version,
});
check(
  'Làm mới số liệu: giữ ô đã điền',
  fresh.status < 300 &&
    fresh.d.draft.some((r) => r.cells.note === 'smoke đối soát web'),
  JSON.stringify(fresh.d?.draft ?? fresh.d).slice(0, 200),
);
const cleared = await mine('PUT', `${path}/draft`, {
  version: fresh.d.version,
  rows: view.draft,
});
check('Trả nháp về như trước', cleared.status < 300, String(cleared.status));
if (!view.draft.length) {
  check(
    'Kiểm tra khi chưa điền ô nào: 400',
    (await mine('POST', `${path}/preview`, { version: cleared.d.version }))
      .status === 400,
  );
}
console.log(failed ? `FAILED ${failed}` : 'ALL PASS');
process.exit(failed ? 1 : 0);
