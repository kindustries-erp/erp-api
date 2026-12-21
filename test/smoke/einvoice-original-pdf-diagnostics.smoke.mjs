// Smoke đợt invoices-original-pdf-in (KINDU-5213): chẩn đoán lỗi tải PDF gốc, sửa HILO, 409 kèm runId.
// GHI DB và kho file, gọi cổng tra cứu NCC thật: chỉ chạy khi EINVOICE_SMOKE_WRITE=1 và DB đúng
// tên EINVOICE_SMOKE_DB (mặc định erp_demo). Không bao giờ chạy trên production.
// Kiểm:
//  P1. HĐ HILO từng lỗi "không tìm thấy" -> tải lại thành công (lookup_url có / cuối không còn làm hỏng URL).
//  P2. HĐ NCC có captcha (BKAV/Thái Sơn/VNPT) -> lỗi `manual`, ghi pdf_attempted_at, bấm tay không tăng pdf_attempts.
//  P3. lookup-info trả pdfFailKind, pdfAttempts, pdfAttemptedAt.
//  P4. Lượt tải PDF đang giữ khóa -> lượt thứ hai 409 kèm đúng runId của lượt giữ khóa.
// In bảng đếm HĐ mua vào theo NCC × pdf_source × pdf_fail_kind trước và sau.
// Env: E2E_API_URL, E2E_PASSWORD, E2E_ADMIN_EMAIL (mặc định ai-test-admin), SMOKE_DATABASE_URL.
import pg from 'pg';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
const DB_URL = process.env.SMOKE_DATABASE_URL;
const EXPECT_DB = process.env.EINVOICE_SMOKE_DB ?? 'erp_demo';
const SYNC = '/api/v2/einvoice-sync-finance';

if (!PASSWORD || !DB_URL || process.env.EINVOICE_SMOKE_WRITE !== '1') {
  console.error(
    'Cần E2E_PASSWORD, SMOKE_DATABASE_URL và EINVOICE_SMOKE_WRITE=1 (smoke này ghi DB, kho file và gọi cổng NCC).',
  );
  process.exit(2);
}

