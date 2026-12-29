// Smoke hộp "Chờ tôi duyệt" (chạy trên API đang chạy, CÓ GHI DB: tạo một đề nghị mua Garage tiền tố E2E).
// Không chạy trên DB production. Cấu hình (xem erp-api/.agents/skills/erp-e2e-api-smoke/SKILL.md):
//   E2E_API_URL      (mặc định suy từ PORT trong erp-api/.env, xem e2e-ports.mjs)
//   E2E_PASSWORD     (BẮT BUỘC, mật khẩu tài khoản test; không hardcode)
//   E2E_TAO_EMAIL    (người tạo, mặc định ai-test-tao@example.com)
//   E2E_ADMIN_EMAIL  (người duyệt, mặc định ai-test-admin@example.com)
// Chạy: bun run test:smoke:approvals-inbox
import { resolveApiUrl } from './e2e-ports.mjs';
import { attachPrFile } from './pr-attachment.mjs';

const BASE = resolveApiUrl();
const PASSWORD = process.env.E2E_PASSWORD;
const TAO_EMAIL = process.env.E2E_TAO_EMAIL ?? 'ai-test-tao@example.com';
const DUYET_EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
if (!PASSWORD) {
  console.error(
    'Thiếu E2E_PASSWORD. Đặt mật khẩu tài khoản test rồi chạy lại.',
  );
  process.exit(2);
}
const V2 = `${BASE}/api/v2`;
const INBOX = '/approvals-inbox';
const PR_TYPE = 'GARAGE_PROCUREMENT_REQUEST';
const ITEM_KEYS = [
  'docType',
  'id',
  'docNo',
  'summary',
  'amount',
  'requesterId',
  'requesterName',
  'branchId',
  'branchName',
  'submittedAt',
  'approverId',
];
const results = [];

