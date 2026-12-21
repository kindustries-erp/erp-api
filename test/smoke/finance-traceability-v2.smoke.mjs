// Smoke sơ đồ chứng từ liên kết của hóa đơn và dòng tiền V2. CHỈ ĐỌC.
// Env: E2E_API_URL, E2E_PASSWORD, E2E_ADMIN_EMAIL (mặc định ai-test-admin),
//      GRAPH_CASHFLOW_IDS (tùy chọn): id dòng tiền cần kiểm thêm, cách nhau dấu phẩy.
//      GRAPH_LATENCY_ID (tùy chọn): id dòng tiền để đo, p95 của 20 lượt phải <= 1 giây.
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD) {
  console.error('Cần E2E_PASSWORD.');
  process.exit(2);
}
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
if (!login.ok) throw new Error(`login ${EMAIL} -> ${login.status}`);
const token = (await login.json()).data?.accessToken;
const get = async (path, auth = true) => {
  const res = await fetch(`${BASE}${path}`, {
    headers: auth ? { Authorization: `Bearer ${token}` } : {},
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, d: json?.data ?? json };
};

const CASH = '/api/v2/cashflow-vouchers-management';
const cashGraph = (id) => get(`${CASH}/${id}/traceability-graph`);
const invoiceGraph = (id) => get(`/api/v2/invoices/${id}/traceability`);

/** Gốc đúng, mọi cạnh nối hai nút có thật và không trùng id. */
function checkGraph(name, g, id, docType) {
  const nodes = g.d?.nodes ?? [];
  const edges = g.d?.edges ?? [];
  const ids = new Set(nodes.map((n) => n.id));
  const root = nodes.find((n) => n.id === id);
  check(
    `${name}: 200, đúng nút gốc`,
    g.status === 200 && g.d.rootId === id && root?.docType === docType,
    `${g.status} ${root?.docType}`,
  );
  check(
    `${name}: nút không trùng, cạnh không hụt đầu`,
    ids.size === nodes.length &&
      edges.every((e) => ids.has(e.source) && ids.has(e.target)),
    `${nodes.length} nút, ${edges.length} cạnh`,
  );
}

const list = await get(`${CASH}?page=1&pageSize=20`);
const listed = (list.d?.items ?? []).map((v) => v.id);
const extra = (process.env.GRAPH_CASHFLOW_IDS ?? '').split(',').filter(Boolean);
check('có dòng tiền để kiểm', listed.length > 0, list.status);
let linkedInvoice;
for (const id of new Set([...extra, ...listed])) {
  const g = await cashGraph(id);
  checkGraph(`dòng tiền ${id}`, g, id, 'BANK_TXN');
  const node = g.d?.nodes?.find(
    (n) => n.docType === 'INVOICE' && !n.restricted && n.depth === 1,
  );
  if (node) linkedInvoice ??= { cash: id, node };
}

if (linkedInvoice) {
  const g = await invoiceGraph(linkedInvoice.node.id);
  checkGraph('hóa đơn nối với dòng tiền', g, linkedInvoice.node.id, 'INVOICE');
  check(
    'sơ đồ hóa đơn thấy ngược lại dòng tiền',
    g.d?.nodes?.some((n) => n.id === linkedInvoice.cash),
  );
} else {
  console.log('SKIP chiều hóa đơn → dòng tiền: không có dòng nào nối hóa đơn');
}

const GHOST = '00000000-0000-4000-8000-000000000000';
for (const [name, g] of [
  ['dòng tiền', await cashGraph(GHOST)],
  ['hóa đơn', await invoiceGraph(GHOST)],
]) {
  check(`${name} không tồn tại: 404`, g.status === 404, g.status);
}
const anon = await get(`${CASH}/${listed[0]}/traceability-graph`, false);
check('chưa đăng nhập: 401', anon.status === 401, anon.status);

if (process.env.GRAPH_LATENCY_ID) {
  const id = process.env.GRAPH_LATENCY_ID;
  await cashGraph(id);
  const ms = [];
  for (let i = 0; i < 20; i++) {
    const t = performance.now();
    await cashGraph(id);
    ms.push(performance.now() - t);
  }
  ms.sort((a, b) => a - b);
  console.log(
    `ms p50 ${ms[9].toFixed(0)} p95 ${ms[18].toFixed(0)} max ${ms[19].toFixed(0)}`,
  );
  check('p95 <= 1 giây', ms[18] <= 1000, ms[18].toFixed(0));
}

console.log(failed ? `\n${failed} FAIL` : '\nTất cả PASS');
process.exit(failed ? 1 : 0);
