// Smoke sơ đồ chứng từ liên kết của phiếu dịch vụ V2: phiếu tạo ở V2 mở được sơ đồ, gắn/gỡ hóa đơn thì sơ đồ đổi theo.
// GHI DB: gắn rồi gỡ một hóa đơn, chỉ chạy trên DB dev/demo khi GRAPH_SMOKE_WRITE=1.
// Env: E2E_API_URL, E2E_PASSWORD, E2E_ADMIN_EMAIL (mặc định ai-test-admin),
//      E2E_LIMITED_EMAIL (tùy chọn): tài khoản có quyền GARAGE nhưng không có quyền INVOICES, để kiểm che chứng từ.
import { randomUUID } from 'node:crypto';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD || process.env.GRAPH_SMOKE_WRITE !== '1') {
  console.error('Cần E2E_PASSWORD và GRAPH_SMOKE_WRITE=1 (smoke này ghi DB).');
  process.exit(2);
}
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` :: ${detail}`}`);
};

async function session(email) {
  const r = await fetch(`${BASE}/api/v2/auth-sessions/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (!r.ok) throw new Error(`login ${email} -> ${r.status}`);
  const token = (await r.json()).data?.accessToken;
  return async (path, method = 'GET', body) => {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Idempotency-Key': randomUUID(),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, d: json?.data ?? json };
  };
}

const CASES = '/api/v2/cases-garage';
const call = await session(EMAIL);
const graphOf = (id, as = call) => as(`${CASES}/${id}/traceability-graph`);

const items = [];
for (let page = 1, total = 1; items.length < total; page++) {
  const { d } = await call(`${CASES}?page=${page}&pageSize=100`);
  if (!d?.items?.length) break;
  items.push(...d.items);
  total = d.pagination?.total ?? items.length;
}
const native = items.filter((c) => c.origin === 'NATIVE');
check('có phiếu tạo ở V2 để thử', native.length > 0, `${items.length} phiếu`);
for (const c of native) {
  const g = await graphOf(c.id);
  const root = g.d?.nodes?.find((n) => n.id === c.id);
  check(
    `phiếu V2 ${c.caseCode}: 200, có nút gốc`,
    g.status === 200 && g.d.rootId === c.id && root?.isCurrent === true,
    `${g.status}`,
  );
}

const invoices = await call(
  '/api/v2/invoices?direction=OUT&page=1&pageSize=50',
);
const invoice = invoices.d?.items?.find((i) => !i.settlementOrder);
// Phiếu OJ bỏ qua vì gắn hóa đơn làm đổi cờ công nợ.
const target = native.find((c) => c.classification !== 'OJ');
check('có hóa đơn và phiếu để gắn thử', !!invoice && !!target, invoices.status);

if (invoice && target) {
  const linked = async () =>
    (await call(`${CASES}/${target.id}/linked-invoices`)).d?.items ?? [];
  const before = await linked();
  const hasInvoice = (g) => g.d?.nodes?.some((n) => n.id === invoice.id);
  const edgeId = `e-case-${target.id}-inv-${invoice.id}`;
  if (before.some((l) => l.invoiceId === invoice.id)) {
    throw new Error('Hóa đơn thử đã gắn sẵn vào phiếu, không chạy tiếp.');
  }
  try {
    const add = await call(`${CASES}/${target.id}/linked-invoices`, 'POST', {
      items: [{ invoiceId: invoice.id, linkType: 'OUT' }],
    });
    check('gắn hóa đơn', add.status < 300, add.status);
    const g = await graphOf(target.id);
    check('sơ đồ có hóa đơn vừa gắn', hasInvoice(g));
    check(
      'cạnh phiếu → hóa đơn đúng id và loại',
      g.d?.edges?.some(
        (e) => e.id === edgeId && e.relationType === 'INVOICED_FROM',
      ),
    );
    if (process.env.E2E_LIMITED_EMAIL) {
      const limited = await session(process.env.E2E_LIMITED_EMAIL);
      const m = await graphOf(target.id, limited);
      const node = m.d?.nodes?.find((n) => n.id === invoice.id);
      check(
        'thiếu quyền hóa đơn thì nút bị che, không lộ số',
        node?.restricted === true && node.docNo === '***' && !node.amount,
        `${m.status} restricted=${node?.restricted}`,
      );
    } else {
      console.log('SKIP che theo quyền: chưa đặt E2E_LIMITED_EMAIL');
    }
  } finally {
    for (const row of await linked()) {
      if (row.invoiceId !== invoice.id) continue;
      const id = row.id;
      const del = await call(
        `${CASES}/${target.id}/linked-invoices/${id}`,
        'DELETE',
      );
      check('gỡ hóa đơn', del.status < 300, del.status);
    }
  }
  check('sơ đồ hết hóa đơn vừa gỡ', !hasInvoice(await graphOf(target.id)));
  check('số hóa đơn về như cũ', (await linked()).length === before.length);
}

console.log(failed ? `\n${failed} FAIL` : '\nTất cả PASS');
process.exit(failed ? 1 : 0);
