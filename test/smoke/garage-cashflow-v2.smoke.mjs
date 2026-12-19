// Smoke trang thu chi garage V2 (`/api/v2/cashflow-garage/vouchers`). CÓ GHI DB: tạo phiếu thử rồi hủy
// (hủy là soft, phiếu ở lại trạng thái CANCELLED, phần trừ nợ được đảo). Chỉ chạy trên DB test, không chạy production.
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_ADMIN_EMAIL (mặc định ai-test-admin), E2E_PASSWORD.
import { randomUUID } from 'node:crypto';
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD) {
  console.error('Thiếu E2E_PASSWORD.');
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
const TOKEN = (await login.json()).data?.accessToken;

/** Lệnh ghi phiếu trả `FlowResult`: `d` là dòng phiếu (`data`), phần còn lại đọc ở `raw`. */
async function call(path, method = 'GET', body, key = randomUUID()) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': key,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => null);
  return {
    status: r.status,
    ok: r.ok,
    d: data?.data ?? data,
    raw: data,
    message: JSON.stringify(data?.message ?? '').slice(0, 200),
  };
}

const V2 = '/api/v2/cashflow-garage/vouchers';
const LEDGER = '/api/v2/cashflow-garage/debts/ledger';
const today = new Date().toISOString().slice(0, 10);
const activeTotal = (rows) =>
  (rows ?? [])
    .filter((r) => !r.reversedAt)
    .reduce((s, r) => s + Number(r.amount), 0);
const debtBalance = async (debtId, caseId) => {
  const r = await call(`${LEDGER}?caseId=${caseId}&pageSize=100`);
  const row = (r.d?.items ?? []).find((x) => x.id === debtId);
  return row ? Number(row.balanceAmount) : NaN;
};
const created = [];

