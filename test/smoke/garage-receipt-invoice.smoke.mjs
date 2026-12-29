// Smoke phiếu nhập ba trạng thái hóa đơn (KINDU-6266): tự khớp khi rõ ràng (hóa đơn về sau và về trước), chỉ gợi ý khi
// lệch giá, gỡ khớp, chốt và bỏ chốt không có hóa đơn (kể cả hàng đã xuất), khớp song song, hủy phiếu nhập đã khớp.
// Nhóm H (KINDU-6285): chọn một hóa đơn cho cả phiếu nhiều món, nhớ tên hàng, gỡ cả hóa đơn, tự khớp cả phiếu.
// CÓ GHI DB, chỉ DB dev/demo. Chạy được cả khi API bật và tắt GARAGE_INVOICE_ACCRUAL_FROM (tắt thì bỏ qua kiểm 335).
// Env: E2E_PASSWORD, GARAGE_STOCK_SMOKE_WRITE=1, SMOKE_DATABASE_URL, E2E_API_URL.
// Còn lại sau smoke: đề nghị mua, đơn mua thử, phiếu nhập và phiếu xuất (đã hủy), hóa đơn (xóa mềm), mã hàng và nhóm hàng (xóa mềm).
import pg from 'pg';

import { resolveApiUrl } from './e2e-ports.mjs';
import { attachPrFile } from './pr-attachment.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
const DB_URL = process.env.SMOKE_DATABASE_URL;
const EXPECT_DB = process.env.SMOKE_EXPECT_DB ?? 'erp_demo';
if (!PASSWORD || !DB_URL || process.env.GARAGE_STOCK_SMOKE_WRITE !== '1') {
  console.error(
    'Cần E2E_PASSWORD, SMOKE_DATABASE_URL và GARAGE_STOCK_SMOKE_WRITE=1 (smoke này ghi DB).',
  );
  process.exit(2);
}

const db = new pg.Client({
  connectionString: DB_URL.replace(/([?&])sslmode=[^&]*&?/, '$1').replace(
    /[?&]$/,
    '',
  ),
  ssl: /sslmode=disable|ssl=false/.test(DB_URL)
    ? false
    : { rejectUnauthorized: false },
});
await db.connect();
const q = async (sql, params) => (await db.query(sql, params)).rows;
const dbName = (await q('SELECT current_database() AS db'))[0].db;
if (dbName !== EXPECT_DB || /production/i.test(dbName)) {
  console.error(`DB thực tế là ${dbName}, khác ${EXPECT_DB}: dừng.`);
  process.exit(2);
}
console.log(`[DB] ${dbName} · API ${BASE}`);

