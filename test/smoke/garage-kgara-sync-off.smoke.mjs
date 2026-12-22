// Smoke KINDU-5634 + KINDU-5733 (CHỈ staging/demo/dev): KGara TK1 đã ngừng, API đồng bộ TK1 trả 410,
// không sinh nhật ký đồng bộ; API đọc trạng thái còn chạy; phiếu V1 chưa có chi tiết vẫn mở được.
// Hai chế độ, tự nhận theo `sync/status.enabledAccounts`:
//   - khóa hết (không đặt cờ): mọi POST đồng bộ trả 410.
//   - KGARA_SYNC_ACCOUNTS=OJ: chỉ TK2 mở. Script KHÔNG gửi lệnh đồng bộ OJ (sẽ gọi KGara thật),
//     chỉ kiểm TK1 vẫn 410 và V1 vẫn khóa.
// Kiểm thêm lọc `caseSource` (tab Phiếu dịch vụ và tab KGara CN2 rời nhau, cộng lại bằng tổng).
// Chạy trên API KHÔNG đặt KGARA_API_ENABLED. Chỉ đọc DB.
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_PASSWORD (đọc từ .env nếu shell chưa có).
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { resolveApiUrl } from './e2e-ports.mjs';

const envText = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../../.env'),
  'utf8',
);
const envVar = (k) =>
  envText
    .match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1]
    ?.trim()
    .replace(/^["']|["']$/g, '');

const dbUrl = envVar('DATABASE_URL') ?? '';
const dbName = dbUrl.split('?')[0].split('/').pop() ?? '';
if (!dbName || /prod/i.test(dbName)) {
  console.error(`Từ chối chạy: DB "${dbName}" không phải staging/dev.`);
  process.exit(2);
}

const BASE = resolveApiUrl();
const PASSWORD = process.env.E2E_PASSWORD ?? envVar('E2E_PASSWORD');
if (!PASSWORD) {
  console.error('Thiếu E2E_PASSWORD.');
  process.exit(2);
}

let fails = 0;
const check = (name, ok, detail = '') => {
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` :: ${detail}`}`);
};

const sslOff = /sslmode=disable|ssl=false/.test(dbUrl);
const db = new pg.Client({
  connectionString: sslOff
    ? dbUrl
    : dbUrl
        .replace(/([?&])(sslmode|ssl|uselibpqcompat)=[^&]*&?/gi, '$1')
        .replace(/[?&]$/, ''),
  ssl: sslOff ? false : { rejectUnauthorized: false },
});
await db.connect();
const one = async (sql) => (await db.query(sql)).rows[0];
console.log(`DB: ${(await one('select current_database() d')).d}`);

const login = await fetch(`${BASE}/api/v2/auth-sessions/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    email: 'ai-test-admin@example.com',
    password: PASSWORD,
  }),
});
if (![200, 201].includes(login.status)) {
  console.error(`login -> ${login.status}`);
  process.exit(1);
}
const auth = {
  Authorization: `Bearer ${(await login.json()).data?.accessToken}`,
  'Content-Type': 'application/json',
};
const branches = await (
  await fetch(`${BASE}/api/v1/greenway/branches`, { headers: auth })
).json();
const H = {
  ...auth,
  'x-kgara-branch-id': (branches.data ?? branches)?.[0]?.externalId,
};

const statusRes = await (
  await fetch(`${BASE}/api/v2/cases-garage/sync/status`, { headers: H })
).json();
const enabled = (statusRes.data ?? statusRes)?.enabledAccounts ?? [];
console.log(`enabledAccounts: [${enabled.join(', ')}]`);
check(
  'TK1 (MAIN) không bao giờ được bật',
  Array.isArray(enabled) && !enabled.includes('MAIN'),
  JSON.stringify(enabled),
);
const ojOpen = enabled.includes('OJ');

const runsSql = 'select count(*)::int n from kgara_sync_runs';
const runsBefore = (await one(runsSql)).n;

// Phiếu TK1 để kiểm đồng bộ từng phiếu: không chọn phiếu OJ (có thể gọi KGara thật).
const v2Case = await one(
  `select id from cases_garage
   where origin = 'KGARA_SYNC' and account_key = 'MAIN' and is_deleted = false limit 1`,
);
const v1 = [
  'sync/all',
  'sync/all-branches',
  'sync/branches',
  'sync/cases/incremental',
  'sync/cases',
  'sync/gross-profit',
  'sync/cases/00000000-0000-0000-0000-000000000000/detail',
  'sync/case-details',
  'sync/receivables',
  'sync/payables',
].map((p) => `/api/v1/greenway/${p}`);
// Khi TK2 mở, POST sync không kèm accountKeys sẽ chạy TK2 thật: chỉ gửi accountKeys=['MAIN'].
const v2 = [
  ojOpen
    ? ['/api/v2/cases-garage/sync', { scope: 'cases', accountKeys: ['MAIN'] }]
    : ['/api/v2/cases-garage/sync', { scope: 'cases' }],
];
if (v2Case) v2.push([`/api/v2/cases-garage/${v2Case.id}/sync`, {}]);

