// Smoke KINDU-5634 (CHỈ staging/demo/dev): KGara đã ngừng, mọi API đồng bộ trả 410, không sinh
// nhật ký đồng bộ; API đọc trạng thái còn chạy; phiếu V1 chưa có chi tiết vẫn mở được.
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

const runsSql = 'select count(*)::int n from kgara_sync_runs';
const runsBefore = (await one(runsSql)).n;

const v2Case = await one(
  `select id from cases_garage where origin = 'KGARA_SYNC' limit 1`,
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
const v2 = ['/api/v2/cases-garage/sync'];
if (v2Case) v2.push(`/api/v2/cases-garage/${v2Case.id}/sync`);

for (const path of [...v1, ...v2]) {
  const r = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: H,
    body: JSON.stringify({ scope: 'cases' }),
  });
  const body = await r.text();
  check(
    `POST ${path} -> 410`,
    r.status === 410 && body.includes('KGara đã ngừng'),
    `${r.status} ${body.slice(0, 200)}`,
  );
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
