// Smoke mua hàng Garage dùng ngay + phiếu chi theo đơn mua (API đang chạy, CÓ GHI DB, chỉ DB test).
// Luồng: đơn mua trực tiếp có dòng EXPENSE -> phát hành -> xác nhận đã nhận -> lập phiếu chi gắn đơn
// -> đã chi một phần (PARTIAL) -> chi hết (PAID) -> bút toán tự sinh từng bước -> hủy phiếu (về PARTIAL).
// Dữ liệu tiền tố E2E; bút toán thử ở trạng thái chờ duyệt, không ghi sổ.
// Cấu hình: E2E_API_URL (mặc định theo PORT trong .env), E2E_PASSWORD (bắt buộc), E2E_ADMIN_EMAIL.
// Chạy: bun run test:smoke:garage-order-payment
import { randomUUID } from 'node:crypto';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const PASSWORD = process.env.E2E_PASSWORD;
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
if (!PASSWORD) {
  console.error(
    'Thiếu E2E_PASSWORD. Đặt mật khẩu tài khoản test rồi chạy lại.',
  );
  process.exit(2);
}
const V2 = `${BASE}/api/v2`;
const ORDERS = '/procurement-orders-garage';
const VOUCHERS = '/cashflow-garage/vouchers';
const today = new Date().toISOString().slice(0, 10);
const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass ? '' : `  ${detail}`}`);
};

const login = await fetch(`${V2}/auth-sessions/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
});
if (!login.ok) {
  console.error(`login -> ${login.status}`);
  process.exit(1);
}
const session = (await login.json()).data;
const TOKEN = session?.accessToken;

