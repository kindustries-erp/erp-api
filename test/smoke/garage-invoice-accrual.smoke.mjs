// Smoke tài khoản treo chờ hóa đơn (KINDU-6234): phiếu nhập có hóa đơn ghi Có 335, hóa đơn mua tất toán 335;
// phiếu dịch vụ muốn xuất hóa đơn ghi Có 3387, hóa đơn bán tất toán 3387; bảng số dư chờ hóa đơn khớp theo.
// CÓ GHI DB, chỉ DB dev/demo. API phải chạy với GARAGE_INVOICE_ACCRUAL_FROM và GARAGE_CASE_STOCK_ISSUE_FROM <= hôm nay.
// Env như smoke `garage-invoice-offset`: E2E_PASSWORD, GARAGE_STOCK_SMOKE_WRITE=1, SMOKE_DATABASE_URL, E2E_API_URL.
// Còn lại sau smoke: yêu cầu mua, đơn mua thử, phiếu nhập và phiếu xuất (đã hủy), hóa đơn và phiếu dịch vụ (xóa mềm).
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
const ITEM_A = `SMKAC-A${tag}`;
const ITEM_B = `SMKAC-B${tag}`;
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
// Yêu cầu mua do tài khoản thử thường lập, tài khoản thử admin duyệt.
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
      'Idempotency-Key': `smoke-accrual-${tag}-${++keySeq}`,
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
const PENDING = 'invoice-debts-finance/pending-invoices';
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
/** Số treo của một đối tượng: bên mua 335, bên bán 3387. */
async function pendingOf(type, partnerId) {
  let total = 0;
  for (let page = 1; ; page++) {
    const r = await api(
      'GET',
      `${PENDING}?partner_type=${type}&pageSize=200&page=${page}`,
    );
    if (!r.ok) throw new Error(`pending-invoices ${brief(r)}`);
    for (const row of r.d.items)
      if (row.partnerId === partnerId) total += row.balance;
    if (r.d.items.length < 200) return total;
  }
}

const itemIds = [];
const invoiceIds = [];
const customerIds = new Set();
let groupId = null;
let receiptId = null;
let caseId = null;

async function createItem(code) {
  const r = await api('POST', 'items-garage', {
    itemCode: code,
    itemName: `Smoke chờ hóa đơn ${code}`,
    unit: 'Cái',
    itemType: 'PT',
    itemGroup: `SMKAC${tag}`,
  });
  if (r.d?.id) itemIds.push(r.d.id);
  return r;
}
async function createInvoice(direction, preVat, extra) {
  const r = await api('POST', 'invoices', {
    invoiceNo: `SMKAC${direction}${tag}${invoiceIds.length}`,
    serialNo: 'K26SMK',
    invoiceDate: today,
    direction,
    sellerName: 'Smoke bên bán',
    buyerName: 'Smoke bên mua',
    preVatAmount: preVat,
    vatAmount: preVat * 0.1,
    totalAmount: preVat * 1.1,
    notes: `smoke garage-invoice-accrual ${tag}`,
    ...extra,
  });
  if (r.d?.id) invoiceIds.push(r.d.id);
  return r;
}

