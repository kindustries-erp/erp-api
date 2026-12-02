// Smoke: nhân viên nghỉ việc thì tài khoản liên kết bị khóa (chạy trên API đang chạy, không qua UI).
// Cấu hình qua biến môi trường (xem erp-api/.agents/skills/erp-e2e-api-smoke/SKILL.md):
//   E2E_API_URL    (mặc định suy từ PORT trong erp-api/.env, xem e2e-ports.mjs)
//   E2E_TAO_EMAIL  (mặc định ai-test-tao@example.com; tài khoản thao tác, cần quyền EMPLOYEES và USERS)
//   E2E_PASSWORD   (BẮT BUỘC, mật khẩu tài khoản ai-test-*)
//   E2E_SMOKE_OUT  (tùy chọn: ghi kết quả JSON ra file này)
// Tạo dữ liệu test: nhân viên `Smoke Leave <tag>`, tài khoản `smoke-leave-<tag>@example.com`.
// Cuối bài gỡ liên kết và xóa mềm nhân viên; tài khoản để lại ở trạng thái INACTIVE (không có API xóa).
// KHÔNG chạy trên DB production.
// Chạy: bun run test:smoke:employee-leave
import { writeFileSync } from 'node:fs';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const ACTOR_EMAIL = process.env.E2E_TAO_EMAIL ?? 'ai-test-tao@example.com';
const ACTOR_PASSWORD = process.env.E2E_PASSWORD;
if (!ACTOR_PASSWORD) {
  console.error('Thiếu E2E_PASSWORD.');
  process.exit(2);
}
const tag = Date.now();
const USER_EMAIL = `smoke-leave-${tag}@example.com`;
// Mật khẩu ngẫu nhiên cho tài khoản test vừa tạo, không in ra
const USER_PASSWORD = `Smk!${tag}${Math.random().toString(36).slice(2, 8)}`;
const results = [];

async function raw(path, method, token, body) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try {
    data = await r.json();
  } catch {
    data = null;
  }
  return { status: r.status, data };
}

const record = (step, status, expected, pass, message = '') =>
  results.push({
    step,
    status,
    expected,
    pass,
    message: String(message ?? '').slice(0, 90),
  });

async function call(label, token, method, path, body, expect) {
  const res = await raw(path, method, token, body);
  record(
    label,
    res.status,
    expect.join('|'),
    expect.includes(res.status),
    res.data?.message,
  );
  return res;
}

const check = (label, cond, detail = '') =>
  record(`CHECK ${label}`, '', 'true', !!cond, detail);

const login = (email, password) =>
  raw('/api/v2/auth-sessions/login', 'POST', null, { email, password });

// ---------- 0. Đăng nhập người thao tác ----------
const actor = await login(ACTOR_EMAIL, ACTOR_PASSWORD);
if (actor.status !== 200 && actor.status !== 201) {
  console.error(`Đăng nhập ${ACTOR_EMAIL} thất bại: ${actor.status}`);
  process.exit(2);
}
const T = actor.data.data.accessToken;

// ---------- 1. Tạo nhân viên ----------
const emp = await call(
  '1. Tạo nhân viên',
  T,
  'POST',
  '/api/v2/employees',
  {
    fullName: `Smoke Leave ${tag}`,
    jobTitle: 'Kỹ thuật viên',
    department: 'BODY_PAINT',
  },
  [201],
);
const employeeId = emp.data?.data?.id;
const employeeCode = emp.data?.data?.employeeCode;
if (!employeeId) {
  console.table(results);
  console.error(
    `Không tạo được nhân viên (${emp.status}); ${ACTOR_EMAIL} cần quyền EMPLOYEES. Dừng, chưa tạo tài khoản.`,
  );
  process.exit(1);
}
check(
  'nhân viên mới ở trạng thái ACTIVE',
  emp.data?.data?.status === 'ACTIVE',
  employeeCode,
);