async function call(path, method = 'GET', body) {
  const r = await fetch(`${V2}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': randomUUID(),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => null);
  return {
    status: r.status,
    ok: r.ok,
    d: data?.data ?? data,
    raw: data,
    message: JSON.stringify(data?.message ?? data?.issues ?? '').slice(0, 220),
  };
}
const info = (r) => `${r.status} ${r.message}`;
const vouchers = [];
let orderId = null;
let invoiceId = null;

try {
  // ---------- A. Đơn mua có dòng dùng ngay ----------
  const created = await call(ORDERS, 'POST', {
    orderDate: today,
    supplierName: 'E2E NCC dùng ngay',
    remarks: 'E2E smoke garage-order-payment',
    lines: [
      {
        lineType: 'EXPENSE',
        itemName: 'E2E Găng tay bảo hộ',
        qtyOrdered: 4,
        unitPrice: 250000,
      },
    ],
  });
  check('A1 tạo đơn mua có dòng EXPENSE', created.ok, info(created));
  orderId = created.d?.id;
  const line = created.d?.lines?.[0];
  check(
    'A2 dòng giữ loại EXPENSE và được cấp mã hàng',
    line?.lineType === 'EXPENSE' && !!line?.itemCode,
    JSON.stringify(line ?? null).slice(0, 200),
  );

  const early = await call(VOUCHERS, 'POST', {
    voucherType: 'PAYMENT',
    amount: 1000,
    transDate: today,
    paymentMethod: 'Tiền mặt',
    paymentContent: '9. Phụ tùng / vật tư',
    note: 'E2E smoke',
    procurementOrderId: orderId,
  });
  check(
    'A3 đơn chưa phát hành thì không lập được phiếu chi',
    early.status === 409,
    info(early),
  );

  const submit = await call(`${ORDERS}/${orderId}/submit`, 'POST', {});
  let detail = (await call(`${ORDERS}/${orderId}`)).d;
  if (detail?.status === 'PENDING_APPROVAL') {
    const approve = await call(`${ORDERS}/${orderId}/approve`, 'POST', {});
    if (!approve.ok) console.log('approve:', info(approve));
    detail = (await call(`${ORDERS}/${orderId}`)).d;
  }
  const issue = await call(`${ORDERS}/${orderId}/issue`, 'POST', {});
  detail = (await call(`${ORDERS}/${orderId}`)).d;
  check(
    'A4 gửi và phát hành đơn',
    detail?.status === 'ISSUED',
    `submit ${info(submit)} | issue ${info(issue)} | ${detail?.status}`,
  );

  // ---------- B. Xác nhận đã nhận (không qua kho) ----------
  const accept = await call(`${ORDERS}/${orderId}/acceptances`, 'POST', {
    items: [{ orderLineId: line?.id, qty: 4, note: 'E2E đã nhận đủ' }],
  });
  detail = (await call(`${ORDERS}/${orderId}`)).d;
  check(
    'B1 xác nhận đã nhận dòng dùng ngay -> đủ hàng, đơn tự đóng',
    accept.ok &&
      detail?.fulfillmentStatus === 'FULL' &&
      detail?.status === 'CLOSED',
    `${info(accept)} | ${detail?.fulfillmentStatus} ${detail?.status}`,
  );

  // ---------- C. Phiếu chi theo đơn mua ----------
  const before = (await call(`${ORDERS}/${orderId}/payments`)).d;
  check(
    'C1 chưa chi: còn phải trả bằng tổng đơn',
    before?.totalAmount === 1000000 &&
      before?.paidAmount === 0 &&
      before?.remainingAmount === 1000000,
    JSON.stringify(before ?? null).slice(0, 200),
  );

  const over = await call(VOUCHERS, 'POST', {
    voucherType: 'PAYMENT',
    amount: 1000001,
    transDate: today,
    paymentMethod: 'Tiền mặt',
    paymentContent: '9. Phụ tùng / vật tư',
    note: 'E2E smoke',
    procurementOrderId: orderId,
  });
  check(
    'C2 vượt số còn phải trả thì bị chặn, không ghi phiếu',
    !over.d?.id && /vượt phần còn phải trả/.test(over.message),
    info(over),
  );

  const opex = await call(VOUCHERS, 'POST', {
    voucherType: 'PAYMENT',
    amount: 1000,
    transDate: today,
    paymentMethod: 'Tiền mặt',
    paymentContent: '10. Vật tư tiêu hao',
    note: 'E2E smoke',
    procurementOrderId: orderId,
  });
  check(
    'C3 nội dung tự ghi chi phí vận hành bị chặn (tránh ghi chi phí hai lần)',
    !opex.d?.id && /chi phí vận hành/.test(opex.message),
    info(opex),
  );

  const first = await call(VOUCHERS, 'POST', {
    voucherType: 'PAYMENT',
    amount: 400000,
    transDate: today,
    paymentMethod: 'Tiền mặt',
    paymentContent: '9. Phụ tùng / vật tư',
    note: 'E2E smoke đợt 1',
    procurementOrderId: orderId,
  });
  if (first.d?.id) vouchers.push(first.d.id);
  check(
    'C4 lập phiếu chi đợt 1: chờ duyệt, tự điền nhà cung cấp, gắn đơn mua',
    first.ok &&
      first.d?.status === 'PENDING' &&
      first.d?.procurementOrderId === orderId &&
      first.d?.partnerName === 'E2E NCC dùng ngay',
    `${info(first)} ${JSON.stringify(first.d ?? null).slice(0, 160)}`,
  );
  detail = (await call(`${ORDERS}/${orderId}`)).d;
  check(
    'C5 phiếu chờ duyệt chưa tính là đã trả',
    detail?.paymentStatus === 'UNPAID',
    detail?.paymentStatus,
  );

  await call(`${VOUCHERS}/${first.d?.id}/status`, 'POST', {
    status: 'APPROVED',
  });
  const paid1 = await call(`${VOUCHERS}/${first.d?.id}/status`, 'POST', {
    status: 'PAID',
  });
  detail = (await call(`${ORDERS}/${orderId}`)).d;
  check(
    'C6 duyệt rồi đã chi đợt 1 -> đơn PARTIAL',
    paid1.ok && detail?.paymentStatus === 'PARTIAL',
    `${info(paid1)} | ${detail?.paymentStatus}`,
  );

  const second = await call(VOUCHERS, 'POST', {
    voucherType: 'PAYMENT',
    amount: 600000,
    transDate: today,
    paymentMethod: 'Chuyển khoản',
    paymentContent: '9. Phụ tùng / vật tư',
    note: 'E2E smoke đợt 2',
    procurementOrderId: orderId,
    status: 'PAID',
  });
  if (second.d?.id) vouchers.push(second.d.id);
  detail = (await call(`${ORDERS}/${orderId}`)).d;
  const after = (await call(`${ORDERS}/${orderId}/payments`)).d;
  check(
    'C7 chi nốt đợt 2 -> đơn PAID, không còn phải trả',
    second.ok &&
      detail?.paymentStatus === 'PAID' &&
      after?.paidAmount === 1000000 &&
      after?.remainingAmount === 0 &&
      after?.vouchers?.length === 2,
    `${info(second)} | ${detail?.paymentStatus} ${JSON.stringify(after ?? null).slice(0, 160)}`,
  );

  // ---------- D. Bút toán tự sinh theo từng bước ----------
  const postings = (await call(`${ORDERS}/${orderId}/postings`)).d ?? [];
  const stepOf = (step, documentId) =>
    postings.find(
      (p) => p.step === step && (!documentId || p.documentId === documentId),
    );
  const acceptance = stepOf('ACCEPTANCE');
  check(
    'D1 xác nhận đã nhận: tự sinh bút toán chờ duyệt đúng số tiền',
    acceptance?.entry?.status === 'PENDING' &&
      acceptance?.entry?.totalAmount === 1000000,
    JSON.stringify(acceptance ?? null).slice(0, 220),
  );
  const pay1 = stepOf('PAYMENT', first.d?.id);
  const pay2 = stepOf('PAYMENT', second.d?.id);
  check(
    'D2 mỗi phiếu chi đã chi: tự sinh bút toán chờ duyệt đúng số tiền',
    pay1?.entry?.status === 'PENDING' &&
      pay1?.entry?.totalAmount === 400000 &&
      pay2?.entry?.status === 'PENDING' &&
      pay2?.entry?.totalAmount === 600000,
    JSON.stringify([pay1 ?? null, pay2 ?? null]).slice(0, 260),
  );
  const entry = acceptance?.entry
    ? (await call(`/journal-entries-finance/${acceptance.entry.id}`)).d
    : null;
  const sides = (entry?.lines ?? []).reduce(
    (sum, l) => ({
      debit: sum.debit + Number(l.debit ?? 0),
      credit: sum.credit + Number(l.credit ?? 0),
    }),
    { debit: 0, credit: 0 },
  );
  check(
    'D3 bút toán nhận hàng nguồn PURCHASE_ACCEPTANCE, hai vế cân',
    entry?.sourceType === 'PURCHASE_ACCEPTANCE' &&
      sides.debit === 1000000 &&
      sides.credit === 1000000,
    `${entry?.sourceType} ${JSON.stringify(sides)}`,
  );

  const cancel = await call(`${VOUCHERS}/${second.d?.id}/cancel`, 'POST', {
    note: 'E2E smoke hủy đợt 2',
  });
  detail = (await call(`${ORDERS}/${orderId}`)).d;
  const afterCancel = (await call(`${ORDERS}/${orderId}/postings`)).d ?? [];
  check(
    'D4 hủy phiếu chi đợt 2: phiếu rời chuỗi, bút toán chờ duyệt của nó bị gỡ',
    !afterCancel.some((p) => p.documentId === second.d?.id) &&
      (pay2?.entry
        ? (await call(`/journal-entries-finance/${pay2.entry.id}`)).d
            ?.status !== 'PENDING'
        : false),
    JSON.stringify(afterCancel).slice(0, 200),
  );
  check(
    'C8 hủy phiếu đợt 2 -> đơn về PARTIAL',
    cancel.ok && detail?.paymentStatus === 'PARTIAL',
    `${info(cancel)} | ${detail?.paymentStatus}`,
  );

  // ---------- E. Hóa đơn mua về sau: tự vào chờ duyệt, không ghi trùng chi phí ----------
  const invoiceNo = `E2E${Date.now()}`.slice(-12);
  const invoice = await call('/invoices', 'POST', {
    invoiceNo,
    serialNo: 'E2E',
    invoiceDate: today,
    direction: 'IN',
    sellerName: 'E2E NCC dùng ngay',
    description: 'E2E smoke hóa đơn mua về sau',
    preVatAmount: 1000000,
    vatRate: 10,
    vatAmount: 100000,
    totalAmount: 1100000,
  });
  invoiceId = invoice.d?.id ?? null;
  check('E1 tạo hóa đơn mua', invoice.ok && !!invoiceId, info(invoice));
  const entryOf = async () => {
    const rows = (await call(`${ORDERS}/${orderId}/postings`)).d ?? [];
    const step = rows.find((p) => p.step === 'INVOICE');
    if (!step?.entries?.length) return null;
    // Mỗi sổ một bút toán: gộp dòng của các bút toán để kiểm
    const entries = [];
    for (const { id } of step.entries)
      entries.push((await call(`/journal-entries-finance/${id}`)).d);
    return {
      ...entries[0],
      entryIds: entries.slice(1).map((e) => e?.id),
      lines: entries.flatMap((e) => e?.lines ?? []),
    };
  };
  const sum = (lines, pick) =>
    (lines ?? []).filter(pick).reduce((t, l) => t + Number(l.debit ?? 0), 0);

  const link = await call(`${ORDERS}/${orderId}/supplier-invoice`, 'PATCH', {
    supplierInvoiceId: invoiceId,
  });
  check(
    'E2 gắn hóa đơn vào đơn đã đóng, số hóa đơn NCC điền theo hóa đơn',
    link.ok &&
      link.d?.supplierInvoiceId === invoiceId &&
      link.d?.supplierInvoiceNo === invoiceNo,
    `${info(link)} ${link.d?.supplierInvoiceNo}`,
  );
  const linked = await entryOf();
  const flagOf = (l) => l.invoiceFlag ?? l.invoice_flag;
  check(
    'E3 hóa đơn lưu xong tự có bút toán chờ duyệt, không cần đồng bộ',
    linked?.status === 'PENDING' && linked?.sourceType === 'INVOICE',
    `${linked?.status} ${linked?.sourceType}`,
  );
  const debitWith = sum(linked?.lines, (l) => flagOf(l) === 1);
  const debitWithout = sum(linked?.lines, (l) => flagOf(l) === 0);
  const creditWithout = (linked?.lines ?? [])
    .filter((l) => flagOf(l) === 0)
    .reduce((t, l) => t + Number(l.credit ?? 0), 0);
  check(
    'E4 sổ có hóa đơn ghi 1.100.000; sổ không hóa đơn đảo đúng 1.000.000 đã nhận',
    debitWith === 1100000 &&
      debitWithout === 1000000 &&
      creditWithout === 1000000,
    JSON.stringify({ debitWith, debitWithout, creditWithout }) +
      JSON.stringify(linked?.lines ?? null).slice(0, 400),
  );

  const unlink = await call(`${ORDERS}/${orderId}/supplier-invoice`, 'PATCH', {
    supplierInvoiceId: null,
  });
  const journal = linked
    ? (await call(`/journal-entries-finance/${linked.id}`)).d
    : null;
  const reversed = [];
  for (const id of linked?.entryIds ?? [])
    reversed.push((await call(`/journal-entries-finance/${id}`)).d);
  check(
    'E5 gỡ hóa đơn: bút toán chờ duyệt dựng lại, hết vế đảo sổ không hóa đơn',
    unlink.ok &&
      unlink.d?.supplierInvoiceId === null &&
      journal?.status === 'PENDING' &&
      sum(journal?.lines, (l) => flagOf(l) === 0) === 0 &&
      sum(journal?.lines, () => true) === 1100000 &&
      reversed.every((e) => e?.status !== 'PENDING' || e?.isDeleted),
    `${info(unlink)} ${JSON.stringify(journal?.lines ?? null).slice(0, 300)}`,
  );
  const sale = await call(`${ORDERS}/${orderId}/supplier-invoice`, 'PATCH', {
    supplierInvoiceId: orderId,
  });
  check(
    'E6 id không phải hóa đơn thì từ chối',
    sale.status === 404,
    info(sale),
  );
} finally {
  if (invoiceId) {
    await call(`${ORDERS}/${orderId}/supplier-invoice`, 'PATCH', {
      supplierInvoiceId: null,
    });
    await call(`/invoices/${invoiceId}`, 'DELETE');
  }
  // Dọn: hủy các phiếu chi thử (hủy mềm). Đơn mua thử đã đóng, giữ lại với tiền tố E2E.
  for (const id of vouchers)
    await call(`${VOUCHERS}/${id}/cancel`, 'POST', { note: 'E2E dọn' });
}

const failed = results.filter((r) => !r.pass);
console.log(
  failed.length
    ? `\n${failed.length}/${results.length} FAILED`
    : `\nALL ${results.length} SMOKE CHECKS PASSED`,
);
process.exit(failed.length ? 1 : 0);
