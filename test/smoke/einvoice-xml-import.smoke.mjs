// Smoke nhập XML hóa đơn qua route V1 (ủy quyền V2), plan invoices-v2-header-actions Task 1.4.1.
// GHI DB và kho file: chỉ chạy khi EINVOICE_SMOKE_WRITE=1 và DB đúng tên EINVOICE_SMOKE_DB (mặc định erp_demo).
// Kiểm:
//  1. Nhập lại XML thật của một HĐ IN đã đồng bộ -> bỏ qua (DUPLICATE), không sinh bản mới.
//  2. Bản sao XML với số HĐ giả + PDF cùng tên -> tạo mới ở finance_invoices (source XML, có XML/PDF),
//     V1 có cùng id, số dòng hàng V1 = V2; sự kiện SSE cùng runId, có dòng store/done.
//  3. runId sai định dạng -> 400.
// Dọn: HĐ giả được xóa mềm ở cả V2 và V1.
// Env: E2E_API_URL, E2E_PASSWORD, E2E_ADMIN_EMAIL (mặc định ai-test-admin), SMOKE_DATABASE_URL.
import { randomUUID } from 'node:crypto';

import AdmZip from 'adm-zip';
import pg from 'pg';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
const DB_URL = process.env.SMOKE_DATABASE_URL;
const EXPECT_DB = process.env.EINVOICE_SMOKE_DB ?? 'erp_demo';

if (!PASSWORD || !DB_URL || process.env.EINVOICE_SMOKE_WRITE !== '1') {
  console.error(
    'Cần E2E_PASSWORD, SMOKE_DATABASE_URL và EINVOICE_SMOKE_WRITE=1 (smoke này ghi DB và kho file).',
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
console.log(`[DB] ${dbName} · API ${BASE}`);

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
const token = loginBody.accessToken ?? loginBody.access_token ?? loginBody.data?.accessToken;
const auth = { Authorization: `Bearer ${token}` };

// --- SSE: gom mọi sự kiện của kênh portal/progress ---
const events = [];
const sseAbort = new AbortController();
(async () => {
  try {
    const res = await fetch(`${BASE}/api/v1/erp-invoices/portal/progress`, {
      headers: { ...auth, Accept: 'text/event-stream' },
      signal: sseAbort.signal,
    });
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        const data = chunk
          .split('\n')
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim())
          .join('');
        if (!data) continue;
        try {
          events.push(JSON.parse(data));
        } catch {
          /* keep-alive */
        }
      }
    }
  } catch {
    /* abort khi kết thúc */
  }
})();
await new Promise((r) => setTimeout(r, 1500));

