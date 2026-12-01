// Smoke API Import nhân viên V2 (POST /api/v2/employees/import, GET /import/template).
// Cấu hình qua biến môi trường (xem erp-api/.agents/skills/erp-e2e-api-smoke/SKILL.md):
//   E2E_API_URL    (mặc định suy từ PORT trong erp-api/.env, xem e2e-ports.mjs)
//   E2E_TAO_EMAIL  (mặc định ai-test-tao@example.com)
//   E2E_PASSWORD   (BẮT BUỘC)
// File import do script tự sinh (dữ liệu giả), tên chứa `<tag>`; cột mã `SMI<tag>-n` trong file bị bỏ qua khi tạo mới
// (mã do hệ thống cấp NV-xxx), chỉ dùng để khớp người đã có. Cuối bài xóa mềm.
// KHÔNG chạy trên DB production.
// Chạy: bun run test:smoke:employees-import
import ExcelJS from 'exceljs';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_TAO_EMAIL ?? 'ai-test-tao@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD) {
  console.error('Thiếu E2E_PASSWORD.');
  process.exit(2);
}
const V2 = `${BASE}/api/v2/employees`;
const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const tag = Date.now();
const CODE_A = `SMI${tag}-1`;
const CODE_B = `SMI${tag}-2`;
const CCCD_A = `0${String(tag).split('').reverse().join('')}`.slice(0, 12);
const results = [];

const record = (step, status, expected, pass, message = '') =>
  results.push({
    step,
    status,
    expected,
    pass,
    message: String(message).slice(0, 80),
  });
const check = (label, cond) => record(`CHECK ${label}`, '', 'true', !!cond);

async function send(
  method,
  path,
  token,
  { json, file, fileName, fields } = {},
) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  let body;
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  } else if (file) {
    body = new FormData();
    body.append('file', new Blob([file]), fileName);
    for (const [k, v] of Object.entries(fields ?? {})) body.append(k, v);
  }
  const r = await fetch(`${path.startsWith('http') ? '' : V2}${path}`, {
    method,
    headers,
    body,
  });
  const isJson = (r.headers.get('content-type') ?? '').includes('json');
  const data = isJson
    ? await r.json().catch(() => null)
    : Buffer.from(await r.arrayBuffer());
  return { status: r.status, data, headers: r.headers };
}

async function step(label, expect, promise) {
  const res = await promise;
  record(
    label,
    res.status,
    expect.join('|'),
    expect.includes(res.status),
    res.data?.message,
  );
  return res;
}