try {
  // A. Nhập kho 3 món A có hóa đơn, 1 món B không hóa đơn.
  const accounts = Object.fromEntries(
    (
      await q(
        `SELECT account_code, id FROM chart_of_accounts_management
          WHERE NOT is_deleted AND account_code IN ('1561', '632', '5111', '5113')`,
      )
    ).map((a) => [a.account_code, a.id]),
  );
  const group = await api('POST', 'items-garage/groups', {
    groupCode: `SMKAC${tag}`,
    groupName: `Smoke chờ hóa đơn ${tag}`,
    inventoryAccountId: accounts['1561'],
    cogsAccountId: accounts['632'],
  });
  groupId = group.d?.id ?? null;
  const madeA = await createItem(ITEM_A);
  const madeB = await createItem(ITEM_B);
  check(
    'A1 nhóm hàng và hai mã hàng',
    group.ok && madeA.ok && madeB.ok,
    `${brief(group)} | ${brief(madeA)}`,
  );

  const supplier = (
    await q(
      `SELECT o.supplier_id AS id, b.tax_code FROM proc_orders_garage o
         JOIN business_partners_management b ON b.id = o.supplier_id AND NOT b.is_deleted
        WHERE NOT o.is_deleted AND nullif(trim(b.tax_code), '') IS NOT NULL
          AND (SELECT count(*) FROM business_partners_management d
                WHERE d.tax_code = b.tax_code AND NOT d.is_deleted) = 1
        ORDER BY o.created_at DESC LIMIT 1`,
    )
  )[0];
  check(
    'A2 có nhà cung cấp kèm MST để thử',
    supplier,
    'không có đơn mua nào có NCC kèm MST',
  );
  const before = await pendingOf('SUPPLIER', supplier.id);

  const pr = await api(
    'POST',
    'procurement-requests-garage',
    {
      requestDate: today,
      neededDate: today,
      title: `SMOKE chờ hóa đơn ${tag}`,
      lines: [
        [ITEM_A, 3, 100000],
        [ITEM_B, 1, 50000],
      ].map(([itemCode, qtyRequested, estUnitPrice]) => ({
        lineType: 'GOODS',
        itemCode,
        itemName: `Smoke chờ hóa đơn ${itemCode}`,
        qtyRequested,
        estUnitPrice,
      })),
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
      unitPrice: l.itemCode === ITEM_A ? 100000 : 50000,
      requestLineId: l.id,
    })),
  });
  const poId = po.d?.id;
  await api('PATCH', `procurement-orders-garage/${poId}`, {
    supplierId: supplier.id,
  });
  for (const step of ['submit', 'approve', 'issue'])
    await api('POST', `procurement-orders-garage/${poId}/${step}`, {});
  const order = (await api('GET', `procurement-orders-garage/${poId}`)).d;
  const receipt = await api('POST', 'garage-goods-receipts', {
    receiptDate: today,
    supplierId: order?.supplierId,
    supplierName: order?.supplierName ?? 'Smoke NCC',
    branchId: order?.branchId ?? undefined,
    garageProcurementOrderId: poId,
    status: 'DRAFT',
    lines: (order?.lines ?? []).map((l) => ({
      itemCode: l.itemCode,
      itemName: l.itemName,
      unit: 'Cái',
      qtyReceived: Number(l.qtyOrdered),
      unitCost: Number(l.unitPrice),
      procurementOrderLineId: l.id,
      hasInvoice: l.itemCode === ITEM_A,
    })),
  });
  receiptId = receipt.d?.id ?? null;
  const posted = await api(
    'POST',
    `garage-goods-receipts/${receiptId}/post`,
    {},
  );
  const receiptLines = await waitLines(
    'GOODS_RECEIPT',
    receiptId,
    (rows) => rows.length >= 4,
  );
  check(
    'A3 phiếu nhập ra hai bút toán cặp: Nợ 156 / Có 335 sổ có hóa đơn 300.000, Nợ 156 / Có 331 sổ không hóa đơn 50.000',
    posted.ok &&
      balanced(receiptLines) &&
      near(sum(receiptLines, '156', 'debit', 1), 300000) &&
      near(sum(receiptLines, '335', 'credit', 1), 300000) &&
      near(sum(receiptLines, '331', 'credit', 0), 50000) &&
      sum(receiptLines, '335', 'credit', 0) === 0,
    `${brief(receipt)} ${brief(posted)} ${JSON.stringify(receiptLines)}`,
  );
  const accrualLine = receiptLines.find((r) => r.code === '335');
  check(
    'A4 dòng 335 nằm ở tài khoản con Y=1 đúng chi nhánh và mang nhà cung cấp',
    Number(accrualLine?.y) === 1 &&
      accrualLine?.branch_id &&
      accrualLine?.partner_id === supplier.id,
    JSON.stringify(accrualLine),
  );
  check(
    'A5 bảng chờ hóa đơn bên mua tăng 300.000 cho nhà cung cấp',
    near((await pendingOf('SUPPLIER', supplier.id)) - before, 300000),
    `${before} -> ${await pendingOf('SUPPLIER', supplier.id)}`,
  );

  // B. Hóa đơn mua lệch giá, rồi hóa đơn khớp giá.
  // B1 mang ngày hôm trước: khi hôm nay là ngày bật, hóa đơn trước mốc vẫn phải tất toán phiếu nhập đã treo.
  for (const [label, price, invoiceDate] of [
    [
      'B1 hóa đơn ngày trước phiếu nhập, giá cao hơn phiếu nhập',
      110000,
      yesterday,
    ],
    ['B2 hóa đơn khớp giá phiếu nhập', 100000, today],
  ]) {
    const preVat = 3 * price;
    const invoice = await createInvoice('IN', preVat, {
      invoiceDate,
      sellerTaxCode: supplier.tax_code,
      items: [
        {
          description: `Smoke dòng hóa đơn ${ITEM_A} ${price}`,
          unit: 'Cái',
          quantity: 3,
          unitPrice: price,
          preVatAmount: preVat,
          vatRate: 10,
          vatAmount: preVat * 0.1,
          totalAmount: preVat * 1.1,
        },
      ],
    });
    const id = invoice.d?.id;
    const linked = await api(
      'PATCH',
      `procurement-orders-garage/${poId}/supplier-invoice`,
      { supplierInvoiceId: id },
    );
    const link = (
      await api(
        'GET',
        `${LEDGER}/links?scope=all&search=${encodeURIComponent(invoice.d?.invoiceNo ?? '-')}`,
      )
    ).d?.items?.[0];
    const matched = await api('PATCH', `${LEDGER}/links/${link?.id}`, {
      itemCode: ITEM_A,
    });
    const rows = await waitLines(
      'INVOICE',
      id,
      (r) => sum(r, '335', 'debit', 1) > 0,
    );
    const warned = JSON.stringify(rows[0]?.warnings ?? []).includes(
      'ACCRUAL_PRICE_DIFF',
    );
    const left = (await pendingOf('SUPPLIER', supplier.id)) - before;
    check(
      `${label}: Nợ 335 đúng tiền hàng, không ghi tăng 156 lần nữa, cảnh báo ${price === 100000 ? 'không' : 'có'}, còn treo ${300000 - preVat}`,
      invoice.ok &&
        linked.ok &&
        matched.ok &&
        balanced(rows) &&
        near(sum(rows, '335', 'debit', 1), preVat) &&
        near(sum(rows, '331', 'credit', 1), preVat * 1.1) &&
        sum(rows, '156', 'debit', 1) === 0 &&
        warned === (price !== 100000) &&
        near(left, 300000 - preVat),
      `${brief(invoice)} ${brief(linked)} ${brief(matched)} treo ${left} ${JSON.stringify(rows)}`,
    );
    if (price !== 100000) {
      await api('PATCH', `procurement-orders-garage/${poId}/supplier-invoice`, {
        supplierInvoiceId: null,
      });
      await api('DELETE', `invoices/${id}`);
      await waitLines('INVOICE', id, (r) => r.length === 0);
    }
  }

  // C. Phiếu dịch vụ muốn xuất hóa đơn, dùng 2 món A.
  const made = await api('POST', 'cases-garage', {
    licensePlate: `SMA-${tag.slice(-5)}`,
    customerName: 'Smoke chờ hóa đơn',
    customerPhone: `09${tag}`,
    quote: { wantsInvoice: true },
    services: [
      {
        productTypeCode: 'PT',
        productCode: ITEM_A,
        productName: 'Smoke phụ tùng A',
        quantity: 2,
        unitPrice: 150000,
        taxRate: 10,
      },
    ],
  });
  caseId = made.d?.id ?? null;
  if (made.d?.customerId) customerIds.add(made.d.customerId);
  await api('PATCH', `cases-garage/${caseId}/status`, {
    status: 'IN_PROGRESS',
  });
  const issue = (await api('GET', `cases-garage/${caseId}`)).d?.stockIssue;
  const cogs = await waitLines(
    'STOCK_ISSUE',
    issue?.id ?? null,
    (r) => r.length >= 2,
  );
  check(
    'C1 giá vốn cùng sổ có hóa đơn với hàng tồn, không cần dòng chuyển giữa sổ',
    issue?.status === 'POSTED' &&
      near(sum(cogs, '632', 'debit', 1), 200000) &&
      near(sum(cogs, '156', 'credit', 1), 200000) &&
      !cogs.some((r) => r.code === '1388'),
    `${brief(made)} ${JSON.stringify(issue)} ${JSON.stringify(cogs)}`,
  );
  const completed = await api('PATCH', `cases-garage/${caseId}/status`, {
    status: 'COMPLETED',
  });
  const revenue = await waitLines('SERVICE_CASE', caseId, (r) => r.length >= 2);
  const held = sum(revenue, '3387', 'credit', 1);
  check(
    'C2 hoàn thành: Nợ 131 / Có 3387 sổ có hóa đơn, chưa ghi doanh thu',
    completed.ok &&
      held > 0 &&
      near(sum(revenue, '131', 'debit', 1), held) &&
      !revenue.some((r) => r.code.startsWith('511')),
    `${brief(completed)} ${JSON.stringify(revenue)}`,
  );
  const customer = revenue.find((r) => r.code === '3387')?.partner_id ?? null;
  const caseHeld = await pendingOf('CUSTOMER', customer);

  // D. Hóa đơn bán về: ghi doanh thu và thuế, tất toán 3387; bút toán treo của phiếu còn nguyên.
  const preVat = Math.round((held / 1.1) * 100) / 100;
  const sale = await createInvoice('OUT', preVat, {
    vatAmount: held - preVat,
    totalAmount: held,
  });
  const saleId = sale.d?.id;
  const attach = await api('POST', `cases-garage/${caseId}/linked-invoices`, {
    items: [{ invoiceId: saleId, linkType: 'OUT' }],
  });
  const settled = await waitLines(
    'INVOICE',
    saleId,
    (r) => sum(r, '3387', 'debit', 1) > 0,
  );
  const kept = await linesOf('SERVICE_CASE', caseId);
  check(
    'D1 hóa đơn bán: Nợ 3387 / Có 131 đúng số đã treo, 131 còn đúng tiền hóa đơn',
    sale.ok &&
      attach.ok &&
      balanced(settled) &&
      near(sum(settled, '3387', 'debit', 1), held) &&
      near(sum(settled, '131', 'credit', 1), held) &&
      near(sum(settled, '131', 'debit', 1), held),
    `${brief(sale)} ${brief(attach)} ${JSON.stringify(settled)}`,
  );
  check(
    'D2 bút toán treo của phiếu được giữ, số chờ hóa đơn của khách giảm đúng số đã treo',
    near(sum(kept, '3387', 'credit', 1), held) &&
      near(caseHeld - (await pendingOf('CUSTOMER', customer)), held),
    `${JSON.stringify(kept)} ${caseHeld} -> ${await pendingOf('CUSTOMER', customer)}`,
  );
  const linkId = (
    await q(
      `SELECT id FROM case_invoice_links_garage WHERE case_id = $1 AND invoice_id = $2`,
      [caseId, saleId],
    )
  )[0]?.id;
  const detach = await api(
    'DELETE',
    `cases-garage/${caseId}/linked-invoices/${linkId}`,
  );
  const freed = await waitLines(
    'INVOICE',
    saleId,
    (r) => r.length > 0 && sum(r, '3387', 'debit', 1) === 0,
  );
  check(
    'D3 gỡ hóa đơn khỏi phiếu: hóa đơn hết cặp tất toán, phiếu treo lại đủ số',
    detach.ok &&
      freed.length > 0 &&
      sum(freed, '3387', 'debit', 1) === 0 &&
      near(await pendingOf('CUSTOMER', customer), caseHeld),
    `${brief(detach)} ${JSON.stringify(freed)}`,
  );
} finally {
  if (caseId) await api('DELETE', `cases-garage/${caseId}`);
  for (const id of invoiceIds) await api('DELETE', `invoices/${id}`);
  await api('POST', `${LEDGER}/links/rescan`, {
    dateFrom: yesterday,
    dateTo: today,
  });
  if (receiptId) {
    const cancel = await api(
      'POST',
      `garage-goods-receipts/${receiptId}/cancel`,
      {},
    );
    const left = await waitLines(
      'GOODS_RECEIPT',
      receiptId,
      (r) => r.length === 0,
    );
    check(
      'Z1 hủy phiếu nhập thử: bút toán chờ duyệt được gỡ',
      cancel.ok && left.length === 0,
      `${brief(cancel)} ${left.length}`,
    );
  }
  const live = await q(
    `SELECT source_type, source_id FROM journal_entries_finance
      WHERE NOT is_deleted AND status IN ('PENDING', 'POSTED') AND source_id = ANY($1::uuid[])`,
    [[caseId, receiptId, ...invoiceIds].filter(Boolean)],
  );
  check(
    'Z2 không còn bút toán hiệu lực của chứng từ thử',
    live.length === 0,
    JSON.stringify(live),
  );
  await q(
    `DELETE FROM item_invoice_aliases_garage WHERE item_code = ANY($1::varchar[])`,
    [[ITEM_A, ITEM_B]],
  );
  for (const id of itemIds) await api('DELETE', `items-garage/${id}`);
  if (groupId) await api('DELETE', `items-garage/groups/${groupId}`);
  for (const id of customerIds) await api('DELETE', `customers-garage/${id}`);
  await db.end();
}

const failed = results.filter((x) => !x).length;
console.log(`TOTAL ${results.length}, FAILED ${failed}`);
process.exit(failed ? 1 : 0);
