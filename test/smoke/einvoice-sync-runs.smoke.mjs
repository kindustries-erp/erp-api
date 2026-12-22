// Smoke theo dõi lượt đồng bộ hóa đơn trên route V2 `api/v2/einvoice-sync-finance` (plan einvoice-sync-runs-v2, Task 4.1.1).
// GHI DB và gọi Cổng thuế thật bằng token đã lưu: chỉ chạy khi EINVOICE_SMOKE_WRITE=1 và DB đúng EINVOICE_SMOKE_DB
// (mặc định erp_demo). API phải tắt cron để không có lượt lạ chen vào.
// Kiểm: lượt ghi vào einvoice_sync_runs_finance và đủ log (seq liền mạch 1..n, khớp SSE runs/stream);
// gọi lần 2 cùng chiều khi đang chạy bị 409 kèm runId; GET runs / runs/:id / runs/:id/lines?afterSeq;
// không token 401; user không có quyền hóa đơn 403 (nếu có tài khoản như vậy); lượt PDF gốc V2 trả runId/total.
// Env: E2E_API_URL, E2E_PASSWORD, E2E_ADMIN_EMAIL (mặc định ai-test-admin), E2E_LIMITED_EMAIL (mặc định ai-test-tao),
//      SMOKE_DATABASE_URL, EINVOICE_SMOKE_DATE (YYYY-MM-DD, ngày cuối, mặc định hôm qua),
//      EINVOICE_SMOKE_DAYS (số ngày đồng bộ tính lùi từ ngày cuối, mặc định 7 để lượt đủ dài kiểm 409),
//      EINVOICE_SMOKE_DIRECTION (mặc định OUT),
//      EINVOICE_SMOKE_TIMEOUT_MS (mặc định 20 phút).
import { randomUUID } from 'node:crypto';

import pg from 'pg';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const LIMITED_EMAIL =
  process.env.E2E_LIMITED_EMAIL ?? 'ai-test-tao@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
const DB_URL = process.env.SMOKE_DATABASE_URL;
const EXPECT_DB = process.env.EINVOICE_SMOKE_DB ?? 'erp_demo';
const DIR = process.env.EINVOICE_SMOKE_DIRECTION ?? 'OUT';
const TIMEOUT = Number(process.env.EINVOICE_SMOKE_TIMEOUT_MS ?? 20 * 60 * 1000);
const DAY =
  process.env.EINVOICE_SMOKE_DATE ??
  new Date(Date.now() + 7 * 3600e3 - 86400e3).toISOString().slice(0, 10);
const DAYS = Math.max(1, Number(process.env.EINVOICE_SMOKE_DAYS ?? 7));
const FROM = new Date(Date.parse(`${DAY}T00:00:00Z`) - (DAYS - 1) * 86400e3)
  .toISOString()
  .slice(0, 10);
