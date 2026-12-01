// Smoke API Employees V2 (chạy trên API đang chạy, không qua UI).
// Cấu hình qua biến môi trường (xem erp-api/.agents/skills/erp-e2e-api-smoke/SKILL.md):
//   E2E_API_URL        (mặc định suy từ PORT trong erp-api/.env, xem e2e-ports.mjs)
//   E2E_TAO_EMAIL     (mặc định ai-test-tao@example.com; tài khoản người tạo)
//   E2E_PASSWORD      (BẮT BUỘC, mật khẩu tài khoản ai-test-*)
// Tạo dữ liệu test có mã `SME<tag>`; xóa mềm cuối bài, CCCD test cũng được xóa theo.
// KHÔNG chạy trên DB production.
// Chạy: bun run test:smoke:employees
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const ADMIN_EMAIL = process.env.E2E_TAO_EMAIL ?? 'ai-test-tao@example.com';
const ADMIN_PASSWORD = process.env.E2E_PASSWORD;
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error('Thiếu E2E_PASSWORD.');
  process.exit(2);
}
const V2 = `${BASE}/api/v2/employees`;
const results = [];
const tag = Date.now();
// CCCD không được là chuỗi con của mã `SME<tag>`, để kiểm tra search không dò theo CCCD.
const NATIONAL_ID = `0${String(tag).split('').reverse().join('')}`.slice(0, 12);

