// Smoke chặn chi nhánh của Tính lương trên API đang chạy: tài khoản chỉ có quyền `payroll` và `social_insurance` ở một chi nhánh
// không đọc, không ghi, không chốt được bảng lương, hồ sơ lương chi nhánh khác; mức pháp định chỉ được xem, kể cả khi header và body khai khác nhau.
// Cấu hình: E2E_API_URL (mặc định suy từ PORT trong .env), E2E_ADMIN_EMAIL, E2E_PASSWORD (BẮT BUỘC),
//   SMOKE_BRANCH_CODE (mặc định ĐT), SMOKE_OTHER_BRANCH_CODE (mặc định PQ), SMOKE_PERIOD (mặc định 2027-01).
// Tạo vai trò và tài khoản tạm; cuối bài xóa vai trò, vô hiệu hóa tài khoản. Lời gọi ghi dùng nhân viên không có thật.
// Chỉ chạy trên staging/dev. KHÔNG chạy trên DB production.
// Chạy: bun run test:smoke:payroll-branch-scope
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
const PAY = '/payroll-finance';
const BH = '/social-insurance-finance';
const tag = Date.now();
const email = `ai-test-payroll-${tag}@example.com`;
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
  const all = await call(admin, 'GET', `${PAY}/overview?period=${period}`);
  if (all.status !== 200)
    throw new Error(`Tài khoản admin chưa có quyền payroll (${all.status})`);
  const find = (code) =>
    all.data.branches.find((b) => b.branch.code === code)?.branch.id;
  const own = find(OWN);
  const other = find(OTHER);
  if (!own || !other) throw new Error(`Thiếu chi nhánh ${OWN} hoặc ${OTHER}`);

  roleId = (
    await call(admin, 'POST', '/rbac-roles', {
      name: `SMOKE tính lương ${tag}`,
      description: 'Tạo bởi payroll-branch-scope.smoke.mjs',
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
      permissions: [
        ['payroll', 'read'],
        ['payroll', 'update'],
        ['payroll', 'approve'],
        ['social_insurance', 'read'],
        ['social_insurance', 'update'],
      ].map(([resource, action]) => ({
        resource,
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

  const mine = await as('GET', `${PAY}/overview?period=${period}`);
  const codes = mine.data?.branches?.map((b) => b.branch.code) ?? [];
  check(
    `S1 tổng quan chỉ có ${OWN}`,
    mine.status === 200 && codes.length === 1 && codes[0] === OWN,
    `${mine.status} ${codes}`,
  );
  const sheet = await as(
    'GET',
    `${PAY}/sheet?period=${period}&branchId=${own}`,
  );
  check(`S2 đọc được bảng lương ${OWN}`, sheet.status === 200, sheet.status);
  const range = `from=${period}&to=${period}&groupBy=BRANCH`;
  const summary = await as('GET', `${PAY}/summary?${range}`);
  check(
    `S2b tổng hợp không có chi nhánh ngoài ${OWN}`,
    summary.status === 200 && summary.data.rows.every((r) => r.key === own),
    summary.status,
  );
  const settings = await as('GET', `${PAY}/settings`);
  check('S3 xem được mức pháp định', settings.status === 200, settings.status);

  const denied = async (step, ...args) => {
    const r = await as(...args);
    check(step, r.status === 403, r.status);
  };
  const query = `period=${period}&branchId=${other}`;
  const target = { period, branchId: other };
  const nobody = '00000000-0000-4000-8000-000000000000';
  const items = {
    ...target,
    items: [{ employeeId: nobody, kind: 'BONUS', amount: 1 }],
  };
  const profile = (over) => ({
    employeeId: nobody,
    branchId: own,
    effectiveFrom: period,
    baseSalary: 1,
    insured: false,
    insuranceSalary: 0,
    allowances: [],
    dependents: 0,
    taxMethod: 'NONE',
    costSplits: [],
    ...over,
  });
  const asOwn = { 'x-erp-branch-id': own };
  for (const path of [
    'overview',
    'sheet',
    'sheet/export',
    'profiles',
    'profiles/template',
    'items/template',
  ])
    await denied(`D1 đọc ${path} ${OTHER}`, 'GET', `${PAY}/${path}?${query}`);
  await denied(
    `D1 đọc summary ${OTHER}`,
    'GET',
    `${PAY}/summary?${range}&branchId=${other}`,
  );
  await denied(
    `D2 header ${OTHER}`,
    'GET',
    `${PAY}/sheet?period=${period}`,
    undefined,
    { 'x-erp-branch-id': other },
  );
  await denied(`D3 chốt ${OTHER}`, 'POST', `${PAY}/runs`, target, asOwn);
  await denied(
    `D4 khoản phát sinh ${OTHER}`,
    'PUT',
    `${PAY}/items`,
    items,
    asOwn,
  );
  await denied(
    `D5 hồ sơ lương ${OTHER}`,
    'PUT',
    `${PAY}/profiles`,
    profile({ branchId: other }),
    asOwn,
  );
  await denied(
    `D6 chia chi phí sang ${OTHER}`,
    'PUT',
    `${PAY}/profiles`,
    profile({
      costSplits: [
        { branchId: own, percent: 50 },
        { branchId: other, percent: 50 },
      ],
    }),
  );
  for (const kind of ['profiles', 'items']) {
    const form = new FormData();
    form.append('file', new Blob(['x']), 'x.xlsx');
    await denied(
      `D7 nạp ${kind} ${OTHER}`,
      'POST',
      `${PAY}/${kind}/import?${query}&dryRun=true`,
      form,
      asOwn,
    );
  }
  // Đợt 3: phiếu lương, đối soát chi, BHXH
  const bhxh = await as('GET', `${BH}/overview?period=${period}`);
  const bhxhCodes = bhxh.data?.branches?.map((b) => b.branch.code) ?? [];
  check(
    `S4 tổng quan BHXH chỉ có ${OWN}`,
    bhxh.status === 200 && bhxhCodes.length === 1 && bhxhCodes[0] === OWN,
    `${bhxh.status} ${bhxhCodes}`,
  );
  const slips = await as('GET', '/my-payslips');
  check(
    'S5 tài khoản chưa nối nhân viên không thấy phiếu lương nào',
    slips.status === 200 &&
      slips.data?.linked === false &&
      slips.data.slips.length === 0,
    slips.status,
  );
  const foreign = await as('POST', `/my-payslips/${nobody}/answer`, {
    agree: true,
    sentAt: '2027-01-01T00:00:00.000Z',
  });
  check(
    'S6 không trả lời được phiếu của người khác',
    foreign.status === 404,
    foreign.status,
  );
  for (const path of [
    `${PAY}/slips`,
    `${PAY}/payments`,
    `${BH}/overview`,
    `${BH}/sheet`,
    `${BH}/sheet/export`,
    `${BH}/c12/template`,
  ])
    await denied(`D10 đọc ${path} ${OTHER}`, 'GET', `${path}?${query}`);
  for (const [method, path, body] of [
    ['POST', `${PAY}/slips/send`, { ...target, employeeIds: [nobody] }],
    ['POST', `${PAY}/slips/paper`, { ...target, employeeId: nobody }],
    [
      'POST',
      `${PAY}/payments`,
      { ...target, voucherId: nobody, items: [{ lineId: nobody, amount: 1 }] },
    ],
    ['PUT', `${BH}/notes`, { ...target, key: 'smoke', note: null }],
    ['PUT', `${BH}/codes`, { ...target, employeeId: nobody, code: '' }],
    ['DELETE', `${BH}/c12?${query}`],
  ])
    await denied(`D11 ghi ${path} ${OTHER}`, method, path, body, asOwn);
  const c12 = new FormData();
  c12.append('file', new Blob(['x']), 'x.xlsx');
  await denied(
    `D12 nạp C12 ${OTHER}`,
    'POST',
    `${BH}/c12/import?${query}&dryRun=true`,
    c12,
    asOwn,
  );
  const setting = settings.data?.[0];
  if (setting) {
    await denied('D8 sửa mức pháp định', 'PUT', `${PAY}/settings`, {
      effectiveFrom: setting.effectiveFrom,
      rules: setting.rules,
    });
    // `updatedAt` cũ: nếu guard để lọt thì API vẫn từ chối, không duyệt nhầm
    await denied(
      'D9 duyệt mức pháp định',
      'POST',
      `${PAY}/settings/${setting.id}/approve`,
      { updatedAt: '2000-01-01T00:00:00.000Z' },
    );
  }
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
