// Smoke chặn chi nhánh của Chấm công trên API đang chạy: tài khoản chỉ có quyền `attendance` ở một chi nhánh
// không đọc, không ghi, không chốt được bảng công chi nhánh khác, kể cả khi header và body khai khác nhau.
// Cấu hình: E2E_API_URL (mặc định suy từ PORT trong .env), E2E_ADMIN_EMAIL, E2E_PASSWORD (BẮT BUỘC),
//   SMOKE_BRANCH_CODE (mặc định ĐT), SMOKE_OTHER_BRANCH_CODE (mặc định PQ), SMOKE_PERIOD (mặc định 2027-01).
// Tạo vai trò và tài khoản tạm; cuối bài xóa vai trò, vô hiệu hóa tài khoản. Lời gọi ghi dùng nhân viên không có thật.
// Chỉ chạy trên staging/dev. KHÔNG chạy trên DB production.
// Chạy: bun run test:smoke:attendance-branch-scope
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD) {
  console.error('Thiếu E2E_PASSWORD.');
  process.exit(2);
}
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const OWN = process.env.SMOKE_BRANCH_CODE ?? 'ĐT';
const OTHER = process.env.SMOKE_OTHER_BRANCH_CODE ?? 'PQ';
const period = process.env.SMOKE_PERIOD ?? '2027-01';
const ATT = '/attendance-management';
const tag = Date.now();
const email = `ai-test-attendance-${tag}@example.com`;
let failed = 0;
const check = (step, pass, detail = '') => {
  if (!pass) failed++;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${step}  ${detail}`);
};

async function call(token, method, path, body, headers = {}) {
  const form = body instanceof FormData;
  const r = await fetch(`${BASE}/api/v2${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(form ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    },
    body: form || body === undefined ? body : JSON.stringify(body),
  });
  const json = await r.json().catch(() => null);
  return { status: r.status, data: json?.data ?? json };
}
const login = async (user) =>
  (
    await call(null, 'POST', '/auth-sessions/login', {
      email: user,
      password: PASSWORD,
    })
  ).data?.accessToken;

const admin = await login(ADMIN);
if (!admin) {
  console.error('Đăng nhập admin thất bại.');
  process.exit(2);
}
let roleId;
let userId;
try {
  const all = await call(admin, 'GET', `${ATT}/overview?period=${period}`);
  const find = (code) =>
    all.data.branches.find((b) => b.branch.code === code)?.branch.id;
  const own = find(OWN);
  const other = find(OTHER);
  if (!own || !other) throw new Error(`Thiếu chi nhánh ${OWN} hoặc ${OTHER}`);

  roleId = (
    await call(admin, 'POST', '/rbac-roles', {
      name: `SMOKE chấm công ${tag}`,
      description: 'Tạo bởi attendance-branch-scope.smoke.mjs',
    })
  ).data?.id;
  userId = (
    await call(admin, 'POST', '/users-management', {
      email,
      password: PASSWORD,
    })
  ).data?.id;
  const saved = await call(
    admin,
    'PATCH',
    `/rbac-roles/${roleId}/permissions`,
    {
      permissions: ['read', 'update', 'approve'].map((action) => ({
        resource: 'attendance',
        action,
        conditions: { branchIds: [own] },
      })),
    },
  );
  const assigned = await call(admin, 'PATCH', `/rbac-roles/${roleId}/users`, {
    userIds: [userId],
  });
  check(
    `S0 tạo tài khoản chỉ có quyền ở ${OWN}`,
    !!roleId && !!userId && saved.status < 300 && assigned.status < 300,
    `${saved.status}/${assigned.status}`,
  );
  const user = await login(email);
  const as = (...args) => call(user, ...args);

  const mine = await as('GET', `${ATT}/overview?period=${period}`);
  const codes = mine.data?.branches?.map((b) => b.branch.code) ?? [];
  check(
    `S1 tổng quan chỉ có ${OWN}`,
    mine.status === 200 && codes.length === 1 && codes[0] === OWN,
    `${mine.status} ${codes}`,
  );
  const grid = await as('GET', `${ATT}/grid?period=${period}&branchId=${own}`);
  check(`S2 đọc được bảng công ${OWN}`, grid.status === 200, grid.status);

  const denied = async (step, ...args) => {
    const r = await as(...args);
    check(step, r.status === 403, r.status);
  };
  const query = `period=${period}&branchId=${other}`;
  const target = { period, branchId: other };
  const cells = {
    ...target,
    cells: [
      { employeeId: '00000000-0000-4000-8000-000000000000', day: 1, code: 'X' },
    ],
  };
  await denied(`D1 đọc lưới ${OTHER}`, 'GET', `${ATT}/grid?${query}`);
  await denied(`D2 tổng quan ${OTHER}`, 'GET', `${ATT}/overview?${query}`);
  await denied(`D3 tải file mẫu ${OTHER}`, 'GET', `${ATT}/template?${query}`);
  await denied(`D4 chấm ô ${OTHER}`, 'PUT', `${ATT}/cells`, cells);
  await denied(
    `D5 header ${OWN}, body ${OTHER}`,
    'PUT',
    `${ATT}/cells`,
    cells,
    { 'x-erp-branch-id': own },
  );
  await denied(
    `D6 header ${OTHER}`,
    'GET',
    `${ATT}/grid?period=${period}`,
    undefined,
    { 'x-erp-branch-id': other },
  );
  await denied(`D7 sửa công chuẩn ${OTHER}`, 'PUT', `${ATT}/standard-days`, {
    ...target,
    standardDays: 26,
  });
  await denied(`D8 chốt ${OTHER}`, 'POST', `${ATT}/lock`, target);
  const form = new FormData();
  form.append('file', new Blob(['x']), 'x.xlsx');
  await denied(
    `D9 nạp Excel ${OTHER}`,
    'POST',
    `${ATT}/import?${query}&dryRun=true`,
    form,
  );
  await denied(
    `D9b nạp Excel: header ${OWN}, query ${OTHER}`,
    'POST',
    `${ATT}/import?${query}&dryRun=true`,
    form,
    { 'x-erp-branch-id': own },
  );
  const sheet = await call(admin, 'GET', `${ATT}/grid?${query}`);
  if (sheet.data?.sheetId)
    await denied(
      `D10 bỏ chốt ${OTHER}`,
      'POST',
      `${ATT}/sheets/${sheet.data.sheetId}/reopen`,
      { reason: 'smoke' },
    );
  else console.log(`SKIP  D10 ${OTHER} chưa có bảng công`);
} catch (error) {
  check('Smoke chạy hết kịch bản', false, error?.message ?? error);
} finally {
  if (roleId) {
    const r = await call(admin, 'DELETE', `/rbac-roles/${roleId}`);
    check('Z1 xóa vai trò tạm', r.status < 300, r.status);
  }
  if (userId) {
    const r = await call(
      admin,
      'POST',
      `/users-management/${userId}/deactivate`,
    );
    check(
      'Z2 vô hiệu hóa tài khoản tạm',
      r.status < 300,
      `${r.status} ${email}`,
    );
  }
}
process.exit(failed ? 1 : 0);
