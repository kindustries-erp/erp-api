/**
 * Smoke đối soát sao kê và hóa đơn trên web: mở phiên, điền một khoản cho hai hóa đơn và đổi ghi chú, kiểm tra, áp,
 * hoàn tác. Ghi DB rồi trả lại như cũ; chỉ chạy trên DB dev.
 * Chạy: E2E_PASSWORD=... NETOFF_SMOKE_WRITE=1 node test/smoke/finance-web-reconciliation.smoke.mjs
 */
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD || process.env.NETOFF_SMOKE_WRITE !== '1') {
  console.error('Cần E2E_PASSWORD và NETOFF_SMOKE_WRITE=1 (smoke này ghi DB).');
  process.exit(2);
}
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` ${detail}`}`);
};
const json = { 'Content-Type': 'application/json' };
const login = await fetch(`${BASE}/api/v2/auth-sessions/login`, {
  method: 'POST',
  headers: json,
  body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
});
const token = (await login.json()).data?.accessToken;
if (!token) {
  console.error(`login -> ${login.status}`);
  process.exit(1);
}
const ROOT = `${BASE}/api/v2/netoff-flow-finance/reconciliation`;
async function call(path, method = 'GET', body) {
  const started = Date.now();
  const res = await fetch(`${ROOT}${path}`, {
    method,
    headers: { ...json, Authorization: `Bearer ${token}` },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  return {
    status: res.status,
    ms: Date.now() - started,
    data: data?.data ?? data,
  };
}

const scope = {
  sourceType: 'BANK',
  dateFrom: process.env.SMOKE_FROM ?? '2026-06-01',
  dateTo: process.env.SMOKE_TO ?? '2026-06-30',
};
const opened = await call('/web-sessions', 'POST', scope);
check(
  'mở phiên dưới 5 giây',
  opened.status === 201 && opened.ms < 5000,
  `${opened.status} ${opened.ms}ms`,
);
const view = opened.data;
const S = `/web-sessions/${view.id}`;
const paired = new Set(view.pairs.map((p) => p.sourceId));
const invoices = (direction) =>
  view.invoices.filter(
    (i) => i.direction === direction && i.usable && i.open >= 2000,
  );
const source = view.sources.find(
  (s) =>
    s.date >= scope.dateFrom &&
    s.date <= scope.dateTo &&
    !s.loan &&
    !paired.has(s.id) &&
    s.amount >= 2000 &&
    invoices(s.direction).length > 1,
);
const [a, b] = invoices(source.direction);
const link = (invoice, amount) => ({
  id: `link:${source.id}:${invoice.id}`,
  kind: 'LINK',
  sourceId: source.id,
  invoiceId: invoice.id,
  amount,
});
const note = `smoke ${Date.now()}`;
const rows = [
  link(a, 1000),
  link(b, 1000),
  {
    id: `field:${source.id}:note`,
    kind: 'FIELD',
    sourceId: source.id,
    field: 'note',
    value: note,
  },
];
const saved = await call(`${S}/draft`, 'PUT', { version: view.version, rows });
check('lưu nháp', saved.status === 200, JSON.stringify(saved.data));
const old = await call(`${S}/draft`, 'PUT', {
  version: view.version,
  rows: [],
});
check('bản cũ không đè (409)', old.status === 409, old.status);
const listed = await call('/web-sessions');
check(
  'có trong danh sách đang dở',
  listed.data.some((x) => x.id === view.id && x.filled === 3),
);

const over = await call(`${S}/draft`, 'PUT', {
  version: saved.data.version,
  rows: [link(a, source.amount + 1)],
});
const blocked = await call(`${S}/preview`, 'POST', {
  version: over.data.version,
});
check(
  'cấn vượt bị báo lỗi',
  blocked.data.errors?.length === 1,
  JSON.stringify(blocked.data).slice(0, 300),
);

const again = await call(`${S}/draft`, 'PUT', {
  version: over.data.version,
  rows,
});
const preview = await call(`${S}/preview`, 'POST', {
  version: again.data.version,
});
check(
  'kiểm tra: 3 thay đổi, không lỗi',
  preview.data.changes?.length === 3 && !preview.data.errors.length,
  JSON.stringify(preview.data).slice(0, 400),
);
const applied = await call(`/${preview.data.batchId}/apply`, 'POST', {
  changeIds: preview.data.changes.map((c) => c.id),
});
check('áp', applied.status === 201, JSON.stringify(applied.data).slice(0, 300));
if (applied.status === 201) {
  const after = (await call(S)).data;
  check(
    'nháp tự sạch sau khi áp',
    after.draft.length === 0,
    after.draft.length,
  );
  const fresh = (await call(`${S}/refresh`, 'POST', { version: after.version }))
    .data;
  const mine = fresh.pairs.filter((p) => p.sourceId === source.id);
  check(
    'hai cặp đã vào hệ thống',
    mine.length === 2 && mine.every((p) => p.amount === 1000),
  );
  check(
    'hóa đơn giảm đúng số còn lại',
    fresh.invoices.find((i) => i.id === a.id).open === a.open - 1000,
  );
  check(
    'ghi chú đã đổi',
    fresh.sources.find((s) => s.id === source.id).note === note,
  );
  const undo = await call(`/${preview.data.batchId}/revert`, 'POST', {});
  check(
    'hoàn tác',
    undo.status === 201,
    JSON.stringify(undo.data).slice(0, 300),
  );
  const end = (await call(`${S}/refresh`, 'POST', { version: fresh.version }))
    .data;
  check(
    'trả lại như trước',
    !end.pairs.some((p) => p.sourceId === source.id) &&
      end.sources.find((s) => s.id === source.id).note === source.note,
  );
  const history = await call('/history?sourceType=BANK&limit=5');
  check(
    'lịch sử có lô web, không có phiên đang mở',
    history.data.items.some(
      (x) => x.id === preview.data.batchId && x.channel === 'WEB',
    ) && !history.data.items.some((x) => x.id === view.id),
  );
}
console.log(failed ? `${failed} lỗi` : 'Đạt hết');
process.exit(failed ? 1 : 0);