const importXml = async (files, runId) => {
  const form = new FormData();
  for (const f of files) form.append('files', new Blob([f.buffer], { type: f.type }), f.name);
  if (runId !== undefined) form.append('runId', runId);
  const res = await fetch(`${BASE}/api/v1/erp-invoices/bulk-import-xml/buyer`, {
    method: 'POST',
    headers: auth,
    body: form,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const waitDone = async (runId) => {
  for (let i = 0; i < 40; i++) {
    if (events.some((e) => e.runId === runId && e.stage === 'done')) return;
    await new Promise((r) => setTimeout(r, 250));
  }
};

// --- Lấy XML thật của một HĐ IN đã đồng bộ ---
const [real] = await q(
  `SELECT id, invoice_no, seller_tax_code FROM finance_invoices
    WHERE direction = 'IN' AND is_deleted = false AND xml_file_key IS NOT NULL
      AND invoice_no_normalized IS NOT NULL AND seller_tax_code IS NOT NULL
    ORDER BY updated_at DESC LIMIT 1`,
);
if (!real) {
  console.error('Không có HĐ IN nào có XML để làm mẫu.');
  process.exit(1);
}
const urlRes = await fetch(
  `${BASE}/api/v1/erp-invoices/${real.id}/download-url?type=xml`,
  { headers: auth },
);
const urlBody = await urlRes.json();
const xmlUrl = urlBody.url ?? urlBody.data?.url ?? urlBody;
let xmlBuf = Buffer.from(await (await fetch(xmlUrl)).arrayBuffer());
if (xmlBuf[0] === 0x50 && xmlBuf[1] === 0x4b) {
  const entry = new AdmZip(xmlBuf)
    .getEntries()
    .find((e) => e.entryName.toLowerCase().endsWith('.xml'));
  xmlBuf = entry.getData();
}
const xmlText = xmlBuf.toString('utf-8');
check('tải XML mẫu', /<SHDon>/i.test(xmlText), `HĐ ${real.invoice_no}`);

// --- 1. Nhập lại XML thật: bỏ qua ---
const countBefore = Number((await q('SELECT count(*) FROM finance_invoices'))[0].count);
const run1 = randomUUID();
const r1 = await importXml([{ name: `real-${real.invoice_no}.xml`, buffer: xmlBuf, type: 'text/xml' }], run1);
await waitDone(run1);
check('nhập lại XML thật -> 201', r1.status === 201, `${r1.status} ${JSON.stringify(r1.body)}`);
check(
  'nhập lại XML thật -> DUPLICATE, không tạo mới',
  r1.body?.created === 0 &&
    r1.body?.skipped?.[0]?.reason === 'DUPLICATE' &&
    r1.body?.runId === run1,
  JSON.stringify(r1.body),
);
const countAfter = Number((await q('SELECT count(*) FROM finance_invoices'))[0].count);
check('không sinh bản ghi mới', countAfter === countBefore, `${countBefore} -> ${countAfter}`);

// --- 2. Bản sao với số HĐ giả + PDF cùng tên: tạo mới ---
const fakeNo = String(90000000 + Math.floor(Math.random() * 9999999));
const fakeXml = xmlText.replace(/<SHDon>[^<]*<\/SHDon>/i, `<SHDon>${fakeNo}</SHDon>`);
const run2 = randomUUID();
const r2 = await importXml(
  [
    { name: `smoke-${fakeNo}.xml`, buffer: Buffer.from(fakeXml), type: 'text/xml' },
    { name: `smoke-${fakeNo}.pdf`, buffer: Buffer.from('%PDF-1.4\n%smoke\n'), type: 'application/pdf' },
  ],
  run2,
);
await waitDone(run2);
check(
  'bản sao số giả -> tạo 1, ghép 1 PDF',
  r2.status === 201 && r2.body?.created === 1 && r2.body?.pdfAttached?.length === 1,
  `${r2.status} ${JSON.stringify(r2.body)}`,
);
const [v2] = await q(
  `SELECT id, source, xml_file_key, pdf_file_key FROM finance_invoices
    WHERE invoice_no = $1 AND direction = 'IN' AND is_deleted = false`,
  [fakeNo],
);
check('V2 có HĐ mới, source XML, có XML + PDF', !!v2 && v2.source === 'XML' && !!v2.xml_file_key && !!v2.pdf_file_key, JSON.stringify(v2));
if (v2) {
  const [v1] = await q('SELECT id, pdf_file_key, xml_file_key FROM erp_invoices WHERE id = $1', [v2.id]);
  check('V1 có cùng id, cùng XML/PDF', !!v1 && v1.xml_file_key === v2.xml_file_key && v1.pdf_file_key === v2.pdf_file_key, JSON.stringify(v1));
  const [{ c: c2 }] = await q('SELECT count(*)::int AS c FROM finance_invoice_items WHERE invoice_id = $1', [v2.id]);
  const [{ c: c1 }] = await q('SELECT count(*)::int AS c FROM erp_invoice_items WHERE invoice_id = $1', [v2.id]);
  check('dòng hàng V1 = V2', c1 === c2 && c2 > 0, `V1 ${c1} / V2 ${c2}`);
}
const runEvents = events.filter((e) => e.runId === run2);
check(
  'SSE cùng runId: có store success và done',
  runEvents.some((e) => e.stage === 'store' && e.level === 'success' && e.invoiceId === v2?.id) &&
    runEvents.some((e) => e.stage === 'done' && e.completed),
  `${runEvents.length} sự kiện`,
);
check('SSE không lẫn lượt khác', events.filter((e) => e.runId === run1).every((e) => e.runId !== run2));

// --- 3. runId sai định dạng ---
const r3 = await importXml([{ name: 'x.xml', buffer: Buffer.from('<x/>'), type: 'text/xml' }], 'not-a-uuid');
check('runId sai -> 400', r3.status === 400, String(r3.status));

// --- Dọn HĐ giả ---
if (v2) {
  await q('UPDATE finance_invoices SET is_deleted = true WHERE id = $1', [v2.id]);
  await q('UPDATE erp_invoices SET is_deleted = true WHERE id = $1', [v2.id]);
  console.log(`[dọn] xóa mềm HĐ giả ${fakeNo} (${v2.id}) ở V2 và V1 trên ${dbName}`);
}

sseAbort.abort();
await db.end();
console.log(failed === 0 ? 'SMOKE PASS' : `SMOKE FAIL (${failed})`);
process.exit(failed === 0 ? 0 : 1);