const tag = String(Date.now()).slice(-8);
const CODE = (n) => `SMKRI-${n}${tag}`;
const today = new Date().toLocaleDateString('sv-SE', {
  timeZone: 'Asia/Ho_Chi_Minh',
});
const yesterday = new Date(Date.now() - 86400000).toLocaleDateString('sv-SE', {
  timeZone: 'Asia/Ho_Chi_Minh',
});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail = '') => {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` :: ${detail}`}`);
};

async function signIn(email) {
  const r = await fetch(`${BASE}/api/v2/auth-sessions/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (!r.ok) {
    console.error(`login -> ${r.status}`);
    process.exit(1);
  }
  const data = (await r.json()).data;
  return { token: data?.accessToken, user: data?.user };
}
const admin = await signIn(EMAIL);
// Đề nghị mua do tài khoản thử thường lập, tài khoản thử admin duyệt.
const maker = await signIn(
  process.env.E2E_TAO_EMAIL ?? 'ai-test-tao@example.com',
);
const token = admin.token;
let keySeq = 0;
async function api(method, path, body, as = token) {
  const r = await fetch(`${BASE}/api/v2/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${as}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `smoke-rinv-${tag}-${++keySeq}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try {
    data = await r.json();
  } catch {
    data = null;
  }
  return { status: r.status, ok: r.ok, data, d: data?.data ?? data };
}
const brief = (r) => `${r.status} ${JSON.stringify(r.data)?.slice(0, 260)}`;

const LEDGER = 'inventory-movements-garage-invoice-ledger';
const RINV = 'goods-receipt-invoices-garage';
const ISSUES = 'inventory-movements-garage-issues';
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.01;
/** Dòng bút toán còn hiệu lực của một chứng từ, tài khoản theo mã gốc. */
const linesOf = (type, id) =>
  q(
    `SELECT e.id AS entry, e.invoice_flag AS book, e.warnings, e.status,
            coalesce(g.account_code, a.account_code) AS code, l.debit::float AS debit,
            l.credit::float AS credit, l.partner_id, l.branch_id, a.invoice_flag AS y
       FROM journal_entries_finance e
       JOIN journal_entry_lines_finance l ON l.entry_id = e.id
       JOIN chart_of_accounts_management a ON a.id = l.account_id
       LEFT JOIN chart_of_accounts_management g ON g.id = a.base_account_id
      WHERE e.source_type = $1 AND e.source_id = $2 AND NOT e.is_deleted
        AND e.status IN ('PENDING', 'POSTED')
      ORDER BY e.invoice_flag, l.sort`,
    [type, id],
  );
/** Bút toán dựng sau commit: chờ tới khi điều kiện đúng hoặc hết 10 giây. */
async function waitLines(type, id, done) {
  let rows = [];
  for (let i = 0; i < 20; i++) {
    rows = await linesOf(type, id);
    if (done(rows)) break;
    await sleep(500);
  }
  return rows;
}
const sum = (rows, code, side, book) =>
  rows
    .filter((r) => r.code.startsWith(code) && Number(r.book) === book)
    .reduce((total, r) => total + r[side], 0);
const balanced = (rows) => {
  const entries = new Map();
  for (const r of rows)
    entries.set(r.entry, (entries.get(r.entry) ?? 0) + r.debit - r.credit);
  return entries.size > 0 && [...entries.values()].every((v) => near(v, 0));
};
const itemIds = [];
const invoiceIds = [];
const receiptIds = [];
let groupId = null;
let issueId = null;
let confirmedLine = null;
let order = null;

/** Bút toán hoặc trạng thái đổi sau commit: thử lại tới khi đúng hoặc hết 10 giây. */
async function until(read, done) {
  let value;
  for (let i = 0; i < 20; i++) {
    value = await read();
    if (done(value)) break;
    await sleep(500);
  }
  return value;
}
const lineOf = async (receiptId) =>
  (await api('GET', `garage-goods-receipts/${receiptId}`)).d?.lines?.[0];
const waitStatus = (receiptId, status) =>
  until(
    () => lineOf(receiptId),
    (line) => line?.invoiceStatus === status,
  );
const bucket = async (code, flag) =>
  Number(
    (
      await q(
        `SELECT COALESCE(SUM(qty_on_hand), 0) AS qty FROM garage_stock_balances
          WHERE ledger_scope = 'GARAGE' AND item_code = $1 AND invoice_flag = $2`,
        [code, flag],
      )
    )[0].qty,
  );
/** Tồn theo kho phải khớp tồn chi nhánh ở từng ngăn. */
const warehousesMatch = async (code) =>
  (
    await q(
      `SELECT invoice_flag FROM (
         SELECT invoice_flag, SUM(qty_on_hand) AS qty FROM garage_stock_balances
          WHERE ledger_scope = 'GARAGE' AND item_code = $1 GROUP BY 1
         UNION ALL
         SELECT invoice_flag, -SUM(qty_on_hand) FROM garage_stock_warehouse_balances
          WHERE ledger_scope = 'GARAGE' AND item_code = $1 GROUP BY 1) t
        GROUP BY 1 HAVING SUM(qty) <> 0`,
      [code],
    )
  ).length === 0;

async function createItem(code) {
  const r = await api('POST', 'items-garage', {
    itemCode: code,
    itemName: `Smoke phiếu nhập ${code}`,
    unit: 'Cái',
    itemType: 'PT',
    itemGroup: `SMKRI${tag}`,
  });
  if (r.d?.id) itemIds.push(r.d.id);
  return r;
}
/** Một đơn mua đã phát hành cho mọi mã thử; mỗi phiếu nhập nhận một phần. Đơn không gắn hóa đơn. */
async function createOrder(items) {
  const lines = items.map(([itemCode, qty, price]) => ({
    lineType: 'GOODS',
    itemCode,
    itemName: `Smoke phiếu nhập ${itemCode}`,
    qtyRequested: qty,
    estUnitPrice: price,
  }));
  const pr = await api(
    'POST',
    'procurement-requests-garage',
    {
      requestDate: today,
      neededDate: today,
      title: `SMOKE phiếu nhập ba trạng thái ${tag}`,
      lines,
    },
    maker.token,
  );
  const prId = pr.d?.id;
  await attachPrFile(BASE, maker, prId);
  await api(
    'POST',
    `procurement-requests-garage/${prId}/submit`,
    { approverId: admin.user?.id },
    maker.token,
  );
  await api('POST', `procurement-requests-garage/${prId}/approve`, {});
  const prLines =
    (await api('GET', `procurement-requests-garage/${prId}`)).d?.lines ?? [];
  const po = await api('POST', 'procurement-orders-garage', {
    orderDate: today,
    requestId: prId,
    lines: prLines.map((l) => ({
      lineType: l.lineType,
      itemCode: l.itemCode,
      itemName: l.itemName,
      qtyOrdered: Number(l.qtyRequested),
      unitPrice: Number(l.estUnitPrice),
      requestLineId: l.id,
    })),
  });
  await api('PATCH', `procurement-orders-garage/${po.d?.id}`, {
    supplierId: supplier.id,
  });
  for (const step of ['submit', 'approve', 'issue'])
    await api('POST', `procurement-orders-garage/${po.d?.id}/${step}`, {});
  return (await api('GET', `procurement-orders-garage/${po.d?.id}`)).d;
}
const createReceipt = (code, qty, unitCost) =>
  createReceiptOf([[code, qty, unitCost]]);
async function createReceiptOf(rows) {
  const made = await api('POST', 'garage-goods-receipts', {
    receiptDate: today,
    supplierId: order.supplierId,
    supplierName: supplier.name,
    branchId: order.branchId ?? undefined,
    garageProcurementOrderId: order.id,
    status: 'DRAFT',
    lines: rows.map(([code, qty, unitCost]) => ({
      itemCode: code,
      itemName: `Smoke phiếu nhập ${code}`,
      unit: 'Cái',
      qtyReceived: qty,
      unitCost,
      procurementOrderLineId: order.lines.find((l) => l.itemCode === code)?.id,
    })),
  });
  const id = made.d?.id;
  if (id) receiptIds.push(id);
  const posted = await api('POST', `garage-goods-receipts/${id}/post`, {});
  if (!made.ok || !posted.ok)
    throw new Error(`nhập kho ${brief(made)} | ${brief(posted)}`);
  return id;
}
/** Hóa đơn mua một dòng, đã ghép mã hàng. Trả id hóa đơn và liên kết dòng. */
async function createInvoice(code, qty, unitPrice) {
  const preVat = qty * unitPrice;
  const r = await api('POST', 'invoices', {
    invoiceNo: `SMKRI${tag}${invoiceIds.length}`,
    serialNo: 'K26SMK',
    invoiceDate: today,
    direction: 'IN',
    sellerName: supplier.name,
    sellerTaxCode: supplier.tax_code,
    buyerName: 'Smoke bên mua',
    preVatAmount: preVat,
    vatAmount: preVat * 0.1,
    totalAmount: preVat * 1.1,
    notes: `smoke garage-receipt-invoice ${tag}`,
    items: [
      {
        description: `Smoke hóa đơn ${code} ${invoiceIds.length}`,
        unit: 'Cái',
        quantity: qty,
        unitPrice,
        preVatAmount: preVat,
        vatRate: 10,
        vatAmount: preVat * 0.1,
        totalAmount: preVat * 1.1,
      },
    ],
  });
  const id = r.d?.id;
  if (!id) throw new Error(`tạo hóa đơn ${brief(r)}`);
  invoiceIds.push(id);
  const [item] = await q(
    `SELECT id FROM finance_invoice_items WHERE invoice_id = $1`,
    [id],
  );
  const linked = await api('PATCH', `${LEDGER}/links/${item.id}`, {
    itemCode: code,
  });
  if (!linked.ok) throw new Error(`ghép mã ${brief(linked)}`);
  const [link] = await q(
    `SELECT id FROM invoice_item_links_garage WHERE invoice_item_id = $1`,
    [item.id],
  );
  return { id, itemId: item.id, linkId: link.id };
}
/** Hóa đơn nhiều dòng, chưa ghép mã hàng: `rows` gồm tên trên hóa đơn, số lượng, đơn giá. */
async function createPlainInvoice(rows) {
  const preVat = rows.reduce((total, [, qty, price]) => total + qty * price, 0);
  const r = await api('POST', 'invoices', {
    invoiceNo: `SMKRI${tag}${invoiceIds.length}`,
    serialNo: 'K26SMK',
    invoiceDate: today,
    direction: 'IN',
    sellerName: supplier.name,
    sellerTaxCode: supplier.tax_code,
    buyerName: 'Smoke bên mua',
    preVatAmount: preVat,
    vatAmount: preVat * 0.1,
    totalAmount: preVat * 1.1,
    notes: `smoke garage-receipt-invoice ${tag}`,
    items: rows.map(([description, quantity, unitPrice]) => ({
      description,
      unit: 'Cái',
      quantity,
      unitPrice,
      preVatAmount: quantity * unitPrice,
      vatRate: 10,
      vatAmount: quantity * unitPrice * 0.1,
      totalAmount: quantity * unitPrice * 1.1,
    })),
  });
  const id = r.d?.id;
  if (!id) throw new Error(`tạo hóa đơn ${brief(r)}`);
  invoiceIds.push(id);
  const items = await q(
    `SELECT id, description FROM finance_invoice_items WHERE invoice_id = $1`,
    [id],
  );
  return {
    id,
    itemOf: (name) => items.find((i) => i.description === name)?.id,
  };
}
const linesOfReceipt = async (receiptId) =>
  (await api('GET', `garage-goods-receipts/${receiptId}`)).d?.lines ?? [];
const waitAll = (receiptId, status) =>
  until(
    () => linesOfReceipt(receiptId),
    (rows) => rows.length > 0 && rows.every((l) => l.invoiceStatus === status),
  );
const allAre = (rows, status) =>
  rows.length > 0 && rows.every((l) => l.invoiceStatus === status);
const docPath = (receiptId, invoiceId = '') =>
  `${RINV}/receipts/${receiptId}/invoices${invoiceId && `/${invoiceId}`}`;
const match = (invoice, line, qty) =>
  api('POST', `${RINV}/matches`, {
    items: [{ linkId: invoice.linkId, receiptLineId: line.id, qty }],
  });

const supplier = (
  await q(
    `SELECT b.id, b.name, trim(b.tax_code) AS tax_code FROM business_partners_management b
      WHERE NOT b.is_deleted AND nullif(trim(b.tax_code), '') IS NOT NULL
        AND (SELECT count(*) FROM business_partners_management d
              WHERE trim(d.tax_code) = trim(b.tax_code) AND NOT d.is_deleted) = 1
        AND EXISTS (SELECT 1 FROM goods_receipts_garage r WHERE r.supplier_id = b.id)
      ORDER BY b.created_at LIMIT 1`,
  )
)[0];
const branch = (
  await q(
    `SELECT id FROM branches_management WHERE NOT is_deleted
      ORDER BY is_garage_default DESC, code LIMIT 1`,
  )
)[0];

try {
  const accounts = Object.fromEntries(
    (
      await q(
        `SELECT account_code, id FROM chart_of_accounts_management
          WHERE NOT is_deleted AND account_code IN ('1561', '632')`,
      )
    ).map((a) => [a.account_code, a.id]),
  );
  const group = await api('POST', 'items-garage/groups', {
    groupCode: `SMKRI${tag}`,
    groupName: `Smoke phiếu nhập ${tag}`,
    inventoryAccountId: accounts['1561'],
    cogsAccountId: accounts['632'],
  });
  groupId = group.d?.id ?? null;
  for (const n of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'])
    await createItem(CODE(n));
  order = await createOrder([
    [CODE('A'), 10, 50000],
    [CODE('B'), 5, 80000],
    [CODE('C'), 10, 50000],
    [CODE('D'), 10, 50000],
    [CODE('E'), 20, 50000],
    [CODE('F'), 3, 70000],
    [CODE('G'), 200, 50000],
    [CODE('H'), 200, 80000],
    [CODE('I'), 200, 20000],
  ]);
  check(
    'S0 nhà cung cấp, chín mã hàng và đơn mua đã phát hành',
    supplier &&
      group.ok &&
      itemIds.length === 9 &&
      order?.status === 'ISSUED' &&
      order.supplierId === supplier.id,
    `${brief(group)} ${JSON.stringify(order)?.slice(0, 300)}`,
  );

  // A. Hóa đơn về sau phiếu nhập.
  const a = await createReceipt(CODE('A'), 10, 50000);
  const aLine = await lineOf(a);
  check(
    'A1 nhập kho không khai cột hóa đơn: phiếu ở Chờ hóa đơn',
    aLine?.invoiceStatus === 'PENDING' && aLine.matchedQty === 0,
    JSON.stringify(aLine),
  );
  const receiptLines = await until(
    () => linesOf('GOODS_RECEIPT', a),
    (rows) => rows.length > 0,
  );
  // Bút toán phiếu nhập có dòng 335 nghĩa là API đang bật ghi treo.
  const accrual = sum(receiptLines, '335', 'credit', 1) > 0;
  console.log(`[ENV] ghi treo 335: ${accrual ? 'bật' : 'tắt'}`);
  const pending = await api(
    'GET',
    `${RINV}/pending?search=${encodeURIComponent(CODE('A'))}`,
  );
  check(
    'A2 danh sách chờ có dòng này, đúng giá trị 500.000 và 0 ngày',
    pending.d?.items?.length === 1 &&
      near(pending.d.summaries.openAmount.total, 500000) &&
      pending.d.items[0].daysWaiting === 0,
    brief(pending),
  );
  const invA = await createInvoice(CODE('A'), 10, 50000);
  const aMatched = await waitStatus(a, 'INVOICED');
  check(
    'A3 hóa đơn đúng số lượng, đúng giá: tự khớp',
    aMatched?.invoiceStatus === 'INVOICED' &&
      aMatched.matchedInvoices?.[0]?.matchedBy === 'AUTO' &&
      aMatched.matchedInvoices[0].invoiceId === invA.id,
    JSON.stringify(aMatched),
  );
  if (accrual) {
    const rows = await until(
      () => linesOf('INVOICE', invA.id),
      (r) => sum(r, '335', 'debit', 1) > 0,
    );
    check(
      'A4 hóa đơn ghi Nợ 335 đúng 500.000 / Có 331, không ghi giá vốn',
      balanced(rows) &&
        near(sum(rows, '335', 'debit', 1), 500000) &&
        near(sum(rows, '331', 'credit', 1), 550000) &&
        sum(rows, '632', 'debit', 1) === 0,
      JSON.stringify(rows),
    );
  }

  // B. Gỡ khớp, không tự khớp lại, khớp tay lại.
  const matchId = aMatched?.matchedInvoices?.[0]?.id;
  const removed = await api('DELETE', `${RINV}/matches/${matchId}`);
  await api('POST', `${RINV}/auto-match`, {});
  const aOpen = await waitStatus(a, 'PENDING');
  check(
    'B1 gỡ khớp: phiếu chờ lại, quét tự khớp không lấy lại cặp đã gỡ',
    removed.ok && aOpen?.invoiceStatus === 'PENDING',
    `${brief(removed)} ${JSON.stringify(aOpen)}`,
  );
  const partial = await match(invA, aLine, 6);
  const aPartial = await lineOf(a);
  check(
    'B2 khớp tay một phần: đã có 6/10, vẫn chờ',
    partial.ok &&
      aPartial?.invoiceStatus === 'PENDING' &&
      aPartial.matchedQty === 6,
    `${brief(partial)} ${JSON.stringify(aPartial)}`,
  );
  const over = await match(invA, aLine, 11);
  const full = await match(invA, aLine, 10);
  check(
    'B3 khớp vượt số lượng bị từ chối, khớp lại đủ 10 thì đã có hóa đơn',
    over.status === 400 &&
      full.ok &&
      (await lineOf(a))?.invoiceStatus === 'INVOICED',
    `${brief(over)} ${brief(full)}`,
  );

  // C. Hóa đơn về trước.
  const invB = await createInvoice(CODE('B'), 5, 80000);
  const linkRow = async () =>
    (
      await api(
        'GET',
        `${LEDGER}/links?scope=all&search=${encodeURIComponent(CODE('B'))}`,
      )
    ).d?.items?.[0];
  const before = await linkRow();
  const b = await createReceipt(CODE('B'), 5, 80000);
  const bLine = await waitStatus(b, 'INVOICED');
  const after = await linkRow();
  check(
    'C1 hóa đơn về trước: chưa có phiếu nhập, nhập kho xong thì tự khớp',
    before?.receiptMatchedQty === 0 &&
      before.receiptSuggested === false &&
      bLine?.matchedInvoices?.[0]?.invoiceId === invB.id &&
      after?.receiptMatchedQty === 5,
    `${JSON.stringify(before)} ${JSON.stringify(bLine)} ${JSON.stringify(after)}`,
  );

  // D. Giá lệch 4%.
  const c = await createReceipt(CODE('C'), 10, 50000);
  const invC = await createInvoice(CODE('C'), 10, 52000);
  await sleep(1000);
  const cLine = await lineOf(c);
  const cand = await api(
    'GET',
    `${RINV}/candidates?invoiceItemId=${invC.itemId}`,
  );
  const back = await api(
    'GET',
    `${RINV}/candidates?receiptLineId=${cLine?.id}`,
  );
  check(
    'D1 giá cao hơn 4%: không tự khớp, gợi ý ở cả hai chiều',
    cLine?.invoiceStatus === 'PENDING' &&
      near(cand.d?.items?.[0]?.priceDiff, 0.04) &&
      cand.d.items[0].sameSupplier === true &&
      back.d?.items?.[0]?.linkId === invC.linkId,
    `${brief(cand)} ${brief(back)}`,
  );
  const chosen = await match(invC, cLine, 10);
  check(
    'D2 kế toán chọn: đã có hóa đơn, ghi là khớp tay',
    chosen.ok &&
      (await lineOf(c))?.matchedInvoices?.[0]?.matchedBy === 'MANUAL',
    brief(chosen),
  );
  if (accrual) {
    const rows = await until(
      () => linesOf('INVOICE', invC.id),
      (r) => sum(r, '632', 'debit', 1) > 0,
    );
    check(
      'D3 335 tất toán đúng 500.000, chênh 20.000 vào giá vốn, có cảnh báo',
      balanced(rows) &&
        near(sum(rows, '335', 'debit', 1), 500000) &&
        near(sum(rows, '632', 'debit', 1), 20000) &&
        JSON.stringify(rows[0]?.warnings).includes('ACCRUAL_PRICE_DIFF'),
      JSON.stringify(rows),
    );
  }

  // E. Chốt không có hóa đơn khi đã xuất 4.
  const d = await createReceipt(CODE('D'), 10, 50000);
  const dLine = await lineOf(d);
  const issue = await api('POST', ISSUES, {
    voucherDate: today,
    branchId: order.branchId ?? branch.id,
    partnerName: 'Smoke',
    lines: [
      {
        itemCode: CODE('D'),
        itemName: `Smoke phiếu nhập ${CODE('D')}`,
        unit: 'Cái',
        qty: 4,
      },
    ],
  });
  issueId = issue.d?.id ?? null;
  const issued = await api('POST', `${ISSUES}/${issueId}/post`, {});
  const confirm = await api('POST', `${RINV}/no-invoice`, {
    receiptLineIds: [dLine.id],
  });
  if (confirm.ok) confirmedLine = dLine.id;
  const dDone = await lineOf(d);
  check(
    'E1 chốt không có hóa đơn: 6 còn trong kho sang ngăn không hóa đơn, tồn theo kho khớp',
    issued.ok &&
      confirm.ok &&
      dDone?.invoiceStatus === 'NO_INVOICE' &&
      dDone.noInvoiceQty === 10 &&
      (await bucket(CODE('D'), 1)) === 0 &&
      (await bucket(CODE('D'), 0)) === 6 &&
      (await warehousesMatch(CODE('D'))),
    `${brief(issue)} ${brief(issued)} ${brief(confirm)} ${JSON.stringify(dDone)}`,
  );
  const noInvoiceId = (
    await q(
      `SELECT id FROM goods_receipt_no_invoice_garage WHERE receipt_line_id = $1 AND reverted_at IS NULL`,
      [dLine.id],
    )
  )[0]?.id;
  const moved = await until(
    () => linesOf('RECEIPT_NO_INVOICE', noInvoiceId),
    (r) => r.length > 0,
  );
  check(
    'E2 bút toán: 331 sổ không hóa đơn 500.000, 1388 cân phần đã xuất 200.000, mỗi sổ tự cân',
    balanced(moved) &&
      new Set(moved.map((r) => r.entry)).size === 2 &&
      near(sum(moved, '331', 'credit', 0), 500000) &&
      near(sum(moved, '156', 'debit', 0), 300000) &&
      near(sum(moved, '1388', 'debit', 0), 200000) &&
      near(sum(moved, '1388', 'credit', 1), 200000) &&
      near(sum(moved, '335', 'debit', 1), accrual ? 500000 : 0),
    JSON.stringify(moved),
  );
  const blocked = await api('POST', `garage-goods-receipts/${d}/cancel`, {});
  check(
    'E3 phiếu đang chốt thì không hủy được, báo rõ lý do',
    blocked.status === 400 && /chốt không có hóa đơn/.test(brief(blocked)),
    brief(blocked),
  );
  // Hóa đơn thay thế bù phần đã chốt: hàng quay về ngăn có hóa đơn, đang bù thì chưa bỏ chốt được.
  const substitute = await createInvoice(CODE('D'), 10, 60000);
  const offset = await api('PATCH', `${LEDGER}/links/${substitute.itemId}`, {
    itemCode: CODE('D'),
    substitute: true,
    offsetReceiptLineId: dLine.id,
    offsetQty: 10,
  });
  const offsetLine = await lineOf(d);
  const offsetBucket = [await bucket(CODE('D'), 1), await bucket(CODE('D'), 0)];
  const held = await api('POST', `${RINV}/no-invoice/revert`, {
    receiptLineIds: [dLine.id],
  });
  check(
    'E3b hóa đơn thay thế bù được phần đã chốt; đang bù thì không bỏ chốt được',
    offset.ok &&
      offsetLine?.invoiceStatus === 'INVOICED' &&
      offsetBucket[0] === 6 &&
      offsetBucket[1] === 0 &&
      held.status === 400 &&
      /đang được hóa đơn/.test(brief(held)),
    `${brief(offset)} ${offsetLine?.invoiceStatus} ${offsetBucket} ${brief(held)}`,
  );
  await api('DELETE', `invoices/${substitute.id}`);
  // Xóa tay chỉ cập nhật kho hóa đơn ở lượt đồng bộ hoặc lượt quét kế tiếp
  await api('POST', `${LEDGER}/links/rescan`, {
    dateFrom: today,
    dateTo: today,
  });
  const released = await waitStatus(d, 'NO_INVOICE');
  check(
    'E3c xóa hóa đơn thay thế thì phần bù được gỡ, dòng trở lại không có hóa đơn',
    released?.invoiceStatus === 'NO_INVOICE' &&
      (await bucket(CODE('D'), 0)) === 6,
    released?.invoiceStatus,
  );
  const revert = await api('POST', `${RINV}/no-invoice/revert`, {
    receiptLineIds: [dLine.id],
  });
  if (revert.ok) confirmedLine = null;
  const gone = await until(
    () => linesOf('RECEIPT_NO_INVOICE', noInvoiceId),
    (r) => r.length === 0,
  );
  check(
    'E4 bỏ chốt: tồn về ngăn có hóa đơn, bút toán chờ duyệt được gỡ, phiếu chờ lại',
    revert.ok &&
      gone.length === 0 &&
      (await bucket(CODE('D'), 1)) === 6 &&
      (await bucket(CODE('D'), 0)) === 0 &&
      (await warehousesMatch(CODE('D'))) &&
      (await lineOf(d))?.invoiceStatus === 'PENDING',
    `${brief(revert)} ${gone.length}`,
  );

  // F. Hai phiếu cùng hợp một hóa đơn; hai người khớp cùng lúc.
  const e1 = await createReceipt(CODE('E'), 10, 50000);
  const e2 = await createReceipt(CODE('E'), 10, 50000);
  const invE = await createInvoice(CODE('E'), 10, 50000);
  await sleep(1000);
  const [l1, l2] = [await lineOf(e1), await lineOf(e2)];
  check(
    'F1 hai phiếu cùng phù hợp: không tự chọn',
    l1?.invoiceStatus === 'PENDING' && l2?.invoiceStatus === 'PENDING',
    `${l1?.invoiceStatus} ${l2?.invoiceStatus}`,
  );
  const race = await Promise.all([match(invE, l1, 10), match(invE, l2, 10)]);
  const [{ qty: used }] = await q(
    `SELECT COALESCE(SUM(qty), 0)::float AS qty FROM goods_receipt_invoice_matches_garage
      WHERE link_id = $1 AND removed_at IS NULL`,
    [invE.linkId],
  );
  check(
    'F2 khớp song song: đúng một lệnh thành công, không vượt số lượng hóa đơn',
    race.filter((r) => r.ok).length === 1 &&
      race.some((r) => r.status === 400) &&
      used === 10,
    `${race.map(brief).join(' | ')} ${used}`,
  );

  // G. Hủy phiếu nhập đã khớp.
  const f = await createReceipt(CODE('F'), 3, 70000);
  const invF = await createInvoice(CODE('F'), 3, 70000);
  await waitStatus(f, 'INVOICED');
  const cancel = await api('POST', `garage-goods-receipts/${f}/cancel`, {});
  const left = await until(
    () =>
      q(
        `SELECT id FROM goods_receipt_invoice_matches_garage WHERE link_id = $1`,
        [invF.linkId],
      ),
    (r) => r.length === 0,
  );
  check(
    'G1 hủy phiếu nhập đã khớp: cặp được gỡ, hóa đơn chờ phiếu nhập khác',
    cancel.ok && left.length === 0,
    `${brief(cancel)} ${left.length}`,
  );

  // H. Chọn một hóa đơn cho cả phiếu ba món, tên trên hóa đơn khác tên trong kho.
  const [G, H, I] = [CODE('G'), CODE('H'), CODE('I')];
  const NAME = (n) => `Smoke tên hóa đơn ${n} ${tag}`;
  const [nG, nH, nI] = [NAME('G'), NAME('H'), NAME('I')];
  const h = await createReceiptOf([
    [G, 10, 50000],
    [H, 5, 80000],
    [I, 4, 20000],
  ]);
  const invH = await createPlainInvoice([
    [nI, 4, 20000],
    [nH, 5, 80000],
    [nG, 10, 52000],
  ]);
  const options = await api('GET', docPath(h));
  const firstOption = options.d?.items?.[0];
  check(
    'H1 danh sách hóa đơn: hóa đơn chưa ghép mã vẫn hiện, đứng đầu, hợp 2/3 món',
    firstOption?.invoiceId === invH.id &&
      firstOption.recommended === true &&
      firstOption.matchedLines === 2 &&
      options.d.openLines === 3 &&
      near(options.d.openAmount, 980000),
    brief(options),
  );
  const proposal = await api('GET', docPath(h, invH.id));
  const rowOf = (code) => proposal.d?.lines?.find((l) => l.itemCode === code);
  check(
    'H2 bảng xếp sẵn: đúng số và giá thì xếp, món lệch giá 4% để kế toán chọn',
    rowOf(H)?.invoiceItemId === invH.itemOf(nH) &&
      rowOf(I)?.invoiceItemId === invH.itemOf(nI) &&
      rowOf(H).reason === 'QTY_PRICE' &&
      rowOf(G)?.invoiceItemId === null &&
      proposal.d.invoiceLines.length === 3,
    brief(proposal),
  );
  const picks = (over = {}) => ({
    items: [
      [G, nG, 10],
      [H, nH, 5],
      [I, nI, 4],
    ].map(([code, name, qty]) => ({
      receiptLineId: rowOf(code)?.receiptLineId,
      invoiceItemId: invH.itemOf(name),
      qty: over[code] ?? qty,
    })),
  });
  const linkCount = async () =>
    (
      await q(
        `SELECT id FROM invoice_item_links_garage WHERE invoice_id = $1`,
        [invH.id],
      )
    ).length;
  const tooMany = await api('POST', docPath(h, invH.id), picks({ [I]: 5 }));
  check(
    'H3 một món vượt số lượng: từ chối, không món nào được khớp hay gắn mã',
    tooMany.status === 400 &&
      allAre(await linesOfReceipt(h), 'PENDING') &&
      (await linkCount()) === 0,
    `${brief(tooMany)} ${await linkCount()}`,
  );
  const twice = await Promise.all([
    api('POST', docPath(h, invH.id), picks()),
    api('POST', docPath(h, invH.id), picks()),
  ]);
  const hLines = await linesOfReceipt(h);
  check(
    'H4 hai người khớp cùng lúc: một lệnh được, cả ba món đã có hóa đơn đúng số',
    twice.filter((r) => r.ok).length === 1 &&
      twice.some((r) => r.status === 400) &&
      allAre(hLines, 'INVOICED') &&
      hLines.every(
        (l) =>
          l.matchedInvoices?.length === 1 &&
          l.matchedInvoices[0].invoiceId === invH.id &&
          near(l.matchedQty, l.qtyReceived),
      ),
    `${twice.map(brief).join(' | ')} ${JSON.stringify(hLines)?.slice(0, 400)}`,
  );
  if (accrual) {
    const rows = await until(
      () => linesOf('INVOICE', invH.id),
      (r) => sum(r, '632', 'debit', 1) > 0,
    );
    check(
      'H5 335 tất toán đúng 980.000, chênh 20.000 vào giá vốn như khớp từng món',
      balanced(rows) &&
        near(sum(rows, '335', 'debit', 1), 980000) &&
        near(sum(rows, '632', 'debit', 1), 20000),
      JSON.stringify(rows),
    );
  }

  // Tên đã nhớ: hóa đơn sau cùng tên tự ghép mã và tự khớp.
  const h2 = await createReceiptOf([
    [G, 6, 50000],
    [H, 6, 80000],
  ]);
  const invH2 = await createPlainInvoice([
    [nG, 6, 50000],
    [nH, 6, 80000],
  ]);
  await api('POST', `${LEDGER}/links/rescan`, {
    dateFrom: today,
    dateTo: today,
  });
  const h2Lines = await waitAll(h2, 'INVOICED');
  check(
    'H6 tên hàng đã nhớ: hóa đơn sau tự ghép mã và tự khớp cả phiếu',
    allAre(h2Lines, 'INVOICED') &&
      h2Lines.every(
        (l) =>
          l.matchedInvoices[0].invoiceId === invH2.id &&
          l.matchedInvoices[0].matchedBy === 'AUTO',
      ),
    JSON.stringify(h2Lines)?.slice(0, 400),
  );

  const dropped = await api('DELETE', docPath(h, invH.id));
  await api('POST', `${RINV}/auto-match`, {});
  const again = await api('DELETE', docPath(h, invH.id));
  check(
    'H7 gỡ cả hóa đơn: ba món chờ lại, mã hàng đã gắn giữ nguyên, gỡ lần hai báo lỗi',
    dropped.ok &&
      allAre(await linesOfReceipt(h), 'PENDING') &&
      (await linkCount()) === 3 &&
      again.status === 400,
    `${brief(dropped)} ${brief(again)}`,
  );

  // Một phiếu hai hóa đơn, và một hóa đơn hai phiếu.
  const invG = await createInvoice(G, 10, 53000);
  const h3 = await createReceiptOf([[H, 5, 80000]]);
  const lineH = (await linesOfReceipt(h3))[0];
  const one = (line, item, qty) => ({
    items: [{ receiptLineId: line, invoiceItemId: item, qty }],
  });
  const steps = [
    await api(
      'POST',
      docPath(h, invG.id),
      one(rowOf(G).receiptLineId, invG.itemId, 10),
    ),
    await api(
      'POST',
      docPath(h, invH.id),
      one(rowOf(I).receiptLineId, invH.itemOf(nI), 4),
    ),
    await api(
      'POST',
      docPath(h, invH.id),
      one(rowOf(H).receiptLineId, invH.itemOf(nH), 2),
    ),
    await api('POST', docPath(h3, invH.id), one(lineH.id, invH.itemOf(nH), 3)),
  ];
  const mixed = await linesOfReceipt(h);
  check(
    'H8 phiếu có hai hóa đơn, hóa đơn chia hai phiếu: từng món đúng số, món thiếu vẫn chờ',
    steps.every((r) => r.ok) &&
      mixed.find((l) => l.itemCode === G)?.matchedInvoices[0].invoiceId ===
        invG.id &&
      mixed.find((l) => l.itemCode === I)?.invoiceStatus === 'INVOICED' &&
      mixed.find((l) => l.itemCode === H)?.matchedQty === 2 &&
      (await linesOfReceipt(h3))[0].matchedQty === 3,
    steps.map(brief).join(' | '),
  );
  const more = await api(
    'POST',
    docPath(h, invH.id),
    one(rowOf(H).receiptLineId, invH.itemOf(nH), 1),
  );
  const wrongCode = await api(
    'POST',
    docPath(h3, invH.id),
    one(lineH.id, invH.itemOf(nG), 1),
  );
  check(
    'H9 dòng hóa đơn đã khớp hết, hoặc đã gắn mã khác: từ chối kèm lý do',
    more.status === 400 &&
      /chưa khớp/.test(brief(more)) &&
      wrongCode.status === 400 &&
      /đã gắn mã/.test(brief(wrongCode)),
    `${brief(more)} ${brief(wrongCode)}`,
  );

  // Món G hợp hai hóa đơn, nhưng chỉ một hóa đơn có đủ cả hai món.
  await createInvoice(G, 7, 50000);
  const whole = await createPlainInvoice([
    [nG, 7, 50000],
    [nI, 7, 20000],
  ]);
  await api('POST', `${LEDGER}/links/rescan`, {
    dateFrom: today,
    dateTo: today,
  });
  const h4 = await createReceiptOf([
    [G, 7, 50000],
    [I, 7, 20000],
  ]);
  const h4Lines = await waitAll(h4, 'INVOICED');
  check(
    'H10 một món trùng hai hóa đơn: tự khớp với hóa đơn đủ cả phiếu',
    allAre(h4Lines, 'INVOICED') &&
      h4Lines.every((l) => l.matchedInvoices[0].invoiceId === whole.id),
    JSON.stringify(h4Lines)?.slice(0, 500),
  );
} catch (error) {
  check('Smoke chạy hết các bước', false, error.stack);
} finally {
  if (confirmedLine)
    await api('POST', `${RINV}/no-invoice/revert`, {
      receiptLineIds: [confirmedLine],
    });
  if (issueId) await api('POST', `${ISSUES}/${issueId}/cancel`, {});
  for (const id of invoiceIds) await api('DELETE', `invoices/${id}`);
  await api('POST', `${LEDGER}/links/rescan`, {
    dateFrom: today,
    dateTo: today,
  });
  for (const id of receiptIds)
    await api('POST', `garage-goods-receipts/${id}/cancel`, {});
  await sleep(1500);
  const live = await q(
    `SELECT source_type, source_id FROM journal_entries_finance
      WHERE NOT is_deleted AND status IN ('PENDING', 'POSTED') AND source_id = ANY($1::uuid[])`,
    [[issueId, ...receiptIds, ...invoiceIds].filter(Boolean)],
  );
  const stock = await q(
    `SELECT item_code FROM garage_stock_balances WHERE item_code LIKE $1 AND qty_on_hand <> 0`,
    [`SMKRI-%${tag}`],
  );
  const matches = await q(
    `SELECT x.id FROM goods_receipt_invoice_matches_garage x
       JOIN goods_receipt_lines_garage rl ON rl.id = x.receipt_line_id
      WHERE rl.garage_goods_receipt_id = ANY($1::uuid[]) AND x.removed_at IS NULL`,
    [receiptIds],
  );
  check(
    'Z1 dọn xong: hết bút toán hiệu lực, hết tồn, hết cặp khớp của chứng từ thử',
    live.length === 0 && stock.length === 0 && matches.length === 0,
    JSON.stringify({ live, stock, matches }),
  );
  await q(`DELETE FROM item_invoice_aliases_garage WHERE item_code LIKE $1`, [
    `SMKRI-%${tag}`,
  ]);
  for (const id of itemIds) await api('DELETE', `items-garage/${id}`);
  if (groupId) await api('DELETE', `items-garage/groups/${groupId}`);
  await db.end();
}

const failed = results.filter((x) => !x).length;
console.log(`TOTAL ${results.length}, FAILED ${failed}`);
process.exit(failed ? 1 : 0);