for (const [path, payload] of [
  ...v1.map((p) => [p, { scope: 'cases' }]),
  ...v2,
]) {
  const r = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: H,
    body: JSON.stringify(payload),
  });
  const body = await r.text();
  check(
    `POST ${path}${payload.accountKeys ? ` [${payload.accountKeys}]` : ''} -> 410`,
    r.status === 410 && body.includes('KGara đã ngừng'),
    `${r.status} ${body.slice(0, 200)}`,
  );
}

{
  const r = await fetch(`${BASE}/api/v2/cases-garage/sync`, {
    method: 'POST',
    headers: H,
    body: JSON.stringify({ scope: 'cases', accountKeys: ['XYZ'] }),
  });
  check('POST sync accountKeys sai -> 400', r.status === 400, `${r.status}`);
}

// Lọc caseSource: hai tab rời nhau và cộng lại bằng tổng.
const listOf = async (source) => {
  const qs = new URLSearchParams({ page: '1', pageSize: '200' });
  if (source) qs.set('caseSource', source);
  const r = await fetch(`${BASE}/api/v2/cases-garage?${qs}`, { headers: H });
  const j = await r.json();
  const d = j.data ?? j;
  return { status: r.status, total: d.pagination?.total, items: d.items ?? [] };
};
const all = await listOf();
const regular = await listOf('REGULAR');
const oj = await listOf('KGARA_OJ');
const isOj = (c) => c.origin === 'KGARA_SYNC' && c.accountKey === 'OJ';
check(
  'list caseSource REGULAR/KGARA_OJ -> 200',
  [all, regular, oj].every((x) => x.status === 200),
  `${all.status}/${regular.status}/${oj.status}`,
);
console.log(
  `Tổng ${all.total} = Phiếu dịch vụ ${regular.total} + KGara CN2 ${oj.total}`,
);
check(
  'REGULAR + KGARA_OJ = tổng không lọc',
  regular.total + oj.total === all.total,
  `${regular.total} + ${oj.total} != ${all.total}`,
);
check(
  'tab KGara CN2 chỉ có phiếu sync TK2',
  oj.items.every(isOj),
  oj.items
    .filter((c) => !isOj(c))
    .map((c) => c.caseCode)
    .join(','),
);
check(
  'tab Phiếu dịch vụ không có phiếu sync TK2',
  !regular.items.some(isOj),
  regular.items
    .filter(isOj)
    .map((c) => c.caseCode)
    .join(','),
);
{
  const r = await fetch(`${BASE}/api/v2/cases-garage?caseSource=XYZ`, {
    headers: H,
  });
  check('list caseSource sai -> 400', r.status === 400, `${r.status}`);
}

for (const path of [
  '/api/v1/greenway/sync-runs?take=1',
  '/api/v1/greenway/sync/all-branches/status',
  '/api/v2/cases-garage/sync/status',
]) {
  const r = await fetch(`${BASE}${path}`, { headers: H });
  check(`GET ${path} vẫn đọc được`, r.status === 200, `${r.status}`);
}

check(
  'không sinh nhật ký đồng bộ mới',
  (await one(runsSql)).n === runsBefore,
  `${runsBefore} -> ${(await one(runsSql)).n}`,
);

const bare = await one(
  `select so_chung_tu code from kgara_cases
   where kgara_deleted_at is null and so_chung_tu is not null
     and raw_data->'ListPhieuDichVuChiTiet' is null and raw_data->'HoaDonChiTiet' is null
   order by ngay_phat_sinh desc nulls last limit 1`,
);
if (bare) {
  const r = await fetch(
    `${BASE}/api/v1/greenway/cases/by-code/${encodeURIComponent(bare.code)}`,
    { headers: H },
  );
  check(
    `phiếu chưa có chi tiết ${bare.code} vẫn mở được`,
    r.status === 200,
    `${r.status} ${(await r.text()).slice(0, 200)}`,
  );
} else {
  console.log('SKIP: DB không có phiếu thiếu chi tiết');
}
const missing = await one(
  `select count(*)::int n from kgara_cases
   where kgara_deleted_at is null
     and raw_data->'ListPhieuDichVuChiTiet' is null and raw_data->'HoaDonChiTiet' is null`,
);
console.log(`Số phiếu V1 chưa có chi tiết trên ${dbName}: ${missing.n}`);

await db.end();
console.log(fails ? `FAIL (${fails})` : 'ALL PASS');
process.exit(fails ? 1 : 0);