try {
  // ---------- A. Đọc ----------
  const list = await call(
    `${V2}?pageSize=5&summary_keys=receiptAmount,paymentAmount`,
  );
  check(
    'A1 list có items, pagination, summaries Thu/Chi',
    list.ok &&
      Array.isArray(list.d?.items) &&
      list.d?.pagination &&
      list.d?.summaries &&
      'receiptAmount' in list.d.summaries &&
      'paymentAmount' in list.d.summaries,
    `${list.status} ${list.message}`,
  );
  const dash = await call('/api/v2/cashflow-garage/overview');
  const metrics = dash.d?.metrics ?? {};
  check(
    'A2 overview đủ 7 số, ròng = thu − chi',
    dash.ok &&
      [
        'receiptPaid',
        'paymentPaid',
        'netPaid',
        'receiptExpected',
        'paymentExpected',
        'netExpected',
        'voucherCount',
      ].every((k) => typeof metrics[k] === 'number') &&
      metrics.netPaid === metrics.receiptPaid - metrics.paymentPaid,
    `${dash.status} ${JSON.stringify(dash.d)}`,
  );
  const opts = await call(`${V2}/column-options?column=voucherType`);
  check('A3 column-options', opts.ok, `${opts.status} ${opts.message}`);
  const forecast = await call(`${V2}?status=EXPECTED&pageSize=5`);
  check(
    'A4 tab Dự thu chi chỉ có EXPECTED',
    forecast.ok && forecast.d.items.every((v) => v.status === 'EXPECTED'),
    `${forecast.status}`,
  );
  const missing = await call(
    `${V2}/00000000-0000-4000-8000-000000000000/allocations`,
  );
  check('A5 allocations phiếu không tồn tại -> 404', missing.status === 404);

  // ---------- B. Phiếu thu gắn phiếu DV: trừ nợ, sửa, hủy ----------
  const ledger = await call(
    `${LEDGER}?direction=RECEIVABLE&sort=-balanceAmount&pageSize=50`,
  );
  const debt = (ledger.d?.items ?? []).find(
    (d) => d.caseId && Number(d.balanceAmount) > 5000,
  );
  check('B0 có khoản phải thu còn nợ để thử', !!debt, `${ledger.status}`);
  if (debt) {
    const before = await debtBalance(debt.id, debt.caseId);
    const dup = await call(
      `${V2}/duplicate-check?amount=1000&transDate=${today}&caseId=${debt.caseId}`,
    );
    check(
      'B1 duplicate-check trả 3 nhóm',
      dup.ok && dup.d?.nearbyDate && dup.d?.sameCase && dup.d?.samePlate,
      `${dup.status} ${dup.message}`,
    );

    const receiptBody = {
      voucherType: 'RECEIPT',
      amount: 1000,
      transDate: today,
      caseId: debt.caseId,
      paymentMethod: 'Tiền mặt',
      payerType: 'KH',
      paymentContent: '1. KH thanh toán',
      note: 'smoke garage-cashflow-v2',
    };
    const receiptKey = randomUUID();
    const dry = await call(V2, 'POST', { ...receiptBody, dryRun: true });
    const dryRow = await call(`${V2}/${dry.d?.id}`);
    check(
      'B2a chạy thử: có số dư dự kiến, không ghi phiếu',
      dry.ok &&
        dry.raw?.dryRun === true &&
        dry.raw.balances.reduce((s, b) => s + b.adding, 0) === 1000 &&
        dryRow.status === 404 &&
        (await debtBalance(debt.id, debt.caseId)) === before,
      `${dry.status} ${dry.message} đọc lại=${dryRow.status}`,
    );
    const receipt = await call(V2, 'POST', receiptBody, receiptKey);
    check(
      'B2 tạo phiếu thu gắn phiếu DV (mặc định PAID)',
      receipt.ok && receipt.d?.status === 'PAID' && receipt.d?.voucherCode,
      `${receipt.status} ${receipt.message}`,
    );
    if (receipt.ok) {
      created.push(receipt.d.id);
      const id = receipt.d.id;
      const again = await call(V2, 'POST', receiptBody, receiptKey);
      check(
        'B2b gửi lại cùng khóa: trả phiếu cũ, không tạo phiếu mới',
        again.ok && again.raw?.replayed === true && again.d?.id === id,
        `${again.status} ${again.message}`,
      );
      check(
        'B2c FlowResult: direction IN, balances cộng 1.000',
        receipt.d.direction === 'IN' &&
          receipt.raw.balances.reduce((s, b) => s + b.adding, 0) === 1000,
        JSON.stringify(receipt.raw.balances),
      );
      const alloc1 = await call(`${V2}/${id}/allocations`);
      check(
        'B3 phiếu trừ đúng 1.000 vào công nợ',
        alloc1.ok && activeTotal(alloc1.d) === 1000,
        `${alloc1.status} ${JSON.stringify(alloc1.d)}`,
      );
      const after = await debtBalance(debt.id, debt.caseId);
      const touched = (alloc1.d ?? []).some((a) => a.debtId === debt.id);
      check(
        'B4 số dư khoản nợ giảm 1.000 (nếu trừ vào khoản đã chọn)',
        !touched || before - after === 1000,
        `before=${before} after=${after}`,
      );

      const patched = await call(`${V2}/${id}`, 'PATCH', { amount: 1500 });
      const alloc2 = await call(`${V2}/${id}/allocations`);
      check(
        'B5 sửa số tiền 1.500 thì phần trừ đổi theo, dòng cũ được đảo',
        patched.ok &&
          activeTotal(alloc2.d) === 1500 &&
          (alloc2.d ?? []).some((a) => a.reversalOfId),
        `${patched.status} ${patched.message} ${JSON.stringify(alloc2.d)}`,
      );

      const v1 = await call(
        `/api/v1/greenway/cashflow-vouchers?case_id=${debt.caseId}&pageSize=100`,
      );
      const v1Rows = v1.d?.items ?? (Array.isArray(v1.d) ? v1.d : []);
      check(
        'B6 V1 không thấy phiếu V2 (không còn mirror)',
        v1.ok && !v1Rows.some((r) => r.voucherCode === receipt.d.voucherCode),
        `${v1.status} rows=${v1Rows.length}`,
      );

      const cancel = await call(`${V2}/${id}/cancel`, 'POST');
      const alloc3 = await call(`${V2}/${id}/allocations`);
      const restored = await debtBalance(debt.id, debt.caseId);
      check(
        'B7 hủy: phiếu CANCELLED, không còn trừ nợ, số dư trở lại',
        cancel.ok &&
          cancel.d?.status === 'CANCELLED' &&
          activeTotal(alloc3.d) === 0 &&
          restored === before,
        `${cancel.status} ${cancel.message} active=${activeTotal(alloc3.d)} before=${before} restored=${restored}`,
      );
      const v1After = await call(
        `/api/v1/greenway/cashflow-vouchers?case_id=${debt.caseId}&pageSize=100`,
      );
      const mirrored = (Array.isArray(v1After.d) ? v1After.d : []).find(
        (r) => r.voucherCode === receipt.d.voucherCode,
      );
      console.log(
        `INFO V1 sau khi hủy: ${mirrored ? `còn phiếu, payment_status=${mirrored.paymentStatus}, amount=${mirrored.amount}` : 'không còn phiếu'}`,
      );
      const cancelAgain = await call(`${V2}/${id}/cancel`, 'POST');
      check(
        'B8 hủy lần 2 bị chặn (400 kèm issues)',
        cancelAgain.status === 400 && cancelAgain.raw?.issues?.length === 1,
        `${cancelAgain.status}`,
      );
      created.pop();
    }
  }

  // ---------- C. Phiếu chi không gắn phiếu DV: luồng trạng thái ----------
  const payment = await call(V2, 'POST', {
    voucherType: 'PAYMENT',
    amount: 2000,
    transDate: today,
    paymentMethod: 'Chuyển khoản',
    paymentContent: '13. Khác',
    partnerName: 'Smoke NCC',
    note: 'smoke garage-cashflow-v2',
  });
  check(
    'C1 tạo phiếu chi (mặc định PENDING), không trừ nợ',
    payment.ok && payment.d?.status === 'PENDING',
    `${payment.status} ${payment.message}`,
  );
  if (payment.ok) {
    const id = payment.d.id;
    created.push(id);
    const noAlloc = await call(`${V2}/${id}/allocations`);
    check(
      'C2 phiếu không gắn phiếu DV không có phân bổ',
      noAlloc.ok && noAlloc.d.length === 0,
    );
    const approved = await call(`${V2}/${id}/status`, 'POST', {
      status: 'APPROVED',
    });
    check(
      'C3 duyệt -> APPROVED',
      approved.ok && approved.d?.status === 'APPROVED',
      `${approved.status} ${approved.message}`,
    );
    const paid = await call(`${V2}/${id}/status`, 'POST', { status: 'PAID' });
    check(
      'C4 xác nhận đã chi -> PAID',
      paid.ok && paid.d?.status === 'PAID',
      `${paid.status} ${paid.message}`,
    );
    const back = await call(`${V2}/${id}/status`, 'POST', {
      status: 'APPROVED',
    });
    check('C5 PAID không quay lại APPROVED', !back.ok, `${back.status}`);
  }

  // ---------- D. Xuất Excel ----------
  const exp = await call(`${V2}/export/excel/background`, 'POST', {
    date_from: today.slice(0, 8) + '01',
    date_to: today,
  });
  check(
    'D1 bắt đầu job xuất Excel',
    exp.ok && exp.d?.jobId,
    `${exp.status} ${exp.message}`,
  );
  if (exp.ok) {
    let job = null;
    for (
      let i = 0;
      i < 30 && String(job?.status).toLowerCase() !== 'completed';
      i++
    ) {
      await new Promise((r) => setTimeout(r, 1000));
      const h = await call(`${V2}/export/excel/background/history?pageSize=10`);
      job = (h.d?.items ?? []).find((j) => (j.jobId ?? j.id) === exp.d.jobId);
      if (String(job?.status).toLowerCase() === 'failed') break;
    }
    check(
      'D2 job xuất hoàn tất',
      String(job?.status).toLowerCase() === 'completed',
      JSON.stringify(job),
    );
    if (String(job?.status).toLowerCase() === 'completed') {
      const r = await fetch(
        `${BASE}${V2}/export/excel/background/${exp.d.jobId}/download`,
        { headers: { Authorization: `Bearer ${TOKEN}` } },
      );
      const buf = Buffer.from(await r.arrayBuffer());
      check(
        'D3 tải file xlsx',
        r.ok && buf.subarray(0, 2).toString() === 'PK',
        `${r.status} ${r.headers.get('content-type')}`,
      );
    }
  }

  // ---------- E. Phiếu thu cấn trừ 2 phiếu DV (KINDU-3125) ----------
  const receivables = (ledger.d?.items ?? []).filter(
    (d) => d.caseId && Number(d.balanceAmount) > 5000,
  );
  const twoCases = [...new Set(receivables.map((d) => d.caseId))].slice(0, 2);
  check('E0 có 2 phiếu DV còn phải thu để thử', twoCases.length === 2);
  if (twoCases.length === 2) {
    const caseReceivable = async (caseId) => {
      const r = await call(
        `${LEDGER}?direction=RECEIVABLE&caseId=${caseId}&pageSize=100`,
      );
      return (r.d?.items ?? []).reduce(
        (sum, x) => sum + Number(x.balanceAmount),
        0,
      );
    };
    const v1Settlements = async (caseId) =>
      (await call(`/api/v1/greenway/cases/${caseId}/settlements`)).d ?? [];
    const [c1, c2] = twoCases;
    const before = [await caseReceivable(c1), await caseReceivable(c2)];
    const over = await call(V2, 'POST', {
      voucherType: 'RECEIPT',
      amount: 1000,
      transDate: today,
      paymentMethod: 'Tiền mặt',
      paymentContent: '1. KH thanh toán',
      caseSplits: [
        { caseId: c1, amount: 600 },
        { caseId: c2, amount: 500 },
      ],
    });
    check(
      'E1 tổng chia vượt số tiền phiếu -> 400',
      over.status === 400,
      `${over.status} ${over.message}`,
    );
    const split = await call(V2, 'POST', {
      voucherType: 'RECEIPT',
      amount: 2000,
      transDate: today,
      paymentMethod: 'Tiền mặt',
      paymentContent: '1. KH thanh toán',
      note: 'smoke garage-cashflow-v2 chia 2 phiếu DV',
      caseSplits: [
        { caseId: c1, amount: 1000 },
        { caseId: c2, amount: 700 },
      ],
    });
    if (split.d?.id) created.push(split.d.id);
    const detail = split.ok ? await call(`${V2}/${split.d.id}`) : null;
    const rows = detail?.d?.caseSplits ?? [];
    check(
      'E2 tạo phiếu chia 2 phiếu DV: caseId = phiếu DV đầu, GET :id có caseSplits',
      split.ok &&
        split.d?.caseId === c1 &&
        rows.length === 2 &&
        rows[0].amount === 1000 &&
        rows[1].amount === 700 &&
        rows.every((r) => r.caseCode),
      `${split.status} ${split.message} splits=${JSON.stringify(rows).slice(0, 160)}`,
    );
    const after = [await caseReceivable(c1), await caseReceivable(c2)];
    check(
      'E3 công nợ từng phiếu DV giảm đúng phần chia',
      before[0] - after[0] === 1000 && before[1] - after[1] === 700,
      `trước=${before} sau=${after}`,
    );
    const legacy = [
      ...(await v1Settlements(c1)),
      ...(await v1Settlements(c2)),
    ].filter((x) => rows.some((r) => r.id === x.id));
    check(
      'E4 V1 không có settlement của dòng chia (không còn mirror)',
      legacy.length === 0,
      `${legacy.map((x) => `${x.caseId}:${x.amount}`).join(',')}`,
    );
    if (split.ok) {
      const cancel = await call(`${V2}/${split.d.id}/cancel`, 'POST');
      if (cancel.ok) created.pop();
      const restored = [await caseReceivable(c1), await caseReceivable(c2)];
      const left = [
        ...(await v1Settlements(c1)),
        ...(await v1Settlements(c2)),
      ].filter((x) => rows.some((r) => r.id === x.id));
      check(
        'E5 hủy phiếu chia: công nợ 2 phiếu DV trở lại, V1 hết settlement',
        cancel.ok &&
          restored[0] === before[0] &&
          restored[1] === before[1] &&
          left.length === 0,
        `${cancel.status} sau hủy=${restored} V1 còn=${left.length}`,
      );
    }
  }
} finally {
  // Dọn: hủy phiếu thử còn lại (soft, đảo phần trừ nợ nếu có).
  for (const id of created) await call(`${V2}/${id}/cancel`, 'POST');
}

const failed = results.filter((ok) => !ok).length;
console.log(`\nTOTAL ${results.length}, FAILED ${failed}`);
process.exit(failed ? 1 : 0);