async function raw(url, method, token, body) {
  const r = await fetch(url, {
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
    message: String(message).slice(0, 80),
  });

async function call(token, method, path, body, expect) {
  const res = await raw(`${V2}${path}`, method, token, body);
  record(
    `${method} ${path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '<id>') || '/'}`,
    res.status,
    expect.join('|'),
    expect.includes(res.status),
    res.data?.message,
  );
  return res;
}

const check = (label, cond) => record(`CHECK ${label}`, '', 'true', !!cond);

const loginRes = await raw(`${BASE}/api/v2/auth-sessions/login`, 'POST', null, {
  email: ADMIN_EMAIL,
  password: ADMIN_PASSWORD,
});
if (loginRes.status !== 200 && loginRes.status !== 201) {
  console.error(`Đăng nhập admin thất bại: ${loginRes.status}`);
  process.exit(2);
}
const T = loginRes.data.data.accessToken;

// ---------- A. Đọc và hợp đồng ----------
const list = await call(T, 'GET', '?page=1&pageSize=5', undefined, [200]);
check(
  'list có items, pagination, không key phẳng total',
  Array.isArray(list.data?.items) &&
    list.data?.pagination?.total >= 0 &&
    list.data?.total === undefined,
);
await call(T, 'GET', '?column_filters={bad', undefined, [400]);
await call(T, 'GET', '/column-options?column=status', undefined, [200]);
await call(T, 'GET', '/not-a-uuid', undefined, [400]);
await call(null, 'GET', '', undefined, [401]);
const next = await call(T, 'GET', '/next-code', undefined, [200]);
check('next-code có nextCode', typeof next.data?.nextCode === 'string');

// ---------- B. Tạo, validate ----------
const birth = '1990-04-30T17:00:00.000Z'; // 01/05/1990 giờ VN
const created = await call(
  T,
  'POST',
  '',
  {
    fullName: `Smoke Employee ${tag}`,
    jobTitle: 'Kỹ thuật viên',
    department: 'BODY_PAINT',
    employmentType: 'PROBATION',
    birthDate: birth,
    nationalId: NATIONAL_ID,
  },
  [201],
);
const id = created.data?.data?.id;
// Mã do hệ thống cấp (NV-xxx), client không gửi và không sửa được
const CODE = created.data?.data?.employeeCode;
check('tạo trả id', !!id);
check('mã do hệ thống tự sinh dạng NV-<số>', /^NV-\d{3,6}$/.test(CODE ?? ''));
check(
  'CCCD chỉ trả bản che',
  created.data?.data?.nationalIdMasked &&
    !JSON.stringify(created.data).includes(NATIONAL_ID),
);
check('birthDate giữ nguyên mốc ISO', created.data?.data?.birthDate === birth);
check(
  'phòng ban, hình thức lưu mã và trả nhãn',
  created.data?.data?.department === 'BODY_PAINT' &&
    created.data?.data?.departmentLabel === 'Xưởng Đồng – Sơn' &&
    created.data?.data?.employmentTypeLabel === 'Thử việc',
);
await call(T, 'POST', '', { fullName: 'Phòng lạ', department: 'Xưởng' }, [400]);
await call(
  T,
  'POST',
  '',
  { fullName: 'Hình thức lạ', employmentType: 'Cộng tác' },
  [400],
);
const catalog = await call(T, 'GET', '/catalog', undefined, [200]);
check(
  'catalog: 11 phòng ban, 3 hình thức',
  catalog.data?.departments?.length === 11 &&
    catalog.data?.employmentTypes?.length === 3,
);
await call(
  T,
  'POST',
  '',
  { employeeCode: 'NV-999', fullName: 'Tự nhập mã' },
  [400],
);
await call(T, 'PATCH', `/${id}`, { employeeCode: 'NV-999' }, [400]);
await call(
  T,
  'POST',
  '',
  { fullName: 'Trùng CCCD', nationalId: NATIONAL_ID },
  [409],
);
await call(T, 'POST', '', { fullName: 'CCCD sai', nationalId: '123' }, [400]);
await call(
  T,
  'POST',
  '',
  {
    fullName: 'Chi nhánh lạ',
    branchIds: ['00000000-0000-4000-8000-000000000000'],
  },
  [400],
);
await call(
  T,
  'POST',
  '',
  { fullName: 'Kiểu cũ', branchId: '00000000-0000-4000-8000-000000000000' },
  [400],
);

// ---------- B3. Tài khoản ngân hàng nhận lương ----------
const bankList = await raw(
  `${BASE}/api/v2/banks-management?page=1&pageSize=5`,
  'GET',
  T,
);
const bank = (bankList.data?.items ?? [])[0];
if (bank) {
  await call(
    T,
    'POST',
    '',
    { fullName: 'Thiếu ngân hàng', bankAccountNumber: '0071000' },
    [400],
  );
  await call(
    T,
    'POST',
    '',
    { fullName: 'Thiếu số TK', bankId: bank.id },
    [400],
  );
  await call(
    T,
    'POST',
    '',
    {
      fullName: 'Ngân hàng lạ',
      bankId: '00000000-0000-4000-8000-000000000000',
      bankAccountNumber: '0071000',
    },
    [400],
  );
  const withBank = await call(
    T,
    'POST',
    '',
    {
      fullName: `Smoke Ngân Hàng ${tag}`,
      bankId: bank.id,
      bankAccountNumber: '0071 000 123',
      bankAccountName: 'Nguyễn Văn Bé',
      bankBranch: 'CN Tân Bình',
    },
    [201],
  );
  const bk = withBank.data?.data;
  check(
    'tạo nhân viên kèm tài khoản: trả bank, số và tên chuẩn hóa',
    bk?.bank?.id === bank.id &&
      bk?.bankAccountNumber === '0071000123' &&
      bk?.bankAccountName === 'NGUYEN VAN BE',
  );
  const changed = await call(
    T,
    'PATCH',
    `/${bk?.id}`,
    { bankAccountNumber: '999888777' },
    [200],
  );
  check(
    'PATCH đổi số TK, giữ ngân hàng',
    changed.data?.data?.bankAccountNumber === '999888777' &&
      changed.data?.data?.bank?.id === bank.id,
  );
  await call(T, 'PATCH', `/${bk?.id}`, { bankAccountNumber: null }, [400]);
  const cleared = await call(
    T,
    'PATCH',
    `/${bk?.id}`,
    { bankId: null, bankAccountNumber: null },
    [200],
  );
  check(
    'PATCH xóa cả ngân hàng và số TK',
    cleared.data?.data?.bank === null && !cleared.data?.data?.bankAccountNumber,
  );
  await call(T, 'DELETE', `/${bk?.id}`, undefined, [200]);
} else {
  check('cần danh mục ngân hàng để kiểm tra tài khoản', false);
}

// ---------- B2. Làm nhiều chi nhánh (branch_ids) ----------
const branchList = await raw(
  `${BASE}/api/v2/branches?page=1&pageSize=5`,
  'GET',
  T,
);
const twoBranches = (branchList.data?.items ?? []).slice(0, 2);
if (twoBranches.length === 2) {
  const multi = await call(
    T,
    'POST',
    '',
    {
      fullName: `Smoke Nhiều Chi Nhánh ${tag}`,
      branchIds: twoBranches.map((b) => b.id),
    },
    [201],
  );
  const multiId = multi.data?.data?.id;
  const multiCode = multi.data?.data?.employeeCode;
  check(
    'tạo nhân viên 2 chi nhánh: trả branchIds + branches',
    multi.data?.data?.branchIds?.length === 2 &&
      multi.data?.data?.branches?.map((b) => b.id).join() ===
        twoBranches.map((b) => b.id).join(),
  );
  for (const b of twoBranches) {
    const byBranch = await call(
      T,
      'GET',
      `?search=${multiCode}&branchId=${b.id}`,
      undefined,
      [200],
    );
    check(
      `lọc chi nhánh ${b.code} ra nhân viên làm nhiều nơi`,
      byBranch.data?.pagination?.total === 1,
    );
  }
  const cleared = await call(
    T,
    'PATCH',
    `/${multiId}`,
    { branchIds: [] },
    [200],
  );
  check(
    'PATCH branchIds [] xóa hết chi nhánh',
    cleared.data?.data?.branches?.length === 0,
  );
  await call(T, 'DELETE', `/${multiId}`, undefined, [200]);
} else {
  check('cần ít nhất 2 chi nhánh để kiểm tra nhiều chi nhánh', false);
}
await call(
  T,
  'POST',
  '',
  { fullName: 'Sinh tương lai', birthDate: '2999-01-01T00:00:00.000Z' },
  [400],
);

// ---------- C. Đọc lại, CCCD đầy đủ, lọc ----------
const got = await call(T, 'GET', `/${id}`, undefined, [200]);
check('GET :id đúng mã', got.data?.data?.employeeCode === CODE);
const nid = await call(T, 'GET', `/${id}/national-id`, undefined, [200]);
check(
  'national-id trả đầy đủ cho người có quyền sửa',
  nid.data?.data?.nationalId === NATIONAL_ID,
);
const found = await call(T, 'GET', `?search=${CODE}`, undefined, [200]);
check(
  'search theo mã tìm thấy',
  found.data?.items?.some((e) => e.id === id),
);
const byNid = await call(T, 'GET', `?search=${NATIONAL_ID}`, undefined, [200]);
check(
  'search không dò được theo CCCD',
  !byNid.data?.items?.some((e) => e.id === id),
);

// ---------- D. Sửa, xóa giá trị bằng null, trạng thái ----------
const upd = await call(
  T,
  'PATCH',
  `/${id}`,
  { jobTitle: null, department: 'WAREHOUSE', extraData: { smoke: tag } },
  [200],
);
check('null xóa chức danh', upd.data?.data?.jobTitle == null);
check('extraData được merge', upd.data?.data?.extraData?.smoke === tag);
const off = await call(
  T,
  'POST',
  `/${id}/status`,
  { status: 'INACTIVE' },
  [200, 201],
);
check('nghỉ việc tự điền leaveDate', !!off.data?.data?.leaveDate);
const on = await call(
  T,
  'POST',
  `/${id}/status`,
  { status: 'ACTIVE' },
  [200, 201],
);
check('đi làm lại xóa leaveDate', on.data?.data?.leaveDate == null);
await call(T, 'POST', `/${id}/status`, { status: 'LAC' }, [400]);

// ---------- E. Xóa mềm, không cấp lại mã đã dùng ----------
await call(T, 'DELETE', `/${id}`, undefined, [200]);
await call(T, 'GET', `/${id}`, undefined, [404]);
const after = await call(
  T,
  'POST',
  '',
  { fullName: `Smoke Sau Xóa ${tag}` },
  [201],
);
const seq = (code) => Number(/(\d+)$/.exec(code ?? '')?.[1] ?? NaN);
check(
  'mã mới lớn hơn mã đã xóa mềm (không cấp lại)',
  seq(after.data?.data?.employeeCode) > seq(CODE),
);
await call(T, 'DELETE', `/${after.data?.data?.id}`, undefined, [200]);

// ---------- Báo cáo ----------
console.table(results);
const failed = results.filter((r) => !r.pass);
console.log(
  `\nSmoke employees: ${results.length - failed.length}/${results.length} PASS`,
);
console.log(`Dữ liệu test đã xóa mềm: mã ${CODE}, CCCD ${NATIONAL_ID}`);
process.exitCode = failed.length ? 1 : 0;