// ---------- 2. Tạo tài khoản liên kết nhân viên ----------
const usr = await call(
  '2. Tạo tài khoản liên kết nhân viên',
  T,
  'POST',
  '/api/v2/users-management',
  {
    email: USER_EMAIL,
    password: USER_PASSWORD,
    employeeId,
  },
  [201],
);
const userId = usr.data?.data?.id;
check(
  'tài khoản mới ở trạng thái ACTIVE',
  usr.data?.data?.status === 'ACTIVE',
  USER_EMAIL,
);

// ---------- 3. Tài khoản mới đăng nhập được ----------
const userLogin = await call(
  '3. Tài khoản mới đăng nhập',
  null,
  'POST',
  '/api/v2/auth-sessions/login',
  {
    email: USER_EMAIL,
    password: USER_PASSWORD,
  },
  [200, 201],
);
const userToken = userLogin.data?.data?.accessToken;
const userRefresh = userLogin.data?.data?.refreshToken;
await call(
  '3b. Token tài khoản mới gọi /profile',
  userToken,
  'GET',
  '/api/v2/auth-sessions/profile',
  undefined,
  [200],
);

// ---------- 4. Cho nhân viên nghỉ việc ----------
const leave = await call(
  '4. Chuyển nhân viên sang nghỉ việc (INACTIVE)',
  T,
  'POST',
  `/api/v2/employees/${employeeId}/status`,
  {
    status: 'INACTIVE',
  },
  [200, 201],
);
check('nhân viên đã INACTIVE', leave.data?.data?.status === 'INACTIVE');

// ---------- 5. Tài khoản liên kết bị khóa ----------
const after = await call(
  '5. Đọc lại tài khoản',
  T,
  'GET',
  `/api/v2/users-management/${userId}`,
  undefined,
  [200],
);
const afterUser = after.data?.data ?? after.data;
check(
  'tài khoản đã bị khóa (status INACTIVE)',
  afterUser?.status === 'INACTIVE',
  `status=${afterUser?.status}`,
);
await call(
  '6. Token cũ của tài khoản gọi /profile bị chặn',
  userToken,
  'GET',
  '/api/v2/auth-sessions/profile',
  undefined,
  [401],
);
await call(
  '7. Refresh token cũ bị thu hồi',
  null,
  'POST',
  '/api/v2/auth-sessions/refresh',
  {
    refreshToken: userRefresh,
  },
  [401, 403],
);
await call(
  '8. Đăng nhập lại bị từ chối',
  null,
  'POST',
  '/api/v2/auth-sessions/login',
  {
    email: USER_EMAIL,
    password: USER_PASSWORD,
  },
  [401, 403],
);
await call(
  '9. Mở lại tài khoản khi nhân viên còn nghỉ việc bị chặn',
  T,
  'POST',
  `/api/v2/users-management/${userId}/activate`,
  undefined,
  [400],
);

// ---------- 10. Dọn dữ liệu ----------
await call(
  '10. Gỡ liên kết nhân viên',
  T,
  'POST',
  `/api/v2/users-management/${userId}/unlink-employee`,
  undefined,
  [200, 201],
);
await call(
  '10b. Xóa mềm nhân viên test',
  T,
  'DELETE',
  `/api/v2/employees/${employeeId}`,
  undefined,
  [200],
);

// ---------- Kết quả ----------
const failed = results.filter((r) => !r.pass);
console.table(results);
console.log(`TOTAL ${results.length}, FAILED ${failed.length}`);
console.log(
  `Dữ liệu test: nhân viên ${employeeCode} (đã xóa mềm), tài khoản ${USER_EMAIL} (INACTIVE, id ${userId})`,
);
if (process.env.E2E_SMOKE_OUT) {
  writeFileSync(
    process.env.E2E_SMOKE_OUT,
    JSON.stringify(
      {
        base: BASE,
        tag,
        employeeId,
        employeeCode,
        userId,
        userEmail: USER_EMAIL,
        total: results.length,
        failed: failed.length,
        results,
      },
      null,
      2,
    ),
  );
}
process.exit(failed.length ? 1 : 0);