async function login(email) {
  const r = await fetch(`${V2}/auth-sessions/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (r.status !== 200 && r.status !== 201)
    throw new Error(`login ${email} -> ${r.status}`);
  const body = await r.json();
  const p = body.data ?? body;
  return { token: p.accessToken, user: p.user };
}

async function call(session, method, path, body, expect) {
  const r = await fetch(`${V2}${path}`, {
    method,
    headers: {
      ...(session ? { Authorization: `Bearer ${session.token}` } : {}),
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
  results.push({
    step: `${method} ${path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '<id>')}`,
    status: r.status,
    expected: expect.join('|'),
    pass: expect.includes(r.status),
    message: String(data?.message ?? '').slice(0, 70),
  });
  return { status: r.status, data };
}

const check = (label, cond, extra = '') =>
  results.push({
    step: `CHECK ${label}`,
    status: '',
    expected: 'true',
    pass: !!cond,
    message: String(extra),
  });

const inboxOf = async (session, query = '') =>
  (await call(session, 'GET', `${INBOX}${query}`, undefined, [200])).data;
const countOf = async (session) =>
  (await call(session, 'GET', `${INBOX}/count`, undefined, [200])).data;

const today = new Date().toISOString().slice(0, 10);
const tag = Date.now();
const tao = await login(TAO_EMAIL);
const duyet = await login(DUYET_EMAIL);

// ---------- A. Hợp đồng và bảo vệ ----------
await call(null, 'GET', INBOX, undefined, [401]);
await call(null, 'GET', `${INBOX}/count`, undefined, [401]);
await call(duyet, 'GET', `${INBOX}?docType=UNKNOWN`, undefined, [400]);
await call(duyet, 'GET', `${INBOX}?pageSize=101`, undefined, [400]);

const before = await countOf(duyet);
check(
  'A1 count có total, byType, types',
  typeof before.total === 'number' &&
    before.byType &&
    Array.isArray(before.types),
);
check(
  'A2 total = tổng byType',
  before.total === Object.values(before.byType).reduce((s, n) => s + n, 0),
  before.total,
);
check(
  'A3 byType chỉ có loại được quyền duyệt',
  Object.keys(before.byType).every((t) => before.types.includes(t)),
);
check(
  'A4 người duyệt thử nghiệm có quyền duyệt đề nghị mua Garage',
  before.types.includes(PR_TYPE),
  before.types.join(','),
);

const first = await inboxOf(duyet, '?pageSize=5');
check(
  'A5 list theo chuẩn v2 (items, pagination, extraData)',
  Array.isArray(first.items) &&
    first.pagination?.pageSize === 5 &&
    Array.isArray(first.extraData?.truncatedTypes) &&
    typeof first.extraData?.sourceLimit === 'number',
);
check(
  'A6 mỗi dòng đủ trường',
  first.items.every((i) => ITEM_KEYS.every((k) => k in i)),
);
check(
  'A7 sắp mới nhất trước',
  first.items.every(
    (i, idx) => idx === 0 || first.items[idx - 1].submittedAt >= i.submittedAt,
  ),
);
const limit = first.extraData.sourceLimit;
for (const type of before.types) {
  const res = await inboxOf(duyet, `?docType=${type}&pageSize=1`);
  check(
    `A8 ${type}: tổng danh sách khớp số đếm (cắt ở ${limit})`,
    res.pagination.total === Math.min(before.byType[type], limit),
    `${res.pagination.total} / ${before.byType[type]}`,
  );
  check(
    `A9 ${type}: báo bị cắt đúng lúc`,
    res.extraData.truncatedTypes.includes(type) === before.byType[type] > limit,
  );
}

// ---------- B. Gửi duyệt → hiện trong hộp của người duyệt ----------
const pr = await call(
  tao,
  'POST',
  '/procurement-requests-garage',
  {
    requestDate: today,
    neededDate: today,
    title: `E2E-INBOX ${tag}`,
    lines: [
      {
        lineType: 'GOODS',
        itemName: 'Lọc dầu',
        qtyRequested: 2,
        estUnitPrice: 100,
      },
    ],
  },
  [201],
);
const prId = pr.data.id;
const findPr = (list) => list.items.find((i) => i.id === prId);
const prQuery = `?docType=${PR_TYPE}&pageSize=100`;

check('B1 nháp chưa vào hộp', !findPr(await inboxOf(duyet, prQuery)));

await attachPrFile(BASE, tao, prId);
await call(
  tao,
  'POST',
  `/procurement-requests-garage/${prId}/submit`,
  { approverId: duyet.user.id },
  [200, 201],
);

const row = findPr(await inboxOf(duyet, prQuery));
check('B2 người duyệt thấy đề nghị vừa gửi', !!row);
check(
  'B3 dòng đúng nội dung',
  row?.docType === PR_TYPE &&
    row?.summary === `E2E-INBOX ${tag}` &&
    row?.approverId === duyet.user.id &&
    row?.amount === 200 &&
    !!row?.docNo,
  JSON.stringify({ amount: row?.amount, docNo: !!row?.docNo }),
);
check(
  'B4 có tên người gửi',
  row?.requesterId === tao.user.id && !!row?.requesterName,
);
check(
  'B5 dòng mới đứng đầu danh sách gộp',
  (await inboxOf(duyet, '?pageSize=1')).items[0]?.id === prId,
);

const afterSubmit = await countOf(duyet);
check(
  'B6 số đếm tăng một',
  afterSubmit.byType[PR_TYPE] === before.byType[PR_TYPE] + 1 &&
    afterSubmit.total === before.total + 1,
  `${before.byType[PR_TYPE]} -> ${afterSubmit.byType[PR_TYPE]}`,
);

const stats = (
  await call(
    duyet,
    'GET',
    '/procurement-requests-garage/stats',
    undefined,
    [200],
  )
).data;
check(
  'B7 chỉ định tôi (stats) không vượt số trong hộp',
  stats.awaitingMyApproval >= 1 &&
    stats.awaitingMyApproval <= afterSubmit.byType[PR_TYPE],
  `${stats.awaitingMyApproval} / ${afterSubmit.byType[PR_TYPE]}`,
);

// ---------- C. Người tạo không thấy chứng từ của chính mình ----------
const taoInbox = await inboxOf(tao, '?pageSize=100');
check('C1 người tạo không thấy đề nghị của mình', !findPr(taoInbox));
const taoCount = await countOf(tao);
check(
  'C2 người tạo: byType chỉ có loại được quyền',
  Object.keys(taoCount.byType).every((t) => taoCount.types.includes(t)),
  taoCount.types.join(',') || '(không có quyền duyệt loại nào)',
);
check(
  'C3 người tạo: danh sách không có loại ngoài quyền',
  taoInbox.items.every((i) => taoCount.types.includes(i.docType)),
);

// ---------- D. Duyệt xong thì biến mất ----------
await call(
  duyet,
  'POST',
  `/procurement-requests-garage/${prId}/approve`,
  {},
  [200, 201],
);
check(
  'D1 duyệt xong không còn trong hộp',
  !findPr(await inboxOf(duyet, prQuery)),
);
const afterApprove = await countOf(duyet);
check(
  'D2 số đếm về như trước',
  afterApprove.byType[PR_TYPE] === before.byType[PR_TYPE],
  `${afterApprove.byType[PR_TYPE]} / ${before.byType[PR_TYPE]}`,
);

console.table(
  results.map((r) => ({ ...r, message: String(r.message).slice(0, 60) })),
);
const failed = results.filter((r) => !r.pass);
console.log(`TOTAL ${results.length}, FAILED ${failed.length}`);
console.log('IDS', JSON.stringify({ prId }));
process.exitCode = failed.length ? 1 : 0;
