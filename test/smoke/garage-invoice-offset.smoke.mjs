// Smoke hóa đơn thay thế và bù phiếu nhập không hóa đơn (KINDU-6199): ghép dòng hóa đơn với mã hàng thực
// kèm cờ thay thế, bù một dòng phiếu nhập không hóa đơn, kho thật chuyển ngăn Y=0 sang Y=1, bút toán hóa đơn
// đảo phần đã ghi ở sổ không hóa đơn; gỡ bù và xóa hóa đơn thì mọi thứ quay về.
// CÓ GHI DB, chỉ DB dev/demo. Env như smoke `garage-invoice-stock`: E2E_PASSWORD, GARAGE_STOCK_SMOKE_WRITE=1,
// SMOKE_DATABASE_URL (chỉ đọc sổ), E2E_API_URL, E2E_ADMIN_EMAIL (mặc định ai-test-admin), SMOKE_EXPECT_DB.
// Còn lại sau smoke: yêu cầu mua, đơn mua và phiếu nhập thử (đã hủy), dòng sổ kho của mã thử (ghi và đảo),
// hóa đơn thử (xóa mềm), mã hàng thử (xóa mềm).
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
const ITEM = `SMKOF-${tag}`;
const SUB_NAME = `Smoke tên thay thế trên hóa đơn ${tag}`;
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
      'Idempotency-Key': `smoke-invoffset-${tag}-${++keySeq}`,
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
/** Tồn kho thật của mã thử theo ngăn: [không hóa đơn, có hóa đơn]. */
const buckets = async () => {
  const rows = await q(
    `SELECT invoice_flag, COALESCE(SUM(qty_on_hand), 0) AS qty FROM garage_stock_balances
      WHERE ledger_scope = 'GARAGE' AND item_code = $1 GROUP BY 1`,
    [ITEM],
  );
  const of = (flag) =>
    Number(rows.find((r) => Number(r.invoice_flag) === flag)?.qty ?? 0);
  return [of(0), of(1)];
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Dòng bút toán của hóa đơn theo cờ hóa đơn: tổng Nợ, tổng Có và đối tượng trên dòng 331. */
const journalByFlag = async (invoiceId) =>
  q(
    `SELECT l.invoice_flag AS flag, SUM(l.debit)::float AS debit, SUM(l.credit)::float AS credit
       FROM journal_entries_finance e
       JOIN journal_entry_lines_finance l ON l.entry_id = e.id
      WHERE e.source_type = 'INVOICE' AND e.source_id = $1 AND NOT e.is_deleted
        AND e.status IN ('PENDING', 'POSTED')
      GROUP BY 1 ORDER BY 1`,
    [invoiceId],
  );
async function syncJournal(invoiceId, done) {
  let rows = [];
  for (let i = 0; i < 12; i++) {
    await api('POST', 'posting-flow-finance/sync', {
      scope: 'INVOICE',
      dateFrom: today,
      dateTo: today,
      ids: [invoiceId],
    });
    rows = await journalByFlag(invoiceId);
    if (done(rows)) break;
    await sleep(500);
  }
  return rows;
}
const noInvoiceBook = (rows) => rows.find((r) => Number(r.flag) === 0);
const linkOf = async (invoiceNo) =>
  (
    await api(
      'GET',
      `${LEDGER}/links?scope=all&search=${encodeURIComponent(invoiceNo)}&pageSize=50`,
    )
  ).d?.items?.[0] ?? null;

let itemId = null;
let invoiceId = null;
let receiptId = null;
let issueId = null;

try {
  // A. Mã hàng thực và phiếu nhập không hóa đơn (qua yêu cầu mua, đơn mua).
  const item = await api('POST', 'items-garage', {
    itemCode: ITEM,
    itemName: `Smoke hàng thực ${tag}`,
    unit: 'Cái',
    itemType: 'PT',
  });
  itemId = item.d?.id ?? null;
  check('A1 tạo mã hàng thực', item.ok && itemId, brief(item));

  const supplierId = (
    await q(
      `SELECT supplier_id FROM proc_orders_garage
        WHERE supplier_id IS NOT NULL AND is_deleted = false
        ORDER BY created_at DESC LIMIT 1`,
    )
  )[0]?.supplier_id;
  const pr = await api(
    'POST',
    'procurement-requests-garage',
    {
      requestDate: today,
      neededDate: today,
      title: `SMOKE bù phiếu nhập ${tag}`,
      lines: [
        {
          lineType: 'GOODS',
          itemCode: ITEM,
          itemName: `Smoke hàng thực ${tag}`,
          qtyRequested: 4,
          estUnitPrice: 100000,
        },
      ],
    },
    maker.token,
  );
  const prId = pr.d?.id;
  await attachPrFile(BASE, maker, prId);
  const submit = await api(
    'POST',
    `procurement-requests-garage/${prId}/submit`,
    { approverId: admin.user?.id },
    maker.token,
  );
  const approve = await api(
    'POST',
    `procurement-requests-garage/${prId}/approve`,
    {},
  );
  const prLines =
    (await api('GET', `procurement-requests-garage/${prId}`)).d?.lines ?? [];
  const po = await api('POST', 'procurement-orders-garage', {
    orderDate: today,
    requestId: prId,
    lines: prLines.map((l) => ({
      lineType: l.lineType,
      itemCode: ITEM,
      itemName: l.itemName,
      qtyOrdered: Number(l.qtyRequested),
      unitPrice: 100000,
      requestLineId: l.id,
    })),
  });
  const poId = po.d?.id;
  await api('PATCH', `procurement-orders-garage/${poId}`, { supplierId });
  await api('POST', `procurement-orders-garage/${poId}/submit`, {});
  await api('POST', `procurement-orders-garage/${poId}/approve`, {});
  await api('POST', `procurement-orders-garage/${poId}/issue`, {});
  const issued = (await api('GET', `procurement-orders-garage/${poId}`)).d;
  const receipt = await api('POST', 'garage-goods-receipts', {
    receiptDate: today,
    supplierId: issued?.supplierId,
    supplierName: issued?.supplierName ?? 'Smoke NCC',
    branchId: issued?.branchId ?? undefined,
    garageProcurementOrderId: poId,
    status: 'DRAFT',
    lines: (issued?.lines ?? []).map((l) => ({
      itemCode: ITEM,
      itemName: l.itemName,
      unit: 'Cái',
      qtyReceived: 4,
      unitCost: 100000,
      procurementOrderLineId: l.id,
      hasInvoice: false,
    })),
  });
  receiptId = receipt.d?.id ?? null;
  const posted = receiptId
    ? await api('POST', `garage-goods-receipts/${receiptId}/post`, {})
    : null;
  check(
    'A2 phiếu nhập không hóa đơn ghi sổ: ngăn Y=0 có 4, ngăn Y=1 trống',
    posted?.ok && same(await buckets(), [4, 0]),
    `${brief(submit)} | ${brief(approve)} | ${brief(po)} | ${brief(receipt)} | ${posted ? brief(posted) : ''} ${await buckets()}`,
  );
  const receiptLineId = (
    await q(
      `SELECT id FROM goods_receipt_lines_garage WHERE garage_goods_receipt_id = $1`,
      [receiptId],
    )
  )[0]?.id;

  // B. Hóa đơn mua ghi một mặt hàng khác đứng thay.
  const amount = 5 * 120000;
  const invoiceNo = `SMKOF${tag}`;
  const invoice = await api('POST', 'invoices', {
    invoiceNo,
    serialNo: 'K26SMK',
    invoiceDate: today,
    direction: 'IN',
    sellerName: 'Smoke NCC xuất hóa đơn',
    buyerName: 'Smoke Garage',
    preVatAmount: amount,
    vatAmount: amount * 0.1,
    totalAmount: amount * 1.1,
    notes: `smoke garage-invoice-offset ${tag}`,
    items: [
      {
        description: SUB_NAME,
        unit: 'Cái',
        quantity: 5,
        unitPrice: 120000,
        preVatAmount: amount,
        vatRate: 10,
        vatAmount: amount * 0.1,
        totalAmount: amount * 1.1,
      },
    ],
  });
  invoiceId = invoice.d?.id ?? null;
  const pending = await linkOf(invoiceNo);
  check(
    'B1 hóa đơn mua có dòng chờ ghép',
    invoice.ok && pending?.status === 'PENDING',
    `${brief(invoice)} ${JSON.stringify(pending)}`,
  );
  const lineId = pending?.id;
  const patch = (body) => api('PATCH', `${LEDGER}/links/${lineId}`, body);

  // C. Đánh dấu thay cho hàng khác: ghép mã thực, không học tên.
  const mark = await patch({ itemCode: ITEM, substitute: true });
  const marked = await linkOf(invoiceNo);
  const learned = await q(
    `SELECT 1 FROM item_invoice_aliases_garage WHERE item_code = $1`,
    [ITEM],
  );
  check(
    'C1 ghép thay thế: dòng mang cờ thay thế, mã thực, tên hóa đơn không được học',
    mark.ok &&
      marked?.isSubstitute === true &&
      marked?.itemCode === ITEM &&
      learned.length === 0,
    `${brief(mark)} ${JSON.stringify(marked)} học ${learned.length}`,
  );
  const invoiceItemCode = marked?.invoiceItemCode ?? null;
  const learnedB = await q(
    `SELECT 1 FROM item_invoice_aliases_garage WHERE item_code = $1`,
    [invoiceItemCode],
  );
  const stockOf = async (code) =>
    (
      await api(
        'GET',
        `${LEDGER}/balances?search=${encodeURIComponent(code)}&pageSize=50`,
      )
    ).d?.items?.find((row) => row.itemCode === code) ?? null;
  const stockB = invoiceItemCode ? await stockOf(invoiceItemCode) : null;
  const stockA = await stockOf(ITEM);
  check(
    'C3 kho hóa đơn theo món trên hóa đơn: món mới chỉ có trên hóa đơn tồn 5, mã thực không có tồn hóa đơn, tên được học về món đó',
    /^HD-/.test(invoiceItemCode ?? '') &&
      stockB?.isInvoiceOnly === true &&
      Number(stockB?.qtyOnHand) === 5 &&
      Number(stockA?.qtyOnHand ?? 0) === 0 &&
      learnedB.length === 1,
    `${invoiceItemCode} ${JSON.stringify(stockB)} | ${JSON.stringify(stockA)} học ${learnedB.length}`,
  );
  const catalog = await api(
    'GET',
    `items-garage?search=${encodeURIComponent(invoiceItemCode ?? '-')}`,
  );
  const catalogAll = await api(
    'GET',
    `items-garage?invoiceOnly=include&search=${encodeURIComponent(invoiceItemCode ?? '-')}`,
  );
  check(
    'C4 danh mục chọn hàng mặc định ẩn món chỉ có trên hóa đơn, invoiceOnly=include mới thấy',
    catalog.d?.items?.length === 0 &&
      catalogAll.d?.items?.some((row) => row.itemCode === invoiceItemCode),
    `${brief(catalog)} | ${brief(catalogAll)}`,
  );
  const wrongB = await patch({
    itemCode: ITEM,
    substitute: true,
    invoiceItemCode: ITEM,
  });
  const wrongA = await patch({ itemCode: invoiceItemCode, substitute: true });
  check(
    'C5 món trên hóa đơn phải là món chỉ có trên hóa đơn, hàng thực thì không được -> 400',
    wrongB.status === 400 && wrongA.status === 400,
    `${brief(wrongB)} | ${brief(wrongA)}`,
  );
  const filtered = await api(
    'GET',
    `${LEDGER}/links?scope=all&substitute=1&search=${encodeURIComponent(invoiceNo)}`,
  );
  const plain = await api(
    'GET',
    `${LEDGER}/links?scope=all&substitute=0&search=${encodeURIComponent(invoiceNo)}`,
  );
  check(
    'C2 lọc theo cờ thay thế',
    filtered.d?.items?.length === 1 && plain.d?.items?.length === 0,
    `${brief(filtered)} | ${brief(plain)}`,
  );

  // D. Gợi ý và kiểm tra khi bù.
  const candidates = await api(
    'GET',
    `${LEDGER}/links/${lineId}/offset-candidates?itemCode=${ITEM}`,
  );
  const candidate = candidates.d?.items?.find((c) => c.id === receiptLineId);
  check(
    'D1 gợi ý có dòng phiếu nhập, còn bù được 4',
    candidate?.remainingQty === 4 && candidate?.maxOffsetQty === 4,
    brief(candidates),
  );
  const offset = (qty, extra = {}) =>
    patch({
      itemCode: ITEM,
      substitute: true,
      offsetReceiptLineId: receiptLineId,
      offsetQty: qty,
      ...extra,
    });
  const tooMany = await offset(6);
  const overReceipt = await offset(5);
  const notMarked = await offset(2, { substitute: false });
  check(
    'D2 vượt số lượng dòng hóa đơn, vượt phần còn của phiếu nhập, chưa đánh dấu thay thế -> 400, kho không đổi',
    tooMany.status === 400 &&
      overReceipt.status === 400 &&
      notMarked.status === 400 &&
      same(await buckets(), [4, 0]),
    `${brief(tooMany)} | ${brief(overReceipt)} | ${brief(notMarked)} ${await buckets()}`,
  );

  // E. Bù 3: kho thật chuyển ngăn, bút toán hóa đơn đảo phần Y=0.
  const apply = await offset(3);
  const applied = await linkOf(invoiceNo);
  check(
    'E1 bù 3: ngăn Y=0 còn 1, ngăn Y=1 có 3, dòng hiện số bù và số phiếu nhập',
    apply.ok &&
      same(await buckets(), [1, 3]) &&
      applied?.offsetQty === 3 &&
      Boolean(applied?.offsetReceiptNo),
    `${brief(apply)} ${await buckets()} ${JSON.stringify(applied)}`,
  );
  const again = await offset(3);
  check(
    'E2 gửi lại đúng yêu cầu: không chuyển ngăn lần hai',
    again.ok && same(await buckets(), [1, 3]),
    `${brief(again)} ${await buckets()}`,
  );
  const journal = await syncJournal(invoiceId, (rows) => noInvoiceBook(rows));
  const y0 = noInvoiceBook(journal);
  check(
    'E3 bút toán hóa đơn có vế đảo ở sổ không hóa đơn đúng 300.000 hai vế',
    y0 && y0.debit === 300000 && y0.credit === 300000,
    JSON.stringify(journal),
  );
  const books = await q(
    `SELECT e.invoice_flag AS book, COUNT(DISTINCT l.invoice_flag)::int AS flags,
            SUM(l.debit)::float AS debit, SUM(l.credit)::float AS credit
       FROM journal_entries_finance e
       JOIN journal_entry_lines_finance l ON l.entry_id = e.id
      WHERE e.source_type = 'INVOICE' AND e.source_id = $1 AND NOT e.is_deleted
        AND e.status IN ('PENDING', 'POSTED')
      GROUP BY e.id, e.invoice_flag ORDER BY e.invoice_flag DESC`,
    [invoiceId],
  );
  check(
    'E3b hóa đơn có hai bút toán cặp, mỗi bút toán một sổ và tự cân',
    books.length === 2 &&
      same(books.map((b) => Number(b.book)), [1, 0]) &&
      books.every((b) => b.flags === 1 && Math.abs(b.debit - b.credit) < 0.01),
    JSON.stringify(books),
  );
  const partnerLine = await q(
    `SELECT l.partner_id FROM journal_entries_finance e
       JOIN journal_entry_lines_finance l ON l.entry_id = e.id
      WHERE e.source_type = 'INVOICE' AND e.source_id = $1 AND NOT e.is_deleted
        AND l.invoice_flag = 0 AND l.debit > 0`,
    [invoiceId],
  );
  check(
    'E4 dòng Nợ 331 sổ không hóa đơn mang nhà cung cấp của phiếu nhập',
    partnerLine.length === 1 && partnerLine[0].partner_id === supplierId,
    `${JSON.stringify(partnerLine)} ncc ${supplierId}`,
  );
  const byReceipt = await api(
    'GET',
    `${LEDGER}/links/receipt-offsets/${receiptId}`,
  );
  check(
    'E5 phiếu nhập thấy hóa đơn đang bù',
    byReceipt.d?.items?.length === 1 &&
      byReceipt.d.items[0].qty === 3 &&
      byReceipt.d.items[0].invoiceNo === invoiceNo,
    brief(byReceipt),
  );

  const blocked = await api(
    'POST',
    `garage-goods-receipts/${receiptId}/cancel`,
    {},
  );
  check(
    'E6 hủy phiếu nhập đang được bù -> 400 nêu số hóa đơn cần gỡ bù',
    blocked.status === 400 &&
      JSON.stringify(blocked.d ?? blocked.data ?? '').includes(invoiceNo) &&
      same(await buckets(), [1, 3]),
    `${brief(blocked)} ${await buckets()}`,
  );

  // F. Gỡ bù: kho và bút toán về như trước.
  const release = await patch({ itemCode: ITEM, substitute: true });
  const afterRelease = await syncJournal(
    invoiceId,
    (rows) => !noInvoiceBook(rows),
  );
  check(
    'F1 gỡ bù: kho về [4, 0], bút toán hết vế sổ không hóa đơn',
    release.ok && same(await buckets(), [4, 0]) && !noInvoiceBook(afterRelease),
    `${brief(release)} ${await buckets()} ${JSON.stringify(afterRelease)}`,
  );

  // H. Hàng đã xuất kho trước khi hóa đơn về: vẫn bù đủ, phần còn trong kho mới chuyển ngăn.
  const issue = await api('POST', 'inventory-movements-garage-issues', {
    voucherDate: today,
    remarks: `smoke garage-invoice-offset ${tag}`,
    lines: [{ itemCode: ITEM, itemName: `Smoke hàng thực ${tag}`, qty: 3 }],
  });
  issueId = issue.d?.id ?? null;
  const issuePost = issueId
    ? await api('POST', `inventory-movements-garage-issues/${issueId}/post`, {})
    : null;
  const afterIssue = await buckets();
  const candidatesIssued = await api(
    'GET',
    `${LEDGER}/links/${lineId}/offset-candidates?itemCode=${ITEM}`,
  );
  const candidateIssued = candidatesIssued.d?.items?.find(
    (c) => c.id === receiptLineId,
  );
  const applyIssued = await offset(3);
  const linkIssued = await linkOf(invoiceNo);
  check(
    'H1 xuất 3 rồi bù 3: chỉ 1 còn trong kho chuyển ngăn, 2 ghi là đã xuất',
    issuePost?.ok &&
      same(afterIssue, [1, 0]) &&
      candidateIssued?.maxOffsetQty === 4 &&
      applyIssued.ok &&
      same(await buckets(), [0, 1]) &&
      linkIssued?.offsetQty === 3 &&
      linkIssued?.offsetIssuedQty === 2,
    `${brief(issue)} ${issuePost ? brief(issuePost) : ''} ${afterIssue} ${JSON.stringify(candidateIssued)} ${brief(applyIssued)} ${await buckets()} ${JSON.stringify(linkIssued)}`,
  );
  const journalIssued = await syncJournal(
    invoiceId,
    (rows) => noInvoiceBook(rows)?.debit === 300000,
  );
  const warnings = await q(
    `SELECT warnings FROM journal_entries_finance
      WHERE source_type = 'INVOICE' AND source_id = $1 AND NOT is_deleted
        AND status IN ('PENDING', 'POSTED')`,
    [invoiceId],
  );
  const y0Issued = noInvoiceBook(journalIssued);
  check(
    'H2 bút toán: Nợ 331 sổ không hóa đơn đủ 300.000, có cảnh báo hàng đã xuất, mỗi sổ tự cân',
    y0Issued?.debit === 300000 &&
      journalIssued.every((r) => Math.abs(r.debit - r.credit) < 0.01) &&
      JSON.stringify(warnings).includes('OFFSET_ISSUED'),
    `${JSON.stringify(journalIssued)} ${JSON.stringify(warnings)}`,
  );
  const releaseIssued = await patch({ itemCode: ITEM, substitute: true });
  const afterReleaseIssued = await buckets();
  const issueCancel = await api(
    'POST',
    `inventory-movements-garage-issues/${issueId}/cancel`,
    { note: 'smoke dọn' },
  );
  if (issueCancel.ok) issueId = null;
  check(
    'H3 gỡ bù rồi hủy phiếu xuất: kho về [1, 0] rồi [4, 0]',
    releaseIssued.ok &&
      same(afterReleaseIssued, [1, 0]) &&
      issueCancel.ok &&
      same(await buckets(), [4, 0]),
    `${brief(releaseIssued)} ${afterReleaseIssued} ${brief(issueCancel)} ${await buckets()}`,
  );

  // G. Bù lại rồi xóa hóa đơn: quét lại thì phần bù tự gỡ.
  const reapply = await offset(2);
  const moved = await buckets();
  const del = await api('DELETE', `invoices/${invoiceId}`);
  await api('POST', `${LEDGER}/links/rescan`, {
    dateFrom: today,
    dateTo: today,
  });
  check(
    'G1 xóa hóa đơn đang bù rồi quét lại: kho về [4, 0]',
    reapply.ok &&
      same(moved, [2, 2]) &&
      del.ok &&
      same(await buckets(), [4, 0]),
    `${brief(reapply)} ${moved} ${brief(del)} ${await buckets()}`,
  );
} finally {
  if (invoiceId) await api('DELETE', `invoices/${invoiceId}`);
  await api('POST', `${LEDGER}/links/rescan`, {
    dateFrom: today,
    dateTo: today,
  });
  if (issueId)
    await api('POST', `inventory-movements-garage-issues/${issueId}/cancel`, {
      note: 'smoke dọn',
    });
  if (receiptId)
    await api('POST', `garage-goods-receipts/${receiptId}/cancel`, {});
  // Món chỉ có trên hóa đơn do lần chạy này tạo, kèm tên đã học
  const invoiceOnly = await q(
    `SELECT id, item_code FROM items_garage WHERE item_name = $1 AND is_invoice_only`,
    [SUB_NAME],
  );
  for (const row of invoiceOnly) {
    await api('DELETE', `items-garage/${row.id}`);
    await q(`DELETE FROM item_invoice_aliases_garage WHERE item_code = $1`, [
      row.item_code,
    ]);
  }
  const leftB = await q(
    `SELECT COALESCE(SUM(qty_on_hand), 0)::float AS qty FROM garage_invoice_stock_balances
      WHERE item_code = ANY($1::varchar[])`,
    [invoiceOnly.map((row) => row.item_code)],
  );
  check(
    'Z2 sau dọn: kho hóa đơn của món trên hóa đơn về 0',
    Number(leftB[0]?.qty ?? 0) === 0,
    JSON.stringify(leftB),
  );
  check(
    'Z1 sau dọn: kho thật của mã thử về 0 ở cả hai ngăn',
    same(await buckets(), [0, 0]),
    String(await buckets()),
  );
  if (itemId) await api('DELETE', `items-garage/${itemId}`);
  await db.end();
}

const failed = results.filter((x) => !x).length;
console.log(`TOTAL ${results.length}, FAILED ${failed}`);
process.exit(failed ? 1 : 0);
