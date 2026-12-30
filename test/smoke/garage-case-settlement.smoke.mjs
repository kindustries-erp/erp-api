// Smoke thanh toán theo khoản của phiếu dịch vụ garage (KINDU-6622): đọc theo phiếu, gợi ý sao kê, chạy thử, thu từ
// sao kê kèm hóa đơn trong một lệnh, gửi lặp, vượt số nợ, bổ sung sao kê cho phiếu tiền đã có, gỡ, hủy phiếu.
// KINDU-6640: sửa tiền, gỡ, gắn, hủy, lập phiếu bằng route của trang Thu chi cho cùng kết quả; hai lệnh song song.
// CÓ GHI DB nên cần CASE_SETTLEMENT_SMOKE_WRITE=1; chỉ chạy trên dev/demo, KHÔNG staging hay production.
// Mỗi lần chỉ thu 1.000 đ. Cuối bài hủy phiếu, gỡ hóa đơn, gỡ liên kết vừa tạo rồi so với trạng thái đầu; sổ cấn
// trừ và phiếu chỉ thêm dòng nên còn phiếu đã hủy, dòng đã đảo (không còn hiệu lực).
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_ADMIN_EMAIL (mặc định ai-test-admin), E2E_PASSWORD (bắt buộc).
import { randomUUID } from 'node:crypto';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD || process.env.CASE_SETTLEMENT_SMOKE_WRITE !== '1') {
  console.error(
    'Cần E2E_PASSWORD và CASE_SETTLEMENT_SMOKE_WRITE=1 (có ghi DB).',
  );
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
    text: JSON.stringify(data)?.slice(0, 400),
  };
}

const ROOT = '/case-settlement-process-garage';
const AMOUNT = 1000;
const read = async (caseId) => (await call('GET', `${ROOT}/cases/${caseId}`)).d;
/** Bản chụp để so trước và sau: phiếu thử đã hủy vẫn nằm trong `otherVouchers` nên bỏ ra. */
const snapshot = (state) =>
  JSON.stringify({
    ...state,
    otherVouchers: state.otherVouchers.filter((v) => v.status !== 'CANCELLED'),
  });
const settle = (body, key) => call('POST', `${ROOT}/settle`, body, key);
const release = (body) => call('POST', `${ROOT}/release`, body);
const statementsOf = async (debtId, extra = '') =>
  await call(
    'GET',
    `${ROOT}/debts/${debtId}/statement-candidates?page=1&pageSize=20${extra}`,
  );
const types = (r) => (r.d?.data?.effects ?? []).map((e) => e.type);

const VOUCHERS = '/cashflow-garage/vouchers';
const codes = (r) => (r.d?.issues ?? []).map((i) => i.code).join();

/** Khoản còn nợ, chưa có tiền lẫn hóa đơn, có sao kê và hóa đơn (chưa gắn phiếu) để thử. */
async function findDebt() {
  const free = [];
  let found = null;
  for (let page = 1; page <= 3; page += 1) {
    const items =
      (await call('GET', `/cases-garage?page=${page}&pageSize=50`)).d?.items ??
      [];
    // Đọc 6 phiếu một lượt cho nhanh mà không dồn tải lên API.
    for (let i = 0; i < items.length; i += 6) {
      const states = await Promise.all(
        items.slice(i, i + 6).map((c) => read(c.id)),
      );
      for (const state of states) {
        const line = state?.lines?.find(
          (l) =>
            l.direction === 'RECEIVABLE' &&
            l.outstanding > AMOUNT * 2 &&
            !l.vouchers.length &&
            l.missingInvoice > AMOUNT * 2,
        );
        if (!line || state.lines.some((l) => l.invoices.length)) continue;
        free.push({ caseId: state.caseId, line, state });
        const [invoices, statements] = await Promise.all([
          call('GET', `/debt-invoices-garage/debts/${line.debtId}/candidates`),
          statementsOf(line.debtId),
        ]);
        if (!statements.ok) throw new Error(`Gợi ý sao kê: ${statements.text}`);
        const invoice = invoices.d?.items?.find(
          (v) => !v.linkedToCase && v.remaining > AMOUNT,
        );
        const statement = statements.d.items.find(
          (v) => v.selectable && v.remainingAmount > AMOUNT * 2,
        );
        if (invoice && statement && !found) {
          found = { id: state.caseId, line, invoice, statement, state };
        }
        // Phiếu dịch vụ thứ hai để thử hai lệnh song song trên cùng dòng sao kê.
        const other = free.find((f) => found && f.caseId !== found.id);
        if (other) return { ...found, other };
      }
    }
    if (items.length < 50) break;
  }
  return found;
}

const t = await findDebt();
if (!t) {
  console.error('Không có khoản phù hợp để thử.');
  process.exit(1);
}
const { id: caseId, line, invoice, statement } = t;
const { debtId } = line;
const now = async () =>
  (await read(caseId)).lines.find((l) => l.debtId === debtId);
