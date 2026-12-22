// Smoke adapter PDF gốc VinFast (KINDU-5260): tra theo Fkey + OCR captcha cục bộ.
// GHI DB và kho file, gọi cổng VinFast thật: chỉ chạy khi EINVOICE_SMOKE_WRITE=1 và DB đúng
// tên EINVOICE_SMOKE_DB (mặc định erp_demo). Không bao giờ chạy trên production.
// Kiểm:
//  V1. Tải PDF gốc cho tối đa VINFAST_SMOKE_LIMIT (mặc định 5, tối đa 10) HĐ VinFast có XML, chưa có PDF
//      (ưu tiên HĐ từng lỗi `manual`, bỏ HĐ có XML không đọc được trên kho): HĐ có XML phần lớn tải được,
//      không còn lỗi `manual`. HĐ thiếu XML trên kho chỉ in INFO.
//  V2. lookup-info của HĐ VinFast trả NCC VINFAST và link SearchByFkey.
// Env: E2E_API_URL, E2E_PASSWORD, E2E_ADMIN_EMAIL (mặc định ai-test-admin), SMOKE_DATABASE_URL.
import pg from 'pg';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
const DB_URL = process.env.SMOKE_DATABASE_URL;
const EXPECT_DB = process.env.EINVOICE_SMOKE_DB ?? 'erp_demo';
const LIMIT = Math.min(Number(process.env.VINFAST_SMOKE_LIMIT ?? 5) || 5, 10);
const SYNC = '/api/v2/einvoice-sync-finance';
const VINGROUP = ['0202357718', '0108926276', '0108927926'];

if (!PASSWORD || !DB_URL || process.env.EINVOICE_SMOKE_WRITE !== '1') {
  console.error(
    'Cần E2E_PASSWORD, SMOKE_DATABASE_URL và EINVOICE_SMOKE_WRITE=1 (smoke này ghi DB, kho file và gọi cổng VinFast).',
  );
  process.exit(2);
}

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
console.log(`[DB] ${dbName} · API ${BASE} · tối đa ${LIMIT} HĐ`);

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
const loginBody = await login.json();
const token =
  loginBody.accessToken ??
  loginBody.access_token ??
  loginBody.data?.accessToken;
const api = async (method, path) => {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};

const picks = await q(
  `SELECT id, serial_no, invoice_no, pdf_fail_kind FROM finance_invoices
    WHERE direction = 'IN' AND is_deleted = false AND seller_tax_code = ANY($1)
      AND xml_file_key IS NOT NULL AND pdf_file_key IS NULL
      AND coalesce(pdf_error, '') NOT LIKE '%không đọc được tệp XML%'
    ORDER BY (pdf_fail_kind = 'manual') DESC NULLS LAST, invoice_date DESC
    LIMIT $2`,
  [VINGROUP, LIMIT],
);
if (!picks.length) {
  console.log('INFO không còn HĐ VinFast có XML mà chưa có PDF');
  await db.end();
  process.exit(0);
}

// --- V2: lookup-info ---
const li = await api(
  'GET',
  `${SYNC}/original-pdf/invoices/${picks[0].id}/lookup-info`,
);
const liData = li.body?.data ?? li.body;
check(
  'V2 lookup-info nhận VINFAST, link SearchByFkey',
  li.status === 200 &&
    liData?.providerCode === 'VINFAST' &&
    String(liData?.lookupUrl ?? '').includes('/HomVinNoLogin/SearchByFkey'),
  JSON.stringify({
    status: li.status,
    providerCode: liData?.providerCode,
    lookupUrl: liData?.lookupUrl,
  }),
);

// --- V1: tải PDF gốc ---
const results = [];
for (const inv of picks) {
  const started = Date.now();
  const r = await api(
    'POST',
    `${SYNC}/original-pdf/invoices/${inv.id}/download`,
  );
  const [row] = await q(
    'SELECT pdf_source, pdf_fail_kind, pdf_error, pdf_file_key FROM finance_invoices WHERE id = $1',
    [inv.id],
  );
  const ok = row.pdf_source === 'provider_original' && !!row.pdf_file_key;
  // XML thiếu trên kho (dữ liệu môi trường) thì adapter không tra được: không tính vào tỷ lệ.
  const noXml =
    !ok && String(row.pdf_error ?? '').includes('không đọc được tệp XML');
  results.push({ ok, kind: row.pdf_fail_kind, noXml });
  console.log(
    `  ${inv.serial_no}/${inv.invoice_no} (trước: ${inv.pdf_fail_kind ?? '-'}) -> HTTP ${r.status} ` +
      `${ok ? 'PDF gốc' : `${row.pdf_fail_kind}: ${row.pdf_error}`} · ${Date.now() - started} ms`,
  );
}
const tried = results.filter((r) => !r.noXml);
const success = tried.filter((r) => r.ok).length;
if (results.length > tried.length)
  console.log(
    `INFO ${results.length - tried.length} HĐ thiếu XML trên kho, bỏ khỏi tỷ lệ`,
  );
if (!tried.length) {
  console.log(
    'INFO không có HĐ nào có XML trên kho trong lượt này, bỏ qua kiểm V1',
  );
} else {
  check(
    `V1 tải được PDF gốc ${success}/${tried.length} HĐ có XML (cần ≥ 60%)`,
    success >= Math.ceil(tried.length * 0.6),
  );
  check(
    'V1 HĐ có XML không còn lỗi manual',
    !tried.some((r) => r.kind === 'manual'),
    JSON.stringify(tried),
  );
}

await db.end();
console.log(failed ? `\n${failed} FAIL` : '\nALL PASS');
process.exit(failed ? 1 : 0);