/** File giống danh sách nhân sự BHXH: tiêu đề, header ở dòng 3. */
async function buildFile(rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('DS nhan su');
  ws.addRow(['DANH SÁCH NHÂN SỰ (SMOKE)']);
  ws.addRow([]);
  ws.addRow([
    'STT',
    'Mã nhân viên',
    'Họ và tên',
    'Số CCCD (đã đối chiếu)',
    'Ngày sinh',
    'Giới tính',
    'Nơi làm việc',
    'Chức vụ',
    'Ngày vào làm',
    'Tình trạng (10/2026)',
    'Ngân hàng',
    'Số tài khoản',
    'Chủ tài khoản',
    'Phòng ban',
    'Hình thức làm việc',
  ]);
  rows.forEach((r, i) => ws.addRow([i + 1, ...r]));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const login = await send('POST', `${BASE}/api/v2/auth-sessions/login`, null, {
  json: { email: EMAIL, password: PASSWORD },
});
if (![200, 201].includes(login.status)) {
  console.error(`Đăng nhập thất bại: ${login.status}`);
  process.exit(2);
}
const T = login.data.data.accessToken;

// ---------- A. Template, chặn đầu vào ----------
const tpl = await step(
  'GET /import/template',
  [200],
  send('GET', '/import/template', T),
);
check(
  'template là xlsx',
  (tpl.headers.get('content-type') ?? '').includes('spreadsheetml'),
);
const tplWb = new ExcelJS.Workbook();
await tplWb.xlsx.load(tpl.data);
const branchCode = tplWb.getWorksheet('Chi nhánh')?.getRow(2).getCell(1).value;
check(
  'template có sheet Chi nhánh và ít nhất 1 mã',
  typeof branchCode === 'string',
);
await step(
  'GET /import/template không token',
  [401],
  send('GET', '/import/template', null),
);
await step('POST /import không file', [400], send('POST', '/import', T));
await step(
  'POST /import file pdf',
  [400],
  send('POST', '/import', T, {
    file: Buffer.from('%PDF-1.4'),
    fileName: 'a.pdf',
  }),
);

// ---------- B. Dry-run không ghi ----------
const rows = (jobTitle, codes = [CODE_A, CODE_B]) => [
  [
    codes[0],
    `Smoke Import A ${tag}`,
    CCCD_A,
    '01/05/1990',
    'Nam',
    branchCode,
    jobTitle,
    '10/09/2025',
    'Đang làm',
    'Vietcombank',
    '0071 000 123456',
    'Smoke Import Á',
    'Phòng dịch vụ',
    'Thử việc',
  ],
  [
    codes[1],
    `Smoke Import B ${tag}`,
    '[CẦN BỔ SUNG: CCCD]',
    null,
    null,
    'KHONG-CO',
    jobTitle,
    '45900',
    'Đã nghỉ (01/05/2026)',
    'Ngân hàng Không Có',
    '123456',
    null,
    'Phòng bí mật',
    null,
  ],
];
const file1 = await buildFile(rows('HỌC VIỆC KTV'));
const dry = await step(
  'POST /import?dryRun=true',
  [200],
  send('POST', '/import?dryRun=true', T, {
    file: file1,
    fileName: 'nhan-su.xlsx',
  }),
);
check(
  'dry-run: 0 lỗi, tạo 2',
  dry.data?.errorCount === 0 && dry.data?.summary?.toCreate === 2,
);
check(
  'dry-run: cảnh báo CCCD và chi nhánh',
  ['Số CCCD', 'Nơi làm việc'].every((c) =>
    dry.data?.warnings?.some((w) => w.column === c),
  ),
);
check(
  'dry-run: CCCD che trong response',
  !JSON.stringify(dry.data).includes(CCCD_A),
);
check(
  'dry-run: bảng dòng có hình thức (A ô riêng Thử việc, B từ chức vụ HỌC VIỆC)',
  dry.data?.rows?.map((r) => r.employmentTypeLabel).join(',') ===
    'Thử việc,Học việc',
);
const afterDry = await send('GET', `?search=${tag}`, T);
check('dry-run không ghi DB', afterDry.data?.pagination?.total === 0);

// ---------- C. Import thật ----------
const real = await step(
  'POST /import',
  [200],
  send('POST', '/import', T, { file: file1, fileName: 'nhan-su.xlsx' }),
);
check(
  'import: tạo 2',
  real.data?.result?.created === 2 && real.data?.result?.updated === 0,
);
const listed = await send('GET', `?search=${tag}`, T);
const a = listed.data?.items?.find(
  (e) => e.fullName === `Smoke Import A ${tag}`,
);
const b = listed.data?.items?.find(
  (e) => e.fullName === `Smoke Import B ${tag}`,
);
check(
  'nhân viên mới nhận mã hệ thống NV-<số>, bỏ qua mã trong file',
  [a, b].every((e) => /^NV-\d{3,6}$/.test(e?.employeeCode ?? '')),
);
check(
  'A: chi nhánh theo mã, ACTIVE, extraData.gender',
  a?.branches?.[0]?.code === branchCode &&
    a?.status === 'ACTIVE' &&
    a?.extraData?.gender === 'Nam',
);
check(
  'A: CCCD che',
  a?.nationalIdMasked?.endsWith(CCCD_A.slice(-4)) &&
    !JSON.stringify(a).includes(CCCD_A),
);
check(
  'B: INACTIVE, ngày nghỉ lấy từ Tình trạng, mã chi nhánh lạ → không chi nhánh',
  b?.status === 'INACTIVE' &&
    b?.leaveDate === '2026-04-30T17:00:00.000Z' &&
    !b?.branchIds?.length,
);
check(
  'A: tài khoản ngân hàng khớp danh mục (Vietcombank), số và tên chủ TK chuẩn hóa',
  a?.bank?.code === 'VCB' &&
    a?.bankAccountNumber === '0071000123456' &&
    a?.bankAccountName === 'SMOKE IMPORT A',
);
check(
  'B: ngân hàng lạ → không ghi tài khoản, cảnh báo ở dry-run',
  !b?.bankId && dry.data?.warnings?.some((w) => w.key === 'bankName'),
);
check(
  'A: phòng ban khớp danh mục, hình thức theo ô riêng',
  a?.department === 'SERVICE' && a?.employmentType === 'PROBATION',
);
check(
  'B: phòng lạ → để trống + cảnh báo; hình thức đoán từ chức vụ "HỌC VIỆC"',
  !b?.department &&
    b?.employmentType === 'APPRENTICE' &&
    b?.jobTitle === 'HỌC VIỆC KTV' &&
    dry.data?.warnings?.some((w) => w.key === 'department'),
);
const deptSheet = tplWb.getWorksheet('Phòng ban');
check(
  'template có sheet Phòng ban (11 dòng)',
  deptSheet?.getRow(2).getCell(1).value === 'Ban Giám đốc' &&
    deptSheet?.actualRowCount === 12,
);
check(
  'B: serial 45900 → ngày vào làm',
  b?.startDate === '2025-08-30T17:00:00.000Z',
);

// ---------- D. Import lại → không ghi đè dữ liệu đã có ----------
const again = await step(
  'POST /import (lần 2)',
  [200],
  send('POST', '/import', T, {
    // File xuất lại có mã hệ thống: khớp theo mã (B không có CCCD) và CCCD
    file: await buildFile(
      rows('Trưởng nhóm', [a?.employeeCode, b?.employeeCode]),
    ),
    fileName: 'nhan-su.xlsx',
  }),
);
check(
  'import lại: không tạo mới, không ghi đè (giữ nguyên 2)',
  again.data?.result?.created === 0 &&
    again.data?.result?.updated === 0 &&
    again.data?.result?.unchanged === 2,
);
const relisted = await send('GET', `?search=${tag}`, T);
check(
  'import lại: giữ mã, giữ chức vụ cũ trong DB',
  relisted.data?.pagination?.total === 2 &&
    relisted.data.items.every((e) => e.jobTitle === 'HỌC VIỆC KTV'),
);

// ---------- E. File có lỗi → 400, không ghi ----------
const bad = await buildFile([
  [
    `SMI${tag}-9`,
    `Smoke Tương Lai ${tag}`,
    null,
    '01/01/2099',
    null,
    branchCode,
    null,
    null,
    'Đang làm',
  ],
]);
const badRes = await step(
  'POST /import file lỗi',
  [400],
  send('POST', '/import', T, { file: bad, fileName: 'loi.xlsx' }),
);
check('file lỗi: trả errors theo dòng', badRes.data?.errors?.[0]?.row === 4);
const afterBad = await send(
  'GET',
  `?search=${encodeURIComponent(`Smoke Tương Lai ${tag}`)}`,
  T,
);
check('file lỗi: không ghi', afterBad.data?.pagination?.total === 0);

// ---------- F. Sửa trên giao diện: vá CCCD dòng trùng, bỏ qua dòng ----------
const CCCD_D = `1${String(tag).slice(-11)}`;
const CCCD_E = `2${String(tag).slice(-11)}`;
const dupFile = await buildFile([
  [
    `SMI${tag}-4`,
    `Smoke Dup D ${tag}`,
    CCCD_D,
    null,
    null,
    branchCode,
    null,
    null,
    'Đang làm',
  ],
  [
    `SMI${tag}-5`,
    `Smoke Dup E ${tag}`,
    CCCD_D,
    null,
    null,
    branchCode,
    null,
    null,
    'Đang làm',
  ],
  [
    `SMI${tag}-6`,
    `Smoke Skip F ${tag}`,
    null,
    null,
    null,
    branchCode,
    null,
    null,
    'Đang làm',
  ],
]);
const dupDry = await step(
  'POST /import?dryRun=true (trùng CCCD)',
  [200],
  send('POST', '/import?dryRun=true', T, {
    file: dupFile,
    fileName: 'dup.xlsx',
  }),
);
const dupErr = dupDry.data?.errors?.[0];
check(
  'trùng CCCD: 1 lỗi gắn key nationalId',
  dupDry.data?.errorCount === 1 && dupErr?.key === 'nationalId',
);
check(
  'issueRows có giá trị thô để sửa',
  dupDry.data?.issueRows?.some(
    (r) => r.rowNumber === dupErr?.row && r.values?.nationalId === CCCD_D,
  ),
);
const overrides = JSON.stringify({
  cells: { [dupErr?.row]: { nationalId: CCCD_E } },
  skipRows: [6],
});
const fixedDry = await step(
  'POST /import?dryRun=true + overrides',
  [200],
  send('POST', '/import?dryRun=true', T, {
    file: dupFile,
    fileName: 'dup.xlsx',
    fields: { overrides },
  }),
);
check(
  'sau khi sửa: 0 lỗi, bỏ qua dòng 6',
  fixedDry.data?.errorCount === 0 && fixedDry.data?.skippedRows?.[0] === 6,
);
await step(
  'POST /import overrides hỏng',
  [400],
  send('POST', '/import?dryRun=true', T, {
    file: dupFile,
    fileName: 'dup.xlsx',
    fields: { overrides: '{bad' },
  }),
);
const fixed = await step(
  'POST /import + overrides',
  [200],
  send('POST', '/import', T, {
    file: dupFile,
    fileName: 'dup.xlsx',
    fields: { overrides },
  }),
);
check('ghi: tạo 2 (dòng bỏ qua không ghi)', fixed.data?.result?.created === 2);
const fixedList = await send('GET', `?search=${tag}`, T);
check(
  'dòng vá mang CCCD mới, dòng bỏ qua không có',
  fixedList.data?.items?.some(
    (e) =>
      e.fullName === `Smoke Dup E ${tag}` &&
      e.nationalIdMasked?.endsWith(CCCD_E.slice(-4)),
  ) &&
    !fixedList.data?.items?.some((e) => e.fullName === `Smoke Skip F ${tag}`),
);

// ---------- Dọn dẹp ----------
for (const e of fixedList.data?.items ?? []) {
  await step('DELETE /:id (dọn)', [200], send('DELETE', `/${e.id}`, T));
}

console.table(results);
const failed = results.filter((r) => !r.pass);
console.log(
  `\nSmoke employees-import: ${results.length - failed.length}/${results.length} PASS`,
);
console.log(`Dữ liệu test đã xóa mềm: tên chứa ${tag}`);
process.exitCode = failed.length ? 1 : 0;