const body = {
  debtId,
  payment: { kind: 'STATEMENT', statementId: statement.id, amount: AMOUNT },
  invoices: [{ invoiceId: invoice.invoiceId, amount: AMOUNT }],
  note: 'Smoke tự dọn',
};

try {
  const preview = await settle({ ...body, dryRun: true });
  check(
    'chạy thử không ghi',
    preview.ok && preview.d.dryRun && !(await now()).vouchers.length,
    preview.text,
  );
  const over = await settle({
    debtId,
    payment: { ...body.payment, amount: line.outstanding + 1 },
  });
  check('vượt số còn nợ bị chặn', over.status === 400, over.text);

  const key = randomUUID();
  const made = await settle(body, key);
  check(
    'một lệnh ghi đủ phiếu, sao kê, hóa đơn, cấn trừ',
    made.ok &&
      types(made).join() ===
        'VOUCHER_CREATED,INVOICE_ALLOCATED,STATEMENT_NETTED',
    made.text,
  );
  check(
    'xem trước khớp kết quả lưu',
    types(preview).join() === types(made).join() &&
      preview.d?.data?.outstandingAfter === made.d?.data?.outstandingAfter,
    `${preview.text} | ${made.text}`,
  );
  const again = await settle(body, key);
  const state = await now();
  check(
    'gửi lặp không tạo phiếu thứ hai',
    again.ok && again.d.replayed && state.vouchers.length === 1,
    again.text,
  );
  check(
    'nợ giảm đúng số thu, phiếu có sao kê và hóa đơn',
    state.outstanding === line.outstanding - AMOUNT &&
      state.vouchers[0]?.statement?.id === statement.id &&
      state.invoicedAmount === AMOUNT,
    JSON.stringify(state).slice(0, 400),
  );
  const voucherId = state.vouchers[0]?.id;

  const unlink = await release({ debtId, voucherId });
  const unlinked = await now();
  check(
    'gỡ sao kê: gỡ luôn phần cấn, nợ không đổi',
    unlink.ok &&
      types(unlink).includes('STATEMENT_UNNETTED') &&
      unlinked.outstanding === state.outstanding &&
      unlinked.vouchers[0]?.needsStatement,
    unlink.text,
  );
  const found = await statementsOf(debtId, `&voucherId=${voucherId}`);
  check('gợi ý sao kê cho phiếu đã có', found.ok, found.text);
  const relink = await settle({
    debtId,
    payment: { kind: 'VOUCHER', voucherId, statementId: statement.id },
  });
  const relinked = await now();
  check(
    'bổ sung sao kê: không sinh phiếu, nợ không đổi, tự cấn hóa đơn',
    relink.ok &&
      types(relink).join() === 'STATEMENT_LINKED,STATEMENT_NETTED' &&
      relinked.vouchers.length === 1 &&
      relinked.outstanding === state.outstanding,
    relink.text,
  );

  // Route của trang Thu chi.
  const remaining = async () =>
    (await statementsOf(debtId)).d.items.find((s) => s.id === statement.id)
      ?.remainingAmount;
  const splitOf = (target, amount) => ({
    caseId: target.caseId,
    amount,
    debtLines: [
      {
        partyType: target.line.partyType,
        partyKey: target.line.partyKey ?? '',
        amount,
      },
    ],
  });
  const mine = { caseId, line };
  const patch = (amount) =>
    call('PATCH', `${VOUCHERS}/${voucherId}`, {
      amount,
      caseSplits: [splitOf(mine, amount)],
    });
  const receipt = (target) => ({
    voucherType: 'RECEIPT',
    status: 'PAID',
    amount: AMOUNT,
    transDate: statement.transDate?.slice(0, 10) ?? '2026-12-29',
    paymentMethod: 'Chuyển khoản',
    paymentContent:
      target.line.partyType === 'INSURER'
        ? '3. BH thanh toán'
        : '1. KH thanh toán',
    partnerName: 'Smoke tự dọn',
    payerType: target.line.partyType === 'INSURER' ? 'BH' : 'KH',
    managementVoucherId: statement.id,
    caseSplits: [splitOf(target, AMOUNT)],
  });
  const less = await patch(600);
  check(
    'Thu chi giảm tiền: gỡ phần cấn thừa',
    less.ok && codes(less).includes('NETTING_RELEASED'),
    less.text,
  );
  const more = await patch(AMOUNT);
  const patched = await now();
  check(
    'Thu chi tăng tiền lại: cấn phần thiếu, tab không báo thiếu',
    more.ok &&
      codes(more).includes('NETTING_ADDED') &&
      !patched.todo.includes('NETTING'),
    `${more.text} ${patched.todo}`,
  );
  const off = await call('DELETE', `${VOUCHERS}/${voucherId}/management-link`);
  const on = await call('POST', `${VOUCHERS}/${voucherId}/management-link`, {
    managementVoucherId: statement.id,
  });
  check(
    'Thu chi gỡ rồi gắn lại sao kê: phần cấn đi theo',
    codes(off).includes('NETTING_RELEASED') &&
      codes(on).includes('NETTING_ADDED'),
    `${off.text} | ${on.text}`,
  );
  const dry = await call('POST', `${VOUCHERS}/${voucherId}/cancel`, {
    dryRun: true,
  });
  const kept = await now();
  const cancelled = await call('POST', `${VOUCHERS}/${voucherId}/cancel`, {});
  const after = await now();
  check(
    'Thu chi hủy phiếu: xem trước khớp, nợ và sao kê trở lại, hóa đơn của khoản giữ nguyên',
    kept.vouchers.length === 1 &&
      codes(dry) === codes(cancelled) &&
      codes(cancelled).includes('NETTING_RELEASED') &&
      after.outstanding === line.outstanding &&
      after.invoicedAmount === AMOUNT &&
      (await remaining()) === statement.remainingAmount,
    `${dry.text} | ${cancelled.text}`,
  );
  const again2 = randomUUID();
  const made2 = await call('POST', VOUCHERS, receipt(mine), again2);
  await call('POST', VOUCHERS, receipt(mine), again2);
  const same = await now();
  check(
    'Thu chi lập phiếu có sao kê: cùng kết quả với cửa sổ thu tiền, gửi lặp không cấn hai lần',
    made2.ok &&
      codes(made2).includes('NETTING_ADDED') &&
      same.vouchers.length === 1 &&
      same.outstanding === state.outstanding &&
      same.vouchers[0].statement?.id === statement.id &&
      same.todo.join() === state.todo.join(),
    `${made2.text} ${JSON.stringify(same).slice(0, 300)}`,
  );
  if (t.other) {
    // Hai phiếu dịch vụ, chung một dòng sao kê: hủy bên này trong lúc lập bên kia, rồi đổi chiều.
    const ids = { mine: same.vouchers[0].id, other: null };
    const fails = [];
    for (let round = 0; round < 3; round += 1) {
      const [gone, came] = round % 2 ? ['other', 'mine'] : ['mine', 'other'];
      const target = came === 'mine' ? mine : t.other;
      const [a, b] = await Promise.all([
        call('POST', `${VOUCHERS}/${ids[gone]}/cancel`, {}),
        call('POST', VOUCHERS, receipt(target)),
      ]);
      if (!a.ok || !b.ok) fails.push(a.text, b.text);
      ids[came] = b.d?.data?.id;
    }
    check('hai lệnh song song chung dòng sao kê', !fails.length, fails.join());
  } else check('có phiếu dịch vụ thứ hai để thử song song', false);
} finally {
  if (t.other) {
    const { debtId: otherDebt } = t.other.line;
    const rest = (await read(t.other.caseId)).lines.find(
      (l) => l.debtId === otherDebt,
    );
    for (const v of rest.vouchers) {
      await call('POST', `${VOUCHERS}/${v.id}/cancel`, {});
    }
    check(
      'phiếu dịch vụ thứ hai trở lại như trước',
      snapshot(await read(t.other.caseId)) === snapshot(t.other.state),
    );
  }
  const left = await now();
  for (const v of left.vouchers) {
    const r = await release({ debtId, voucherId: v.id, cancelVoucher: true });
    check(
      'hủy phiếu: nợ tăng lại',
      r.ok && r.d.data.outstandingAfter === line.outstanding,
      r.text,
    );
  }
  if (left.invoices.length) {
    const r = await release({
      debtId,
      allocationIds: left.invoices.map((i) => i.id ?? i.allocationId),
    });
    check('gỡ hóa đơn khỏi khoản', r.ok, r.text);
  }
  const links = (await call('GET', `/cases-garage/${caseId}/linked-invoices`))
    .d;
  const rows = Array.isArray(links) ? links : (links?.items ?? []);
  const link = rows.find(
    (r) => (r.invoiceId ?? r.invoice?.id) === invoice.invoiceId,
  );
  if (link) {
    const r = await call(
      'DELETE',
      `/cases-garage/${caseId}/linked-invoices/${link.id}`,
    );
    check('gỡ hóa đơn khỏi phiếu', r.ok, r.text);
  }
  const end = await read(caseId);
  check(
    'dữ liệu trở lại như trước',
    snapshot(end) === snapshot(t.state),
    JSON.stringify(end).slice(0, 500),
  );
  const line2 = (await statementsOf(debtId)).d?.items?.find(
    (s) => s.id === statement.id,
  );
  check(
    'sao kê còn nguyên số tiền',
    line2?.remainingAmount === statement.remainingAmount,
    JSON.stringify(line2),
  );
}

const failed = results.filter((ok) => !ok).length;
console.log(`${results.length - failed}/${results.length} PASS`);
process.exit(failed ? 1 : 0);
