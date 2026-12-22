// Smoke đợt invoices-v2-hardening: sửa luồng nhập XML và PDF gốc NCC trên V2 (route V1 ủy quyền).
// GHI DB và kho file, gọi cổng NCC và API S-Invoice (chỉ đọc file): chỉ chạy khi
// EINVOICE_SMOKE_WRITE=1 và DB đúng tên EINVOICE_SMOKE_DB (mặc định erp_demo).
// Kiểm:
//  A1. XML trùng số nhưng khác ký hiệu -> tạo HĐ mới (khóa định danh).
//  A2. Hai lượt nhập cùng một XML chạy song song -> chỉ một HĐ ở V2 và V1.
//  A3. ZIP quá 500 file -> 400, không ghi gì.
//  A4. Hook PDF gốc chạy sau nhập XML: SSE có stage `pdf` cùng runId của lượt nhập.
//  B1. HĐ bán ra từng lỗi -> tải lại qua S-Invoice thành công, V1 = V2.
//  B2. HĐ mua vào chưa có PDF -> tải qua adapter, V1 = V2 dù thành công hay lỗi.
//  B3. lookup-info đúng dạng.
//  B4. sync-advanced theo một ngày: SSE từng HĐ stage `pdf` + done, gọi chồng -> 409, phiên V1 completed.
//  B5. Tải lên tay: không phải PDF -> 400; PDF -> manual_upload; tải lại không ép -> giữ nguyên.
// Dọn: HĐ giả xóa mềm ở V2 và V1. PDF tải về cho HĐ thật được giữ (là dữ liệu đúng).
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
const api = async (method, path, body) => {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { ...auth, ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};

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
await sleep(1500);
const waitDone = async (runId, timeoutMs = 10_000) => {
  for (let t = 0; t < timeoutMs; t += 250) {
    if (events.some((e) => e.runId === runId && e.stage === 'done')) return true;
    await sleep(250);
  }
  return false;
};

const importXml = (files, runId) => {
  const form = new FormData();
  for (const f of files) form.append('files', new Blob([f.buffer], { type: f.type }), f.name);
  if (runId) form.append('runId', runId);
  return api('POST', '/api/v1/erp-invoices/bulk-import-xml/buyer', form);
};
const mirrorOf = async (id) => {
  const cols = 'pdf_file_key, pdf_source, pdf_error, provider_code, lookup_code, lookup_url';
  const [v2] = await q(`SELECT ${cols} FROM finance_invoices WHERE id = $1`, [id]);
  const [v1] = await q(`SELECT ${cols} FROM erp_invoices WHERE id = $1`, [id]);
  return { v2, v1, same: JSON.stringify(v1) === JSON.stringify(v2) };
};
const fakeIds = [];

// --- XML mẫu: một HĐ IN đã đồng bộ, có XML ---
const [real] = await q(
  `SELECT id, invoice_no, serial_no FROM finance_invoices
    WHERE direction = 'IN' AND is_deleted = false AND xml_file_key IS NOT NULL
      AND invoice_no_normalized IS NOT NULL AND seller_tax_code IS NOT NULL AND serial_no IS NOT NULL
    ORDER BY updated_at DESC LIMIT 1`,
);
const urlBody = (await api('GET', `/api/v1/erp-invoices/${real.id}/download-url?type=xml`)).body;
let xmlBuf = Buffer.from(await (await fetch(urlBody.url ?? urlBody.data?.url ?? urlBody)).arrayBuffer());
if (xmlBuf[0] === 0x50 && xmlBuf[1] === 0x4b) {
  xmlBuf = new AdmZip(xmlBuf).getEntries().find((e) => e.entryName.toLowerCase().endsWith('.xml')).getData();
}
const xmlText = xmlBuf.toString('utf-8');
check('tải XML mẫu', /<SHDon>/i.test(xmlText) && /<KHHDon>/i.test(xmlText), `HĐ ${real.invoice_no}`);

// --- A1. Cùng số, khác ký hiệu: tạo mới ---
const otherSerial = real.serial_no.slice(0, -2) + (real.serial_no.endsWith('ZZ') ? 'YY' : 'ZZ');
const serialXml = xmlText.replace(/<KHHDon>[^<]*<\/KHHDon>/i, `<KHHDon>${otherSerial}</KHHDon>`);
const runA1 = randomUUID();
const a1 = await importXml([{ name: `smoke-serial-${real.invoice_no}.xml`, buffer: Buffer.from(serialXml), type: 'text/xml' }], runA1);
await waitDone(runA1, 120_000);
check('A1 cùng số khác ký hiệu -> tạo mới', a1.status === 201 && a1.body?.created === 1, `${a1.status} ${JSON.stringify(a1.body)?.slice(0, 300)}`);
const [a1Row] = await q(
  `SELECT id FROM finance_invoices WHERE invoice_no = $1 AND serial_no = $2 AND direction = 'IN' AND is_deleted = false`,
  [real.invoice_no, otherSerial],
);
if (a1Row) fakeIds.push(a1Row.id);

// --- A4. Hook PDF gốc sau nhập XML: cùng runId ---
const a1Pdf = events.filter((e) => e.runId === runA1 && e.stage === 'pdf');
check(
  'A4 hook PDF gốc chạy trong lượt nhập (SSE stage pdf, cùng runId) trước done',
  a1Pdf.length > 0 &&
    events.findIndex((e) => e.runId === runA1 && e.stage === 'pdf') <
      events.findIndex((e) => e.runId === runA1 && e.stage === 'done'),
  `${a1Pdf.length} dòng pdf`,
);
if (a1Pdf.length) info(`A4 dòng PDF: ${a1Pdf.map((e) => e.message).join(' | ').slice(0, 200)}`);

// --- A2. Hai lượt nhập cùng file chạy song song ---
const fakeNo = String(90000000 + Math.floor(Math.random() * 9999999));
const fakeXml = Buffer.from(xmlText.replace(/<SHDon>[^<]*<\/SHDon>/i, `<SHDon>${fakeNo}</SHDon>`));
const runs = [randomUUID(), randomUUID()];
const par = await Promise.all(
  runs.map((r) => importXml([{ name: `smoke-par-${fakeNo}.xml`, buffer: fakeXml, type: 'text/xml' }], r)),
);
const created = par.reduce((s, r) => s + (r.body?.created ?? 0), 0);
const parRows = await q(
  `SELECT id FROM finance_invoices WHERE invoice_no = $1 AND direction = 'IN' AND is_deleted = false`,
  [fakeNo],
);
parRows.forEach((r) => fakeIds.push(r.id));
const [{ c: v1Par }] = await q(
  `SELECT count(*)::int AS c FROM erp_invoices WHERE invoice_no = $1 AND direction = 'IN' AND is_deleted = false`,
  [fakeNo],
);
check(
  'A2 nhập song song cùng XML -> đúng 1 HĐ ở V2 và V1',
  par.every((r) => r.status === 201) && created === 1 && parRows.length === 1 && v1Par === 1,
  `status ${par.map((r) => r.status)} created ${created} V2 ${parRows.length} V1 ${v1Par}`,
);

// --- A3. ZIP quá nhiều file ---
const zip = new AdmZip();
for (let i = 0; i < 501; i++) zip.addFile(`f${i}.xml`, Buffer.from('<x/>'));
const before = Number((await q('SELECT count(*) FROM finance_invoices'))[0].count);
const a3 = await importXml([{ name: 'smoke-many.zip', buffer: zip.toBuffer(), type: 'application/zip' }], randomUUID());
const after = Number((await q('SELECT count(*) FROM finance_invoices'))[0].count);
check('A3 ZIP 501 file -> 400, không ghi', a3.status === 400 && before === after, `${a3.status} ${JSON.stringify(a3.body)?.slice(0, 200)}`);

// --- B1. HĐ bán ra từng lỗi -> S-Invoice ---
const [out] = await q(
  `SELECT f.id, f.invoice_no, f.serial_no FROM finance_invoices f
     JOIN sinvoice_configs s ON s.is_active AND s.supplier_tax_code = f.seller_tax_code
    WHERE f.direction = 'OUT' AND f.is_deleted = false AND f.pdf_file_key IS NULL AND f.pdf_source = 'failed'
    ORDER BY f.invoice_date DESC LIMIT 1`,
);
if (!out) {
  info('B1 không còn HĐ bán ra lỗi nào: bỏ qua');
} else {
  const b1 = await api('POST', `/api/v1/erp-invoices/original-pdf/${out.id}/download`);
  const m = await mirrorOf(out.id);
  check(
    `B1 HĐ bán ra ${out.serial_no}${out.invoice_no} tải qua S-Invoice`,
    b1.status === 201 && b1.body?.success === true && m.v2?.pdf_source === 'provider_original' && m.v2?.pdf_file_key === `invoices/pdf/${out.id}.pdf`,
    `${b1.status} ${JSON.stringify(b1.body)}`,
  );
  check('B1 V1 = V2 các cột PDF', m.same, JSON.stringify(m));
}

// --- B2. HĐ mua vào chưa có PDF -> adapter ---
const [inv] = await q(
  `SELECT id, invoice_no, provider_code FROM finance_invoices
    WHERE direction = 'IN' AND is_deleted = false AND pdf_file_key IS NULL AND pdf_source IS NULL
      AND xml_file_key IS NOT NULL AND source <> 'XML'
    ORDER BY invoice_date DESC LIMIT 1`,
);
if (inv) {
  const b2 = await api('POST', `/api/v1/erp-invoices/original-pdf/${inv.id}/download`);
  const m = await mirrorOf(inv.id);
  info(`B2 HĐ ${inv.invoice_no}: success=${b2.body?.success} nguồn=${m.v2?.pdf_source} lỗi=${m.v2?.pdf_error ?? '-'}`);
  check(
    'B2 tải HĐ mua vào: response đúng dạng, DB ghi trạng thái, V1 = V2',
    b2.status === 201 && typeof b2.body?.success === 'boolean' && ['provider_original', 'failed'].includes(m.v2?.pdf_source) && m.same,
    `${b2.status} ${JSON.stringify(b2.body)} ${JSON.stringify(m)}`,
  );

  // --- B3. lookup-info ---
  const b3 = await api('GET', `/api/v1/erp-invoices/original-pdf/${inv.id}/lookup-info`);
  check(
    'B3 lookup-info đúng dạng',
    b3.status === 200 && b3.body?.invoiceId === inv.id && typeof b3.body?.providerCode === 'string' && Array.isArray(b3.body?.hints) && b3.body?.hasXml === true,
    `${b3.status} ${JSON.stringify(b3.body)?.slice(0, 300)}`,
  );
}

// --- B4. sync-advanced một ngày có ít HĐ mua vào cần tải ---
const [day] = await q(
  `SELECT invoice_date::text AS d, count(*)::int AS c FROM finance_invoices
    WHERE direction = 'IN' AND is_deleted = false AND pdf_file_key IS NULL
      AND (pdf_source IS NULL OR pdf_source <> 'failed')
    GROUP BY invoice_date HAVING count(*) BETWEEN 1 AND 3
    ORDER BY invoice_date DESC LIMIT 1`,
);
if (!day) {
  info('B4 không có ngày nào có 1-3 HĐ cần tải: bỏ qua');
} else {
  const runB4 = randomUUID();
  const body = { companyTaxCode: '0000000000', syncType: 'purchase', fromDate: day.d, toDate: day.d, includeFailed: false, runId: runB4 };
  const b4 = await api('POST', '/api/v1/erp-invoices/original-pdf/sync-advanced', body);
  const b4b = await api('POST', '/api/v1/erp-invoices/original-pdf/sync-advanced', { ...body, runId: randomUUID() });
  check(
    `B4 sync-advanced ngày ${day.d} (${day.c} HĐ) nhận lệnh, trả runId`,
    b4.status === 201 && b4.body?.runId === runB4 && b4.body?.totalFound === day.c,
    `${b4.status} ${JSON.stringify(b4.body)}`,
  );
  check('B4 gọi chồng cùng chiều -> 409', b4b.status === 409, `${b4b.status} ${JSON.stringify(b4b.body)}`);
  const doneB4 = await waitDone(runB4, 240_000);
  const lines = events.filter((e) => e.runId === runB4 && e.stage === 'pdf' && e.invoiceId);
  check('B4 SSE: mỗi HĐ một dòng pdf, có done', doneB4 && lines.length === day.c, `done=${doneB4} dòng=${lines.length}/${day.c}`);
  lines.forEach((e) => info(`B4 ${e.currentItem}: ${e.message}`.slice(0, 200)));
  await sleep(500);
  const st = await api('GET', `/api/v1/erp-invoices/original-pdf/sync-status/${b4.body?.syncId}`);
  check(
    'B4 phiên V1 completed, số đếm khớp',
    st.body?.status === 'completed' && st.body.totalPdfSuccess + st.body.totalPdfFailed === day.c,
    JSON.stringify(st.body),
  );
}

// --- B5. Tải lên tay trên HĐ giả ---
const target = parRows[0]?.id;
if (target) {
  const upload = (buf, name) => {
    const form = new FormData();
    form.append('file', new Blob([buf], { type: 'application/pdf' }), name);
    return api('POST', `/api/v1/erp-invoices/original-pdf/${target}/manual-upload`, form);
  };
  const bad = await upload(Buffer.from('not a pdf at all'), 'x.pdf');
  check('B5 tải lên không phải PDF -> 400', bad.status === 400, String(bad.status));
  const ok = await upload(Buffer.from('%PDF-1.4\n%smoke manual\n'), 'manual.pdf');
  const m = await mirrorOf(target);
  check(
    'B5 tải lên PDF -> manual_upload ở V2 và V1',
    ok.status === 201 && m.v2?.pdf_source === 'manual_upload' && m.same,
    `${ok.status} ${JSON.stringify(m)}`,
  );
  const again = await api('POST', `/api/v1/erp-invoices/original-pdf/${target}/download`);
  const m2 = await mirrorOf(target);
  check('B5 tải lại không ép -> giữ PDF tải tay', again.body?.success === true && m2.v2?.pdf_source === 'manual_upload', JSON.stringify(again.body));
}

// --- Dọn HĐ giả ---
for (const id of fakeIds) {
  await q('UPDATE finance_invoices SET is_deleted = true WHERE id = $1', [id]);
  await q('UPDATE erp_invoices SET is_deleted = true WHERE id = $1', [id]);
}
console.log(`[dọn] xóa mềm ${fakeIds.length} HĐ giả ở V2 và V1 trên ${dbName}`);

sseAbort.abort();
await db.end();
console.log(failed === 0 ? 'SMOKE PASS' : `SMOKE FAIL (${failed})`);
process.exit(failed === 0 ? 0 : 1);
