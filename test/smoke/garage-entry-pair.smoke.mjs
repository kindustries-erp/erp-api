// Smoke bút toán cặp và nhà cung cấp trên phiếu nhập (KINDU-6337): đơn mua chỉ gõ tên nhà cung cấp thì phải chọn
// trong danh mục mới nhập kho; duyệt, hủy, từ chối, xóa một bút toán thì áp cho cả bút toán cặp ở sổ còn lại.
// CÓ GHI DB, chỉ DB dev/demo.
// Env: E2E_PASSWORD, GARAGE_STOCK_SMOKE_WRITE=1, SMOKE_DATABASE_URL, E2E_API_URL.
// Còn lại sau smoke: đề nghị mua, đơn mua thử, phiếu nhập và phiếu xuất (đã hủy), bút toán (đã hủy, từ chối hoặc xóa mềm).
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
const CODE = (n) => `SMKEP-${n}${tag}`;
const today = new Date().toLocaleDateString('sv-SE', {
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
      'Idempotency-Key': `smoke-pair-${tag}-${++keySeq}`,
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

const RINV = 'goods-receipt-invoices-garage';
const ISSUES = 'inventory-movements-garage-issues';
const FLOW = 'posting-flow-finance';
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
const receiptIds = [];
let groupId = null;
let issueId = null;
let confirmedLine = null;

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
/** Đơn mua đã phát hành, nhà cung cấp chỉ gõ tên. */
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
      title: `SMOKE bút toán cặp ${tag}`,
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
    supplierName: 'Smoke NCC gõ tay',
    lines: prLines.map((l) => ({
      lineType: l.lineType,
      itemCode: l.itemCode,
      itemName: l.itemName,
      qtyOrdered: Number(l.qtyRequested),
      unitPrice: Number(l.estUnitPrice),
      requestLineId: l.id,
    })),
  });
  for (const step of ['submit', 'approve', 'issue'])
    await api('POST', `procurement-orders-garage/${po.d?.id}/${step}`, {});
  return (await api('GET', `procurement-orders-garage/${po.d?.id}`)).d;
}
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
    groupCode: `SMKEP${tag}`,
    groupName: `Smoke phiếu nhập ${tag}`,
    inventoryAccountId: accounts['1561'],
    cogsAccountId: accounts['632'],
  });
  groupId = group.d?.id ?? null;
  const code = CODE('A');
  const item = await api('POST', 'items-garage', {
    itemCode: code,
    itemName: `Smoke bút toán cặp ${code}`,
    unit: 'Cái',
    itemType: 'PT',
    itemGroup: `SMKEP${tag}`,
  });
  if (item.d?.id) itemIds.push(item.d.id);
  const order = await createOrder([[code, 10, 100000]]);
  const orderPath = `procurement-orders-garage/${order?.id}`;
  check(
    'S0 đơn mua đã phát hành, nhà cung cấp chỉ gõ tên',
    group.ok && item.ok && order?.status === 'ISSUED' && !order.supplierId,
    `${brief(group)} ${JSON.stringify(order)?.slice(0, 300)}`,
  );

  // A. Nhà cung cấp trên phiếu nhập
  const draft = (qty, extra = {}) =>
    api('POST', 'garage-goods-receipts', {
      receiptDate: today,
      garageProcurementOrderId: order.id,
      status: 'DRAFT',
      lines: [
        {
          itemCode: code,
          itemName: `Smoke bút toán cặp ${code}`,
          unit: 'Cái',
          qtyReceived: qty,
          unitCost: 100000,
          procurementOrderLineId: order.lines[0].id,
        },
      ],
      ...extra,
    });
  const first = await draft(5);
  const receiptId = first.d?.id;
  if (receiptId) receiptIds.push(receiptId);
  check(
    'A1 lưu nháp được, phiếu giữ tên gõ tay và báo đơn chưa chọn nhà cung cấp',
    first.ok &&
      !first.d.supplierId &&
      first.d.supplierName === 'Smoke NCC gõ tay' &&
      first.d.orderSupplierPicked === false &&
      near(first.d.orderGoodsAmount, 1000000) &&
      near(first.d.orderReceivedAmount, 0),
    brief(first),
  );
  const blocked = await api(
    'POST',
    `garage-goods-receipts/${receiptId}/post`,
    {},
  );
  check(
    'A2 chưa chọn nhà cung cấp trong danh mục: không nhập kho, nói rõ lý do',
    blocked.status === 400 && /nhà cung cấp/.test(JSON.stringify(blocked.data)),
    brief(blocked),
  );
  const picked = await api('PATCH', `garage-goods-receipts/${receiptId}`, {
    supplierId: supplier.id,
  });
  const posted = await api(
    'POST',
    `garage-goods-receipts/${receiptId}/post`,
    {},
  );
  const savedOrder = (await api('GET', orderPath)).d;
  check(
    'A3 chọn rồi thì nhập kho được, đơn mua nhận cùng nhà cung cấp',
    picked.ok &&
      posted.ok &&
      savedOrder?.supplierId === supplier.id &&
      savedOrder.supplierName === supplier.name,
    `${brief(picked)} ${brief(posted)} ${JSON.stringify(savedOrder)?.slice(0, 200)}`,
  );
  const second = await draft(5);
  if (second.d?.id) receiptIds.push(second.d.id);
  check(
    'A4 phiếu sau của đơn: tự có nhà cung cấp, biết đã nhận 500.000 / 1.000.000',
    second.d?.supplierId === supplier.id &&
      second.d.orderSupplierPicked === true &&
      near(second.d.orderReceivedAmount, 500000),
    brief(second),
  );
  if (second.d?.id) await api('DELETE', `garage-goods-receipts/${second.d.id}`);

  // B. Bút toán cặp: xuất 2 cái rồi chốt không có hóa đơn
  const issue = await api('POST', ISSUES, {
    voucherDate: today,
    branchId: savedOrder?.branchId ?? branch.id,
    partnerName: 'Smoke',
    lines: [{ itemCode: code, itemName: `Smoke ${code}`, unit: 'Cái', qty: 2 }],
  });
  issueId = issue.d?.id ?? null;
  const issued = await api('POST', `${ISSUES}/${issueId}/post`, {});
  const lineId = (await api('GET', `garage-goods-receipts/${receiptId}`)).d
    ?.lines?.[0]?.id;
  /** Chốt không có hóa đơn, trả hai bút toán cặp vừa sinh. */
  const makePair = async () => {
    const confirm = await api('POST', `${RINV}/no-invoice`, {
      receiptLineIds: [lineId],
    });
    if (confirm.ok) confirmedLine = lineId;
    const [row] = await q(
      `SELECT id FROM goods_receipt_no_invoice_garage WHERE receipt_line_id = $1 AND reverted_at IS NULL`,
      [lineId],
    );
    const rows = await until(
      () => linesOf('RECEIPT_NO_INVOICE', row?.id ?? null),
      (r) => new Set(r.map((x) => x.entry)).size === 2,
    );
    return { confirm, rows, ids: [...new Set(rows.map((r) => r.entry))] };
  };
  const revert = async () => {
    const r = await api('POST', `${RINV}/no-invoice/revert`, {
      receiptLineIds: [lineId],
    });
    if (r.ok) confirmedLine = null;
    return r;
  };
  const statusOf = async (ids) =>
    (
      await q(
        `SELECT status, is_deleted FROM journal_entries_finance WHERE id = ANY($1::uuid[])`,
        [ids],
      )
    ).map((r) => (r.is_deleted ? 'DELETED' : r.status));
  const both = (list, status) =>
    list.length === 2 && list.every((s) => s === status);

  let pair = await makePair();
  const detail = (await api('GET', `journal-entries-finance/${pair.ids[0]}`)).d;
  const sibling = detail?.siblings?.[0];
  const net1388 = pair.rows
    .filter((r) => r.code === '1388')
    .reduce((total, r) => total + r.debit - r.credit, 0);
  check(
    'B1 chốt không có hóa đơn ra hai bút toán cặp, 1388 qua hai sổ bằng 0, chi tiết có dòng của cặp',
    issued.ok &&
      pair.confirm.ok &&
      pair.ids.length === 2 &&
      balanced(pair.rows) &&
      near(net1388, 0) &&
      sibling?.id === pair.ids[1] &&
      sibling.lines?.length ===
        pair.rows.filter((r) => r.entry === pair.ids[1]).length &&
      sibling.lines.every((l) => l.accountCode),
    `${brief(issued)} ${brief(pair.confirm)} ${JSON.stringify(detail)?.slice(0, 900)}`,
  );
  const approved = await api('POST', `${FLOW}/approve`, { ids: [pair.ids[0]] });
  const afterApprove = await statusOf(pair.ids);
  check(
    'B2 duyệt một cái: cả hai ghi sổ',
    approved.ok && both(afterApprove, 'POSTED'),
    `${brief(approved)} ${afterApprove}`,
  );
  const cancelled = await api('POST', `${FLOW}/cancel/${pair.ids[1]}`, {
    note: 'smoke hủy cặp',
  });
  const afterCancel = await statusOf(pair.ids);
  check(
    'B3 hủy một cái đã ghi sổ: cả hai bị hủy',
    cancelled.ok && both(afterCancel, 'CANCELLED'),
    `${brief(cancelled)} ${afterCancel}`,
  );
  for (const [name, status, act] of [
    [
      'B4 từ chối một cái: cả hai bị từ chối',
      'REJECTED',
      (id) => api('POST', `${FLOW}/reject/${id}`, { note: 'smoke từ chối' }),
    ],
    [
      'B5 xóa một cái đang chờ: cả hai bị xóa',
      'DELETED',
      (id) => api('DELETE', `journal-entries-finance/${id}`),
    ],
  ]) {
    const undone = await revert();
    pair = await makePair();
    const done = await act(pair.ids[0]);
    const after = await statusOf(pair.ids);
    check(
      name,
      undone.ok && pair.ids.length === 2 && done.ok && both(after, status),
      `${brief(undone)} ${brief(pair.confirm)} ${brief(done)} ${after}`,
    );
  }
} finally {
  if (confirmedLine)
    await api('POST', `${RINV}/no-invoice/revert`, {
      receiptLineIds: [confirmedLine],
    });
  if (issueId) await api('POST', `${ISSUES}/${issueId}/cancel`, {});
  for (const id of receiptIds)
    await api('POST', `garage-goods-receipts/${id}/cancel`, {});
  await sleep(1500);
  const live = await q(
    `SELECT source_type, source_id FROM journal_entries_finance
      WHERE NOT is_deleted AND status IN ('PENDING', 'POSTED') AND source_id = ANY($1::uuid[])`,
    [[issueId, ...receiptIds].filter(Boolean)],
  );
  const stock = await q(
    `SELECT item_code FROM garage_stock_balances WHERE item_code LIKE $1 AND qty_on_hand <> 0`,
    [`SMKEP-%${tag}`],
  );
  check(
    'Z1 dọn xong: hết bút toán hiệu lực, hết tồn của chứng từ thử',
    live.length === 0 && stock.length === 0,
    JSON.stringify({ live, stock }),
  );
  for (const id of itemIds) await api('DELETE', `items-garage/${id}`);
  if (groupId) await api('DELETE', `items-garage/groups/${groupId}`);
  await db.end();
}

const failed = results.filter((x) => !x).length;
console.log(`TOTAL ${results.length}, FAILED ${failed}`);
process.exit(failed ? 1 : 0);
