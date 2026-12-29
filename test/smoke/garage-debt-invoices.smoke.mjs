// Smoke cấn hóa đơn theo từng khoản công nợ garage (KINDU-6605): đọc theo phiếu, chạy thử, cấn, gửi lặp, vượt số,
// sai chiều, chặn gỡ hóa đơn khỏi phiếu, gỡ cấn; công nợ và số cấn sao kê của hóa đơn không đổi.
// CÓ GHI DB nên cần DEBT_INVOICES_SMOKE_WRITE=1; chỉ chạy trên dev/demo, KHÔNG staging hay production.
// Cuối bài gỡ cấn và gỡ liên kết vừa tạo; sổ cấn trừ chỉ thêm dòng nên còn dòng đã đảo (không còn hiệu lực).
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_ADMIN_EMAIL (mặc định ai-test-admin), E2E_PASSWORD (bắt buộc).
import { randomUUID } from 'node:crypto';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD || process.env.DEBT_INVOICES_SMOKE_WRITE !== '1') {
  console.error('Cần E2E_PASSWORD và DEBT_INVOICES_SMOKE_WRITE=1 (có ghi DB).');
  process.exit(2);
}
const results = [];
const check = (name, ok, detail = '') => {
  results.push(!!ok);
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
const token = (await login.json()).data?.accessToken;
async function call(method, path, body, key = randomUUID()) {
  const r = await fetch(`${BASE}/api/v2${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Idempotency-Key': key,
      'Content-Type': 'application/json',
    },
    body: body && JSON.stringify(body),
  });
  const data = await r.json().catch(() => null);
  return {
    ok: r.ok,
    status: r.status,
    // `FlowResult` của lệnh ghi có sẵn trường `data`, giữ nguyên cả gói.
    d: data?.operation ? data : (data?.data ?? data),
    text: JSON.stringify(data)?.slice(0, 300),
  };
}

const ROOT = '/debt-invoices-garage';
const read = async (caseId) => (await call('GET', `${ROOT}/cases/${caseId}`)).d;
const debtsOf = async (caseId) =>
  JSON.stringify(
    (
      await call(
        'GET',
        `/cashflow-garage/vouchers/case-debt-lines?caseId=${caseId}`,
      )
    ).d,
  );
const cashOf = async (invoiceId) =>
  JSON.stringify(
    (await call('GET', `/netoff-flow-finance/targets/${invoiceId}/allocations`))
      .d,
  );

/** Phiếu có khoản thu cấn được, chưa cấn gì, và hóa đơn chưa gắn vào phiếu để thử. */
async function findCase() {
  for (let page = 1; page <= 5; page += 1) {
    const items =
      (await call('GET', `/cases-garage?page=${page}&pageSize=50`)).d?.items ??
      [];
    for (const c of items) {
      const state = await read(c.id);
      const line = state?.lines?.find(
        (l) => l.direction === 'RECEIVABLE' && l.canAllocate,
      );
      if (!line || state.lines.some((l) => l.allocations.length)) continue;
      const found = await call(
        'GET',
        `${ROOT}/debts/${line.debtId}/candidates`,
      );
      const invoice = found.d?.items?.find((i) => !i.linkedToCase);
      if (invoice) return { id: c.id, line, invoice, state };
    }
    if (items.length < 50) return null;
  }
  return null;
}

const t = await findCase();
if (!t) {
  console.error('Không có phiếu phù hợp để thử.');
  process.exit(1);
}
const { id: caseId, line, invoice } = t;
const amount = Math.min(1000, line.missingAmount, invoice.remaining);
const lines = (value, debtId = line.debtId) => ({
  lines: [{ invoiceId: invoice.invoiceId, debtId, amount: value }],
});
const debtsBefore = await debtsOf(caseId);
const cashBefore = await cashOf(invoice.invoiceId);
let allocationId = null;

try {
  const search = await call(
    'GET',
    `${ROOT}/debts/${line.debtId}/candidates?search=${encodeURIComponent(invoice.code)}`,
  );
  check(
    'tìm theo số hóa đơn',
    search.d?.items?.some((i) => i.invoiceId === invoice.invoiceId),
    search.text,
  );

  const preview = await call('POST', `${ROOT}/allocations`, {
    ...lines(amount),
    dryRun: true,
  });
  check(
    'chạy thử không ghi',
    preview.ok &&
      preview.d.dryRun &&
      !(await read(caseId)).lines.some((l) => l.allocations.length),
    preview.text,
  );
  const over = await call(
    'POST',
    `${ROOT}/allocations`,
    lines(Math.max(line.missingAmount, invoice.remaining) + 1),
  );
  check('vượt số bị chặn', over.status === 400, over.text);

  const payable = t.state.lines.find(
    (l) => l.direction === 'PAYABLE' && l.canAllocate,
  );
  if (payable) {
    const wrong = await call(
      'POST',
      `${ROOT}/allocations`,
      lines(1, payable.debtId),
    );
    check(
      'hóa đơn bán không cấn vào khoản chi',
      wrong.status === 400,
      wrong.text,
    );
  }

  const key = randomUUID();
  const made = await call('POST', `${ROOT}/allocations`, lines(amount), key);
  allocationId = made.d?.data?.created?.[0]?.id ?? null;
  check('cấn hóa đơn', made.ok && allocationId, made.text);
  const again = await call('POST', `${ROOT}/allocations`, lines(amount), key);
  check('gửi lặp không ghi thêm', again.ok && again.d.replayed, again.text);

  const after = (await read(caseId)).lines.find(
    (l) => l.debtId === line.debtId,
  );
  check(
    'khoản nợ có đúng một lần cấn',
    after.allocations.length === 1 && after.invoicedAmount === amount,
    JSON.stringify(after).slice(0, 300),
  );
  check(
    'công nợ không đổi sau khi cấn',
    (await debtsOf(caseId)) === debtsBefore,
  );
  check(
    'số cấn sao kê của hóa đơn không đổi',
    (await cashOf(invoice.invoiceId)) === cashBefore,
  );

  const linked = await linkOf();
  check('hóa đơn tự gắn vào phiếu', !!linked);
  if (linked) {
    const blocked = await call(
      'DELETE',
      `/cases-garage/${caseId}/linked-invoices/${linked.id}`,
    );
    check(
      'còn cấn thì không gỡ khỏi phiếu',
      blocked.status === 409,
      blocked.text,
    );
  }
} finally {
  if (allocationId) {
    const undo = await call('POST', `${ROOT}/allocations/reverse`, {
      allocationIds: [allocationId],
      note: 'Smoke tự dọn',
    });
    check('gỡ cấn', undo.ok, undo.text);
    const linked = await linkOf();
    check('gỡ cấn vẫn giữ hóa đơn trong phiếu', !!linked);
    if (linked) {
      const removed = await call(
        'DELETE',
        `/cases-garage/${caseId}/linked-invoices/${linked.id}`,
      );
      check('gỡ hóa đơn khỏi phiếu sau khi gỡ cấn', removed.ok, removed.text);
    }
  }
  const end = await read(caseId);
  check(
    'dữ liệu trở lại như trước',
    JSON.stringify(end) === JSON.stringify(t.state) &&
      (await debtsOf(caseId)) === debtsBefore,
    JSON.stringify(end).slice(0, 300),
  );
}

async function linkOf() {
  const { d } = await call('GET', `/cases-garage/${caseId}/linked-invoices`);
  const rows = Array.isArray(d) ? d : (d?.items ?? d?.linkedInvoices ?? []);
  return rows.find((r) => (r.invoiceId ?? r.invoice?.id) === invoice.invoiceId);
}

const failed = results.filter((ok) => !ok).length;
console.log(`${results.length - failed}/${results.length} PASS`);
process.exit(failed ? 1 : 0);
