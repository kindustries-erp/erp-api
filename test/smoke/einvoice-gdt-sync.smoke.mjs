// Smoke đồng bộ Cổng HĐĐT trên V2 qua route V1 (plan invoice-gdt-sync-v2, Task 4.1.2).
// GHI DB và gọi Cổng thuế thật bằng token đã lưu trong company_profile: chỉ chạy khi EINVOICE_SMOKE_WRITE=1,
// và chỉ trên DB tên EINVOICE_SMOKE_DB (mặc định erp_demo). DB đã phải chạy migrate V1 → V2.
// Kiểm: đồng bộ 1 ngày IN rồi OUT; lệnh thứ hai cùng chiều khi đang chạy bị 409 INVOICE_SYNC_RUNNING;
// V1 và V2 khớp theo id và cột Cổng quản; HĐ 2/3 có HĐ gốc thì gốc là 4/5; chạy lại không sinh bản mới;
// đồng bộ chi tiết một hóa đơn trả bản V1.
// Env: E2E_API_URL, E2E_PASSWORD, E2E_ADMIN_EMAIL (mặc định ai-test-admin), SMOKE_DATABASE_URL,
//      EINVOICE_SMOKE_DATE (YYYY-MM-DD, mặc định hôm qua), EINVOICE_SMOKE_TIMEOUT_MS (mặc định 20 phút).
import pg from 'pg';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
const DB_URL = process.env.SMOKE_DATABASE_URL;
const EXPECT_DB = process.env.EINVOICE_SMOKE_DB ?? 'erp_demo';
const TIMEOUT = Number(process.env.EINVOICE_SMOKE_TIMEOUT_MS ?? 20 * 60 * 1000);
const DAY =
  process.env.EINVOICE_SMOKE_DATE ??
  new Date(Date.now() + 7 * 3600e3 - 86400e3).toISOString().slice(0, 10);

if (!PASSWORD || !DB_URL || process.env.EINVOICE_SMOKE_WRITE !== '1') {
  console.error(
    'Cần E2E_PASSWORD, SMOKE_DATABASE_URL và EINVOICE_SMOKE_WRITE=1 (smoke này ghi DB và gọi Cổng thuế).',
  );
  process.exit(2);
}

// Cùng quy tắc với resolvePgSsl (src/common/scripts/load-script-env.ts): DB nội bộ dùng chứng chỉ tự ký.
const sslDisabled = /sslmode=disable|ssl=false/.test(DB_URL);
const db = new pg.Client({
  connectionString: DB_URL.replace(/([?&])sslmode=[^&]*&?/, '$1').replace(
    /[?&]$/,
    '',
  ),
  ssl: sslDisabled ? false : { rejectUnauthorized: false },
});
await db.connect();
const q = async (sql, params) => (await db.query(sql, params)).rows;
const dbName = (await q('SELECT current_database() AS db'))[0].db;
if (dbName !== EXPECT_DB || /production/i.test(dbName)) {
  console.error(`DB thực tế là ${dbName}, khác ${EXPECT_DB}: dừng.`);
  process.exit(2);
}
console.log(`[DB] ${dbName} · ngày ${DAY} · API ${BASE}`);

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` :: ${detail}`}`);
};

const login = await fetch(`${BASE}/api/v2/auth-sessions/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
});
if (!login.ok) {
  console.error(`login -> ${login.status}`);
  process.exit(1);
}
const TOKEN = (await login.json()).data?.accessToken;

async function call(path, { method = 'GET', body } = {}) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => null);
  return { status: r.status, d: data?.data ?? data, raw: data };
}

const V1 = '/api/v1/erp-invoices';
const lockKey = (dir) => `einvoice-gdt-sync:${dir}`;

