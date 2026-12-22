// Smoke garage V2 độc lập với V1 (plan v2-standalone-garage, KINDU-4905) trên API đang chạy.
// Kiểm: (A) ghi, hủy phiếu thu V2 thì đã thu, còn thu lưu trên vụ việc đổi ngay (2.3.4);
// (B) gắn, gỡ hóa đơn V2 vào vụ việc KGara qua bảng `case_invoice_links_garage`.
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_ADMIN_EMAIL (mặc định ai-test-admin), E2E_PASSWORD (bắt buộc).
// Dùng phiếu dịch vụ MAIN (không đổi cờ công nợ OJ); cuối bài hủy phiếu thu và gỡ hóa đơn đã gắn.
// KHÔNG chạy trên DB production. Chạy: bun run test:smoke:garage-v2-standalone
import { randomUUID } from 'node:crypto';
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD) {
  console.error('Thiếu E2E_PASSWORD.');
  process.exit(2);
}
const CASES = '/api/v2/cases-garage';
const VOUCHERS = '/api/v2/cashflow-garage/vouchers';
const LEDGER = '/api/v2/cashflow-garage/debts/ledger';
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

async function call(path, method = 'GET', body) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': randomUUID(),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => null);
  return {
    ok: r.ok,
    status: r.status,
    d: data?.data ?? data,
    message: data?.message,
  };
}

const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const money = (v) => Math.round(Number(v ?? 0) * 100) / 100;
const createdVouchers = [];
const createdLinks = [];

/** Phiếu dịch vụ KGara tài khoản MAIN, đã hoàn thành, còn phải thu, chưa sửa đè số đã thu. */
async function pickCase() {
  const ledger = await call(`${LEDGER}?direction=RECEIVABLE&pageSize=100`);
  const caseIds = [
    ...new Set(
      (ledger.d?.items ?? [])
        .filter((d) => d.caseId && Number(d.balanceAmount) > 5000)
        .map((d) => d.caseId),
    ),
  ];
  for (const id of caseIds) {
    const c = await call(`${CASES}/${id}`);
    const item = c.d;
    if (
      c.ok &&
      item?.origin === 'KGARA_SYNC' &&
      item?.accountKey === 'MAIN' &&
      item?.status === 'COMPLETED' &&
      Number(item?.outstandingAmount) > 5000 &&
      !(item?.overriddenFields ?? []).includes('paidAmount') &&
      !(item?.overriddenFields ?? []).includes('outstandingAmount')
    ) {
      return item;
    }
  }
  return null;
}

try {
  const kase = await pickCase();
  check('A0 có phiếu dịch vụ MAIN hoàn thành còn phải thu', !!kase);
  if (kase) {
    const paid0 = money(kase.paidAmount);
    const due0 = money(kase.outstandingAmount);
    const receipt = await call(VOUCHERS, 'POST', {
      voucherType: 'RECEIPT',
      amount: 1000,
      transDate: today,
      caseId: kase.id,
      paymentMethod: 'Tiền mặt',
      paymentContent: '1. KH thanh toán',
      note: 'smoke garage-v2-standalone',
    });
    if (receipt.d?.id) createdVouchers.push(receipt.d.id);
    check(
      'A1 tạo phiếu thu V2 1.000 gắn phiếu dịch vụ',
      receipt.ok && receipt.d?.status === 'PAID',
      `${receipt.status} ${JSON.stringify(receipt.message)}`,
    );
    const after = (await call(`${CASES}/${kase.id}`)).d;
    check(
      'A2 đã thu tăng 1.000, còn thu giảm 1.000 ngay sau khi lưu',
      money(after?.paidAmount) === money(paid0 + 1000) &&
        money(after?.outstandingAmount) === money(due0 - 1000),
      `paid ${paid0} -> ${after?.paidAmount}, due ${due0} -> ${after?.outstandingAmount}`,
    );
    if (receipt.d?.id) {
      const cancel = await call(`${VOUCHERS}/${receipt.d.id}/cancel`, 'POST');
      if (cancel.ok) createdVouchers.pop();
      const back = (await call(`${CASES}/${kase.id}`)).d;
      check(
        'A3 hủy phiếu thu: đã thu, còn thu trở lại như trước',
        cancel.ok &&
          money(back?.paidAmount) === paid0 &&
          money(back?.outstandingAmount) === due0,
        `${cancel.status} paid ${back?.paidAmount}/${paid0} due ${back?.outstandingAmount}/${due0}`,
      );
    }

    // ---------- B. Liên kết hóa đơn V2 ----------
    const invoices = await call('/api/v2/invoices?pageSize=1');
    const invoice = (invoices.d?.items ?? [])[0];
    if (!invoice) {
      console.log('SKIP B: chưa có hóa đơn V2 trên DB');
    } else {
      const before = await call(`${CASES}/${kase.id}/linked-invoices`);
      const countBefore = (before.d?.items ?? []).length;
      const link = await call(`${CASES}/${kase.id}/linked-invoices`, 'POST', {
        items: [{ invoiceId: invoice.id }],
      });
      const created = link.d?.created ?? [];
      created.forEach((l) => createdLinks.push(l.id));
      check(
        'B1 gắn hóa đơn V2 vào phiếu dịch vụ',
        link.ok && created.length === 1 && link.d?.excludeFromDebt === null,
        `${link.status} ${JSON.stringify(link.message ?? link.d)?.slice(0, 200)}`,
      );
      const listed = await call(`${CASES}/${kase.id}/linked-invoices`);
      check(
        'B2 danh sách hóa đơn liên kết có hóa đơn vừa gắn',
        listed.ok && (listed.d?.items ?? []).length === countBefore + 1,
        `${listed.status} ${(listed.d?.items ?? []).length}/${countBefore + 1}`,
      );
      const again = await call(`${CASES}/${kase.id}/linked-invoices`, 'POST', {
        items: [{ invoiceId: invoice.id }],
      });
      check(
        'B3 gắn lại cùng hóa đơn thì bỏ qua',
        again.ok &&
          (again.d?.created ?? []).length === 0 &&
          (again.d?.skippedInvoiceIds ?? []).includes(invoice.id),
        `${again.status} ${JSON.stringify(again.d)?.slice(0, 200)}`,
      );
      if (created[0]) {
        const unlink = await call(
          `${CASES}/${kase.id}/linked-invoices/${created[0].id}`,
          'DELETE',
        );
        if (unlink.ok) createdLinks.pop();
        const gone = await call(`${CASES}/${kase.id}/linked-invoices`);
        check(
          'B4 gỡ hóa đơn: danh sách trở lại như trước',
          unlink.ok && (gone.d?.items ?? []).length === countBefore,
          `${unlink.status} ${(gone.d?.items ?? []).length}/${countBefore}`,
        );
      }
    }
  }
} finally {
  for (const id of createdVouchers) {
    const r = await call(`${VOUCHERS}/${id}/cancel`, 'POST');
    console.log(`cleanup voucher ${id} -> ${r.status}`);
  }
  console.log(
    createdLinks.length ? `CÒN LIÊN KẾT CHƯA GỠ: ${createdLinks}` : '',
  );
}

const failed = results.filter((ok) => !ok).length;
console.log(`\nTOTAL ${results.length}, FAILED ${failed}`);
process.exit(failed ? 1 : 0);