const sslDisabled = /sslmode=disable|ssl=false/.test(DB_URL);
const db = new pg.Client({
  connectionString: DB_URL.replace(/([?&])sslmode=[^&]*&?/, '$1').replace(/[?&]$/, ''),
  ssl: sslDisabled ? false : { rejectUnauthorized: false },
});
await db.connect();
const q = async (sql, params) => (await db.query(sql, params)).rows;
const dbName = (await q('SELECT current_database() AS db'))[0].db;
if (dbName !== EXPECT_DB || /production/i.test(dbName)) {
  console.error(`DB thực tế là ${dbName}, khác ${EXPECT_DB}: dừng.`);
  process.exit(2);
}
console.log(`[DB] ${dbName} · API ${BASE}`);

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` :: ${detail}`}`);
};
const info = (msg) => console.log(`INFO ${msg}`);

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
const token = loginBody.accessToken ?? loginBody.access_token ?? loginBody.data?.accessToken;
const api = async (method, path, body) => {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};

const breakdown = () =>
  q(`SELECT coalesce(provider_code,'?') AS ncc, coalesce(pdf_source,'chưa tải') AS src,
       coalesce(pdf_fail_kind,'-') AS kind, count(*)::int AS n
     FROM finance_invoices WHERE direction = 'IN' AND is_deleted = false
       AND (pdf_source IS DISTINCT FROM 'provider_original' OR provider_code IS NOT NULL)
     GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`);
const before = await breakdown();

// --- P1: HILO ---
const hilo = await q(
  `SELECT id FROM finance_invoices WHERE direction = 'IN' AND is_deleted = false
     AND provider_code = 'HILO' AND pdf_source = 'failed' ORDER BY invoice_date DESC LIMIT 3`,
);
if (!hilo.length) info('P1 bỏ qua: không còn HĐ HILO lỗi');
for (const { id } of hilo) {
  const r = await api('POST', `${SYNC}/original-pdf/invoices/${id}/download`);
  const [row] = await q(
    'SELECT pdf_source, pdf_fail_kind, pdf_file_key FROM finance_invoices WHERE id = $1',
    [id],
  );
  check(
    `P1 HILO ${id.slice(0, 8)} tải lại được PDF gốc`,
    r.status === 200 && r.body?.success === true && row.pdf_source === 'provider_original' && !row.pdf_fail_kind && !!row.pdf_file_key,
    JSON.stringify({ status: r.status, body: r.body, row }),
  );
}

// --- P2 + P3: NCC có captcha ---
const [cap] = await q(
  `SELECT id, pdf_attempts FROM finance_invoices WHERE direction = 'IN' AND is_deleted = false
     AND provider_code IN ('BKAV', 'THAISON', 'VNPT') AND pdf_source = 'failed'
   ORDER BY invoice_date DESC LIMIT 1`,
);
if (!cap) info('P2 bỏ qua: không có HĐ BKAV/Thái Sơn/VNPT lỗi');
else {
  const startedAt = new Date(Date.now() - 1000);
  const r = await api('POST', `${SYNC}/original-pdf/invoices/${cap.id}/download`);
  const [row] = await q(
    'SELECT pdf_fail_kind, pdf_attempts, pdf_attempted_at FROM finance_invoices WHERE id = $1',
    [cap.id],
  );
  check(
    'P2 NCC có captcha: lỗi manual, ghi lần thử, bấm tay không tăng số lần',
    r.body?.success === false &&
      r.body?.pdfFailKind === 'manual' &&
      row.pdf_fail_kind === 'manual' &&
      row.pdf_attempts === cap.pdf_attempts &&
      new Date(row.pdf_attempted_at) >= startedAt,
    JSON.stringify({ body: r.body, row }),
  );
  const li = await api('GET', `${SYNC}/original-pdf/invoices/${cap.id}/lookup-info`);
  check(
    'P3 lookup-info trả loại lỗi, số lần thử, lần thử gần nhất',
    li.status === 200 &&
      li.body?.pdfFailKind === 'manual' &&
      typeof li.body?.pdfAttempts === 'number' &&
      typeof li.body?.pdfAttemptedAt === 'string',
    JSON.stringify(li.body),
  );
}

// --- P4: 409 kèm runId của lượt giữ khóa ---
const [range] = await q(
  `SELECT min(invoice_date)::text AS f, max(invoice_date)::text AS t FROM (
     SELECT invoice_date FROM finance_invoices WHERE direction = 'IN' AND is_deleted = false
       AND pdf_file_key IS NULL AND pdf_source = 'failed' ORDER BY invoice_date DESC LIMIT 20) x`,
);
if (!range?.f) info('P4 bỏ qua: không có HĐ lỗi để giữ khóa');
else {
  const body = { direction: 'IN', dateFrom: range.f, dateTo: range.t, includeFailed: true };
  const first = await api('POST', `${SYNC}/original-pdf/runs`, body);
  const second = await api('POST', `${SYNC}/original-pdf/runs`, body);
  check(
    'P4 lượt thứ hai 409 kèm đúng runId của lượt giữ khóa',
    (first.status === 200 || first.status === 201) &&
      second.status === 409 &&
      second.body?.runId === first.body?.runId,
    JSON.stringify({ first, second }),
  );
  // Chờ lượt đầu xong để không giữ khóa khi kết thúc smoke.
  for (let i = 0; i < 120; i++) {
    const [run] = await q('SELECT status FROM einvoice_sync_runs_finance WHERE id = $1', [first.body?.runId]);
    if (run && run.status !== 'running') break;
    await new Promise((r) => setTimeout(r, 2000));
  }
}

const after = await breakdown();
const key = (r) => `${r.ncc}|${r.src}|${r.kind}`;
const merged = new Map();
for (const r of before) merged.set(key(r), { ...r, before: r.n, after: 0 });
for (const r of after) merged.set(key(r), { ...(merged.get(key(r)) ?? { ...r, before: 0 }), after: r.n });
console.table([...merged.values()].map(({ ncc, src, kind, before: b, after: a }) => ({ ncc, src, kind, before: b, after: a })));

await db.end();
console.log(failed ? `\n${failed} FAIL` : '\nALL PASS');
process.exit(failed ? 1 : 0);