const V2 = '/api/v2/einvoice-sync-finance';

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
console.log(`[DB] ${dbName} · ${FROM} → ${DAY} · chiều ${DIR} · API ${BASE}`);

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` :: ${detail}`}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function login(email) {
  const r = await fetch(`${BASE}/api/v2/auth-sessions/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (!r.ok) return null;
  return (await r.json()).data?.accessToken ?? null;
}

const TOKEN = await login(EMAIL);
if (!TOKEN) {
  console.error(`Không đăng nhập được ${EMAIL}`);
  process.exit(1);
}

async function call(path, { method = 'GET', body, token = TOKEN } = {}) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => null);
  return { status: r.status, d: data?.data ?? data, raw: data };
}

/** Nghe SSE runs/stream, gom sự kiện có runId. */
function listen() {
  const events = [];
  const controller = new AbortController();
  const done = (async () => {
    const r = await fetch(`${BASE}${V2}/runs/stream`, {
      headers: { Authorization: `Bearer ${TOKEN}` },
      signal: controller.signal,
    });
    check('SSE runs/stream mở được', r.ok, String(r.status));
    const reader = r.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done: end } = await reader.read();
      if (end) break;
      buf += decoder.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const line = chunk.split('\n').find((l) => l.startsWith('data:'));
        if (!line) continue;
        try {
          const ev = JSON.parse(line.slice(5).trim());
          if (ev.runId) events.push(ev);
        } catch {
          /* ping */
        }
      }
    }
  })().catch(() => undefined);
  return { events, stop: () => controller.abort(), done };
}

const lockKey = (dir) => `einvoice-gdt-sync:${dir}`;
async function isLocked(key) {
  const [{ ok }] = await q('SELECT pg_try_advisory_lock(hashtext($1)) AS ok', [
    key,
  ]);
  if (ok) await q('SELECT pg_advisory_unlock(hashtext($1))', [key]);
  return !ok;
}
async function waitRunFinished(runId) {
  const started = Date.now();
  while (Date.now() - started < TIMEOUT) {
    const [row] = await q(
      'SELECT status FROM einvoice_sync_runs_finance WHERE id = $1',
      [runId],
    );
    if (row && row.status !== 'running') return row.status;
    await sleep(3000);
  }
  throw new Error(`Hết thời gian chờ lượt ${runId}`);
}

// 1. Không token / không quyền
const noAuth = await call(`${V2}/runs`, { token: null });
check(
  'GET runs không token -> 401',
  noAuth.status === 401,
  String(noAuth.status),
);
const limitedToken = await login(LIMITED_EMAIL);
if (limitedToken) {
  // Body rỗng: có quyền thì 400 (validation), không ghi gì; không quyền thì guard trả 403 trước.
  const limited = await call(`${V2}/portal/config`, {
    method: 'PUT',
    token: limitedToken,
    body: {},
  });
  if (limited.status === 403)
    check(`${LIMITED_EMAIL} thiếu quyền -> 403`, true);
  else
    console.log(
      `SKIP ${LIMITED_EMAIL} có quyền sửa hóa đơn (status ${limited.status}), không kiểm được 403`,
    );
} else console.log(`SKIP không đăng nhập được ${LIMITED_EMAIL}`);

// 2. Lượt đồng bộ Cổng: SSE + bảng runs/lines
const sse = listen();
await sleep(1000);
const runId = randomUUID();
const first = await call(`${V2}/portal/sync`, {
  method: 'POST',
  body: { direction: DIR, dateFrom: FROM, dateTo: DAY, runId },
});
check(
  'POST portal/sync nhận lệnh, trả runId',
  [200, 201].includes(first.status) && first.d?.runId === runId,
  `${first.status} ${JSON.stringify(first.raw).slice(0, 200)}`,
);

// Gọi lần 2 ngay: dòng của lượt có thể chưa ghi DB, 409 vẫn phải có runId (recorder giữ lượt trong bộ nhớ).
const second = await call(`${V2}/portal/sync`, {
  method: 'POST',
  body: { direction: DIR, dateFrom: FROM, dateTo: DAY },
});
if (second.status === 409) {
  check(
    'lần 2 cùng chiều -> 409 INVOICE_SYNC_RUNNING kèm runId của lượt đang chạy',
    second.raw?.code === 'INVOICE_SYNC_RUNNING' && second.raw?.runId === runId,
    JSON.stringify(second.raw).slice(0, 200),
  );
  await sleep(1500); // recorder ghi gộp mỗi 1 giây
  if (await isLocked(lockKey(DIR))) {
    const running = await call(`${V2}/runs?status=running&direction=${DIR}`);
    check(
      'GET runs?status=running có lượt đang chạy',
      running.d?.items?.some((r) => r.id === runId) &&
        typeof running.d?.pagination?.total === 'number',
      JSON.stringify(running.raw).slice(0, 200),
    );
  }
} else {
  console.log(
    `SKIP lượt xong trước lần gọi thứ 2 (status ${second.status}), không kiểm được 409`,
  );
  if (second.d?.runId) await waitRunFinished(second.d.runId);
}

const status = await waitRunFinished(runId);
await sleep(1500);
const detail = await call(`${V2}/runs/${runId}`);
check(
  `GET runs/:id: gdt-range, manual, có người chạy, đã kết thúc (${status})`,
  detail.d?.kind === 'gdt-range' &&
    detail.d?.trigger === 'manual' &&
    detail.d?.direction === DIR &&
    Boolean(detail.d?.startedByName) &&
    detail.d?.finishedAt &&
    ['done', 'error'].includes(detail.d?.status),
  JSON.stringify(detail.d).slice(0, 300),
);

const dbLines = await q(
  'SELECT seq FROM einvoice_sync_run_lines_finance WHERE run_id = $1 ORDER BY seq',
  [runId],
);
const seqs = dbLines.map((r) => r.seq);
const contiguous = seqs.every((s, i) => s === i + 1);
check(
  `log trong DB liền mạch 1..${seqs.length} và last_seq khớp`,
  seqs.length > 0 && contiguous && detail.d?.lastSeq === seqs.length,
  `count=${seqs.length} lastSeq=${detail.d?.lastSeq} contiguous=${contiguous}`,
);

sse.stop();
const sseSeqs = [
  ...new Set(sse.events.filter((e) => e.runId === runId).map((e) => e.seq)),
].sort((a, b) => a - b);
check(
  'SSE nhận đủ dòng của lượt, seq trùng với DB',
  sseSeqs.length === seqs.length && sseSeqs.every((s, i) => s === seqs[i]),
  `sse=${sseSeqs.length} db=${seqs.length}`,
);

const all = await call(`${V2}/runs/${runId}/lines?afterSeq=0&pageSize=5000`);
check(
  'GET runs/:id/lines trả đủ, đúng thứ tự',
  all.d?.items?.length === seqs.length &&
    all.d.items.every((l, i) => l.seq === seqs[i]),
  `${all.status} ${all.d?.items?.length}`,
);
const mid = Math.floor(seqs.length / 2);
const tail = await call(`${V2}/runs/${runId}/lines?afterSeq=${mid}`);
check(
  `GET runs/:id/lines?afterSeq=${mid} chỉ trả dòng sau đó`,
  tail.d?.items?.length === seqs.length - mid &&
    tail.d.items.every((l) => l.seq > mid),
  `${tail.d?.items?.length}`,
);
const missing = await call(`${V2}/runs/${randomUUID()}`);
check(
  'GET runs/:id không có -> 404',
  missing.status === 404,
  String(missing.status),
);

// 3. Lượt PDF gốc V2
const pdfRunId = randomUUID();
const pdf = await call(`${V2}/original-pdf/runs`, {
  method: 'POST',
  body: {
    direction: DIR,
    dateFrom: FROM,
    dateTo: DAY,
    includeFailed: false,
    runId: pdfRunId,
  },
});
check(
  'POST original-pdf/runs trả runId, total',
  [200, 201].includes(pdf.status) &&
    pdf.d?.runId === pdfRunId &&
    typeof pdf.d?.total === 'number',
  `${pdf.status} ${JSON.stringify(pdf.raw).slice(0, 200)}`,
);
if (pdf.d?.total > 0) {
  const pdfStatus = await waitRunFinished(pdfRunId);
  const [row] = await q(
    'SELECT kind, trigger, status FROM einvoice_sync_runs_finance WHERE id = $1',
    [pdfRunId],
  );
  check(
    `lượt PDF gốc ghi kind original-pdf (${pdfStatus})`,
    row?.kind === 'original-pdf' && row?.trigger === 'manual',
    JSON.stringify(row),
  );
} else console.log('SKIP không có hóa đơn thiếu PDF gốc trong ngày');

await db.end();
console.log(failed ? `\n${failed} FAIL` : '\nALL PASS');
process.exit(failed ? 1 : 0);