/** Lượt đồng bộ (cả phần tải chi tiết chạy nền) xong khi lấy được khóa advisory của chiều đó. */
async function waitUntilIdle(dir) {
  const started = Date.now();
  while (Date.now() - started < TIMEOUT) {
    const [{ ok }] = await q(
      'SELECT pg_try_advisory_lock(hashtext($1)) AS ok',
      [lockKey(dir)],
    );
    if (ok) {
      await q('SELECT pg_advisory_unlock(hashtext($1))', [lockKey(dir)]);
      return Date.now() - started;
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error(`Hết thời gian chờ lượt ${dir}`);
}

const dayCounts = async (dir) =>
  (
    await q(
      `SELECT (SELECT count(*) FROM finance_invoices WHERE direction=$1 AND invoice_date=$2 AND NOT is_deleted)::int AS v2,
              (SELECT count(*) FROM erp_invoices WHERE direction=$1 AND invoice_date=$2 AND NOT is_deleted)::int AS v1`,
      [dir, DAY],
    )
  )[0];

const OWNED = [
  'invoice_no',
  'serial_no',
  'invoice_date',
  'direction',
  'seller_tax_code',
  'buyer_tax_code',
  'pre_vat_amount',
  'vat_amount',
  'discount_amount',
  'total_amount',
  'tax_invoice_status',
  'tax_process_status',
  'tax_invoice_type',
  'related_invoice_no',
  'related_serial_no',
  'xml_file_key',
];
const tuple = (a) => `(${OWNED.map((c) => `${a}."${c}"`).join(', ')})`;

async function checkDirection(dir, type) {
  const before = await dayCounts(dir);
  const first = await call(`${V1}/portal/sync`, {
    method: 'POST',
    body: { type, dateFrom: DAY, dateTo: DAY },
  });
  check(
    `${dir}: POST portal/sync nhận lệnh`,
    first.status === 201 || first.status === 200,
    `${first.status} ${JSON.stringify(first.raw).slice(0, 200)}`,
  );

  const second = await call(`${V1}/portal/sync`, {
    method: 'POST',
    body: { type, dateFrom: DAY, dateTo: DAY },
  });
  const code = second.raw?.code ?? second.raw?.message?.code ?? second.d?.code;
  check(
    `${dir}: lệnh thứ hai khi đang chạy bị 409 INVOICE_SYNC_RUNNING`,
    second.status === 409 &&
      JSON.stringify(second.raw).includes('INVOICE_SYNC_RUNNING'),
    `${second.status} ${code ?? JSON.stringify(second.raw).slice(0, 200)}`,
  );

  const ms = await waitUntilIdle(dir);
  const after = await dayCounts(dir);
  console.log(
    `  ${dir} ngày ${DAY}: trước V2=${before.v2}/V1=${before.v1}, sau V2=${after.v2}/V1=${after.v1} (${Math.round(ms / 1000)}s)`,
  );
  check(
    `${dir}: V1 = V2 về số hóa đơn trong ngày`,
    after.v1 === after.v2,
    JSON.stringify(after),
  );

  const drift = await q(
    `SELECT count(*)::int AS n FROM finance_invoices f JOIN erp_invoices v ON v.id = f.id
      WHERE f.direction=$1 AND f.invoice_date=$2 AND ${tuple('f')} IS DISTINCT FROM ${tuple('v')}`,
    [dir, DAY],
  );
  check(
    `${dir}: cột Cổng quản V1 = V2`,
    drift[0].n === 0,
    `${drift[0].n} lệch`,
  );

  const missing = await q(
    `SELECT count(*)::int AS n FROM finance_invoices f
      WHERE f.direction=$1 AND f.invoice_date=$2 AND NOT EXISTS (SELECT 1 FROM erp_invoices v WHERE v.id=f.id)`,
    [dir, DAY],
  );
  check(
    `${dir}: mọi HĐ V2 trong ngày có cùng id ở V1`,
    missing[0].n === 0,
    `${missing[0].n} thiếu`,
  );

  const items = await q(
    `SELECT
       (SELECT count(*) FROM finance_invoice_items i JOIN finance_invoices f ON f.id=i.invoice_id WHERE f.direction=$1 AND f.invoice_date=$2)::int AS v2,
       (SELECT count(*) FROM erp_invoice_items i JOIN finance_invoices f ON f.id=i.invoice_id WHERE f.direction=$1 AND f.invoice_date=$2)::int AS v1`,
    [dir, DAY],
  );
  check(
    `${dir}: số dòng hàng V1 = V2 (${items[0].v2})`,
    items[0].v1 === items[0].v2,
    JSON.stringify(items[0]),
  );

  const xml = await q(
    `SELECT count(*) FILTER (WHERE xml_file_key IS NOT NULL)::int AS co_xml, count(*)::int AS tong
       FROM finance_invoices WHERE direction=$1 AND invoice_date=$2 AND source='PORTAL'`,
    [dir, DAY],
  );
  console.log(
    `  ${dir}: XML ${xml[0].co_xml}/${xml[0].tong} hóa đơn nguồn PORTAL`,
  );

  const related = await q(
    `SELECT f.invoice_no, f.tax_invoice_status AS st, f.related_invoice_no,
            (SELECT o.tax_invoice_status FROM finance_invoices o
              WHERE o.direction=f.direction AND o.invoice_no=f.related_invoice_no
                AND o.serial_no IS NOT DISTINCT FROM COALESCE(f.related_serial_no, o.serial_no)
                AND o.invoice_date <= f.invoice_date AND NOT o.is_deleted
              ORDER BY o.invoice_date DESC LIMIT 1) AS goc
       FROM finance_invoices f
      WHERE f.direction=$1 AND f.invoice_date=$2 AND f.tax_invoice_status IN (2,3)`,
    [dir, DAY],
  );
  if (related.length === 0)
    console.log(`  ${dir}: không có HĐ thay thế/điều chỉnh trong ngày`);
  for (const r of related) {
    const expected = r.st === 3 ? 5 : 4;
    check(
      `${dir}: HĐ ${r.invoice_no} (${r.st}) có HĐ gốc ${r.related_invoice_no ?? '?'} ở trạng thái ${expected}`,
      r.related_invoice_no && (r.goc === expected || r.goc === null),
      JSON.stringify(r),
    );
    if (r.related_invoice_no && r.goc === null)
      console.log(`    (HĐ gốc ${r.related_invoice_no} không có trong DB)`);
  }

  // Chạy lại: không sinh bản mới.
  const rerun = await call(`${V1}/portal/sync`, {
    method: 'POST',
    body: { type, dateFrom: DAY, dateTo: DAY },
  });
  check(
    `${dir}: chạy lại nhận lệnh`,
    rerun.status === 201 || rerun.status === 200,
    `${rerun.status}`,
  );
  await waitUntilIdle(dir);
  const again = await dayCounts(dir);
  check(
    `${dir}: chạy lại không sinh hóa đơn mới`,
    again.v2 === after.v2 && again.v1 === after.v1,
    JSON.stringify(again),
  );
  return after.v2;
}

const inCount = await checkDirection('IN', 'purchase');
const outCount = await checkDirection('OUT', 'sold');

const sample = (
  await q(
    `SELECT id, invoice_no FROM finance_invoices WHERE source='PORTAL' AND invoice_date=$1 ORDER BY direction, invoice_no LIMIT 1`,
    [DAY],
  )
)[0];
if (sample) {
  const res = await call(`${V1}/${sample.id}/sync-detail`, {
    method: 'POST',
    body: {},
  });
  check(
    `sync-detail HĐ ${sample.invoice_no} trả bản V1 cùng id`,
    res.status < 300 && res.d?.id === sample.id,
    `${res.status} ${JSON.stringify(res.raw).slice(0, 200)}`,
  );
  const one = await q(
    `SELECT count(*)::int AS n FROM finance_invoices f JOIN erp_invoices v ON v.id=f.id WHERE f.id=$1 AND ${tuple('f')} IS DISTINCT FROM ${tuple('v')}`,
    [sample.id],
  );
  check('sync-detail: V1 = V2 sau đồng bộ chi tiết', one[0].n === 0);
} else {
  console.log(`Ngày ${DAY} không có hóa đơn nguồn PORTAL, bỏ qua sync-detail.`);
}

await db.end();
console.log(
  `\nHĐ trong ngày: IN ${inCount}, OUT ${outCount}. ${failed === 0 ? 'Tất cả PASS' : `${failed} FAIL`}`,
);
process.exit(failed === 0 ? 0 : 1);
