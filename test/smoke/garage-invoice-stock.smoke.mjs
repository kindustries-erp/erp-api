// Smoke Chặng B `garage-stock-flow`: kho hóa đơn garage tăng theo hóa đơn mua, giảm theo hóa đơn bán.
// CÓ GHI DB, chỉ DB dev/demo. API phải chạy với `GARAGE_INVOICE_STOCK_FROM` đã đặt (ngày <= hôm nay).
// Env: E2E_PASSWORD (bắt buộc), GARAGE_STOCK_SMOKE_WRITE=1 (bắt buộc), SMOKE_DATABASE_URL (bắt buộc, DB của đúng
// API đang chạy; chỉ đọc sổ), E2E_API_URL, E2E_ADMIN_EMAIL (mặc định ai-test-admin), SMOKE_EXPECT_DB (mặc định erp_demo).
// Dọn cuối bài: xóa mềm hai hóa đơn thử rồi quét lại (sổ đảo về 0), xóa mềm mã hàng.
// Còn lại sau smoke: dòng sổ kho hóa đơn của mã thử (ghi và đảo), liên kết dòng hóa đơn, một tên đã học theo mã thử.
import pg from 'pg';

import { resolveApiUrl } from './e2e-ports.mjs';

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
const ITEM = `SMKIV-${tag}`;
const ALIAS_NAME = `Smoke tên riêng trên hóa đơn ${tag}`;
const today = new Date().toLocaleDateString('sv-SE', {
  timeZone: 'Asia/Ho_Chi_Minh',
});
const results = [];
const check = (name, ok, detail = '') => {
  results.push(Boolean(ok));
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
let keySeq = 0;
async function api(method, path, body) {
  const r = await fetch(`${BASE}/api/v2/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `smoke-invstock-${tag}-${++keySeq}`,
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
const balanceOf = async (table, scope) =>
  Number(
    (
      await q(
        `SELECT COALESCE(SUM(qty_on_hand), 0) AS qty FROM ${table}
          WHERE ledger_scope = $1 AND item_code = $2`,
        [scope, ITEM],
      )
    )[0].qty,
  );
const invoiceStock = () =>
  balanceOf('garage_invoice_stock_balances', 'GARAGE_INVOICE');
const realStock = () => balanceOf('garage_stock_balances', 'GARAGE');
const rescan = () =>
  api('POST', `${LEDGER}/links/rescan`, { dateFrom: today, dateTo: today });
const linksOf = async (invoiceNo, extra = '') =>
  (
    await api(
      'GET',
      `${LEDGER}/links?scope=all&search=${encodeURIComponent(invoiceNo)}&pageSize=50${extra}`,
    )
  ).d?.items ?? [];
const line = (description, quantity, unitPrice, itemCode) => ({
  description,
  unit: 'Cái',
  quantity,
  unitPrice,
  preVatAmount: quantity * unitPrice,
  vatRate: 10,
  vatAmount: quantity * unitPrice * 0.1,
  totalAmount: quantity * unitPrice * 1.1,
  ...(itemCode ? { itemCode } : {}),
});
async function createInvoice(direction, suffix, items) {
  const invoiceNo = `SMK${suffix}${tag}`;
  const total = items.reduce((sum, i) => sum + i.totalAmount, 0);
  const r = await api('POST', 'invoices', {
    invoiceNo,
    serialNo: 'K26SMK',
    invoiceDate: today,
    direction,
    sellerName: direction === 'IN' ? 'Smoke NCC' : 'Smoke Garage',
    buyerName: direction === 'IN' ? 'Smoke Garage' : 'Smoke khách',
    preVatAmount: total / 1.1,
    vatAmount: total - total / 1.1,
    totalAmount: total,
    notes: `smoke garage-invoice-stock ${tag}`,
    items,
  });
  return { r, id: r.d?.id ?? null, invoiceNo };
}

const invoiceIds = [];
let itemId = null;

try {
  // A. Mã hàng thử trong danh mục garage.
  const item = await api('POST', 'items-garage', {
    itemCode: ITEM,
    itemName: `Smoke kho hóa đơn ${tag}`,
    unit: 'Cái',
    itemType: 'PT',
  });
  itemId = item.d?.id ?? null;
  check('A1 tạo mã hàng', item.ok && itemId, brief(item));

  // B. Hóa đơn mua hai dòng. Mã trên dòng hóa đơn là mã phân loại do phân hệ hóa đơn gán, nên chưa dòng nào tự ghép.
  const purchase = await createInvoice('IN', 'IN', [
    line(`Smoke hàng nhập ${tag}`, 5, 100000),
    line(ALIAS_NAME, 3, 50000),
  ]);
  if (purchase.id) invoiceIds.push(purchase.id);
  check('B1 tạo hóa đơn mua', purchase.r.ok && purchase.id, brief(purchase.r));
  const scan1 = await rescan();
  const before = await linksOf(purchase.invoiceNo);
  check(
    'B2 quét lại: hai dòng vẫn chờ ghép, kho hóa đơn chưa đổi',
    scan1.ok &&
      before.length === 2 &&
      before.every((l) => l.status === 'PENDING') &&
      (await invoiceStock()) === 0,
    `${brief(scan1)} ${JSON.stringify(before.map((l) => l.status))}`,
  );
  const first = before.find((l) => l.lineNo === 1);
  const named = before.find((l) => l.lineNo === 2);

  // C. Ghép tay: vào sổ ngay và nhớ tên.
  const badCode = first
    ? await api('PATCH', `${LEDGER}/links/${first.id}`, {
        itemCode: `KHONGCO-${tag}`,
      })
    : null;
  check(
    'C1 ghép với mã không có trong danh mục -> 400',
    badCode?.status === 400,
    badCode ? brief(badCode) : '',
  );
  const manual1 = first
    ? await api('PATCH', `${LEDGER}/links/${first.id}`, {
        itemCode: ITEM.toLowerCase(),
      })
    : null;
  check(
    'C2 ghép tay dòng 1: ghi sổ, kho hóa đơn = 5, kho thật không đổi',
    manual1?.ok && (await invoiceStock()) === 5 && (await realStock()) === 0,
    `${manual1 ? brief(manual1) : ''} ${await invoiceStock()} / ${await realStock()}`,
  );
  const pendingList = await api(
    'GET',
    `${LEDGER}/links?status=PENDING&search=${encodeURIComponent(purchase.invoiceNo)}`,
  );
  check(
    'C3 danh sách chờ ghép (hóa đơn garage) còn dòng 2, đếm 1 dòng đã ghi sổ',
    pendingList.d?.items?.length === 1 &&
      pendingList.d.items[0].id === named?.id &&
      pendingList.d.extraData?.statusCounts?.POSTED === 1,
    brief(pendingList),
  );
  const manual2 = named
    ? await api('PATCH', `${LEDGER}/links/${named.id}`, { itemCode: ITEM })
    : null;
  const afterManual = (await linksOf(purchase.invoiceNo)).find(
    (l) => l.id === named?.id,
  );
  check(
    'C4 ghép tay dòng 2: POSTED, MANUAL, mã theo danh mục, kho hóa đơn = 8',
    manual2?.ok &&
      afterManual?.status === 'POSTED' &&
      afterManual.matchedBy === 'MANUAL' &&
      afterManual.itemCode === ITEM &&
      (await invoiceStock()) === 8,
    `${JSON.stringify(afterManual)} tồn ${await invoiceStock()}`,
  );
  const again = await rescan();
  check(
    'C5 quét lại không ghi trùng',
    again.ok && (await invoiceStock()) === 8,
    `${brief(again)} tồn ${await invoiceStock()}`,
  );

  // D. Hóa đơn bán: dòng trùng tên đã học tự ghép và ghi giảm; dòng bán vượt tồn bị đánh dấu thiếu.
  const sale = await createInvoice('OUT', 'OUT', [
    line(ALIAS_NAME.toUpperCase(), 2, 90000),
    line(`Smoke bán vượt tồn ${tag}`, 100, 90000),
  ]);
  if (sale.id) invoiceIds.push(sale.id);
  check('D1 tạo hóa đơn bán', sale.r.ok && sale.id, brief(sale.r));
  const scan2 = await rescan();
  const saleLinks = await linksOf(sale.invoiceNo);
  const byAlias = saleLinks.find((l) => l.lineNo === 1);
  const over = saleLinks.find((l) => l.lineNo === 2);
  check(
    'D2 dòng trùng tên đã học tự ghép và ghi giảm, kho hóa đơn = 6',
    byAlias?.status === 'POSTED' &&
      byAlias.itemCode === ITEM &&
      byAlias.matchedBy === 'AUTO' &&
      (await invoiceStock()) === 6,
    `${brief(scan2)} ${JSON.stringify(byAlias)}`,
  );
  const shortRes = over
    ? await api('PATCH', `${LEDGER}/links/${over.id}`, { itemCode: ITEM })
    : null;
  const overAfter = (await linksOf(sale.invoiceNo)).find(
    (l) => l.id === over?.id,
  );
  check(
    'D3 dòng bán vượt tồn ở SHORT kèm lý do, không báo lỗi',
    shortRes?.ok && overAfter?.status === 'SHORT' && Boolean(overAfter.note),
    `${shortRes ? brief(shortRes) : ''} ${JSON.stringify(overAfter)}`,
  );
  check(
    'D4 kho hóa đơn vẫn 6, kho thật vẫn 0',
    (await invoiceStock()) === 6 && (await realStock()) === 0,
    `${await invoiceStock()} / ${await realStock()}`,
  );

  // E. Danh mục xuất hóa đơn và thẻ kho hóa đơn.
  const balances = await api(
    'GET',
    `${LEDGER}/balances?search=${encodeURIComponent(ITEM)}&pageSize=20`,
  );
  const row = balances.d?.items?.find((i) => i.itemCode === ITEM);
  check(
    'E1 danh mục xuất hóa đơn: tồn hóa đơn 6, kèm tồn thật 0',
    Number(row?.qtyOnHand) === 6 && row?.realQtyOnHand === 0,
    brief(balances),
  );
  const card = await api(
    'GET',
    `${LEDGER}/transactions?itemCode=${encodeURIComponent(ITEM)}&pageSize=20`,
  );
  const numbers = (card.d?.items ?? []).map((t) => t.documentNo);
  check(
    'E2 thẻ kho hóa đơn có 3 dòng, số chứng từ là số hóa đơn',
    card.d?.items?.length === 3 &&
      numbers.includes(purchase.invoiceNo) &&
      numbers.includes(sale.invoiceNo),
    brief(card),
  );
  const stats = await api('GET', `${LEDGER}/stats`);
  check(
    'E3 stats trả tổng số mã',
    stats.ok && stats.d?.total >= 1,
    brief(stats),
  );

  // F. Bỏ qua dòng thiếu; bỏ ghép dòng đã ghi sổ thì sổ đảo.
  const ignore = over
    ? await api('PATCH', `${LEDGER}/links/${over.id}`, { ignored: true })
    : null;
  const ignored = (await linksOf(sale.invoiceNo)).find(
    (l) => l.id === over?.id,
  );
  check(
    'F1 bỏ qua dòng bán vượt tồn',
    ignore?.ok && ignored?.status === 'IGNORED' && !ignored.itemCode,
    JSON.stringify(ignored),
  );
  const unmatch = byAlias
    ? await api('PATCH', `${LEDGER}/links/${byAlias.id}`, { ignored: false })
    : null;
  check(
    'F2 đưa dòng đã ghi sổ về chờ ghép: sổ đảo, kho hóa đơn về 8',
    unmatch?.ok && (await invoiceStock()) === 8,
    `${unmatch ? brief(unmatch) : ''} tồn ${await invoiceStock()}`,
  );
  const both = byAlias
    ? await api('PATCH', `${LEDGER}/links/${byAlias.id}`, {
        itemCode: ITEM,
        ignored: true,
      })
    : null;
  check(
    'F3 gửi cả mã và ignored -> 400',
    both?.status === 400,
    both ? brief(both) : '',
  );

  const scan3 = await rescan();
  const rematched = (await linksOf(sale.invoiceNo)).find(
    (l) => l.id === byAlias?.id,
  );
  check(
    'F4 dòng đã đưa về chờ ghép: quét lại thì tự ghép và ghi sổ lại, kho hóa đơn = 6',
    scan3.ok &&
      rematched?.status === 'POSTED' &&
      rematched.matchedBy === 'AUTO' &&
      (await invoiceStock()) === 6,
    `${brief(scan3)} ${JSON.stringify(rematched)} tồn ${await invoiceStock()}`,
  );

  // H. Sửa tay hóa đơn mua sau khi đã ghi sổ: dòng bị tạo lại với id mới.
  const sameLines = [
    line(`Smoke hàng nhập ${tag}`, 5, 100000),
    line(ALIAS_NAME, 3, 50000),
  ];
  const edit1 = await api('PATCH', `invoices/${purchase.id}`, {
    items: sameLines,
  });
  await rescan();
  const afterEdit1 = await linksOf(purchase.invoiceNo);
  const recreated = afterEdit1.every(
    (l) => l.id !== first?.id && l.id !== named?.id,
  );
  check(
    'H1 sửa hóa đơn giữ nguyên dòng: liên kết theo sang dòng mới, kho hóa đơn vẫn 6',
    edit1.ok &&
      afterEdit1.length === 2 &&
      afterEdit1.every((l) => l.status === 'POSTED') &&
      (await invoiceStock()) === 6,
    `${brief(edit1)} dòng tạo lại: ${recreated} ${JSON.stringify(afterEdit1.map((l) => [l.status, l.qty]))} tồn ${await invoiceStock()}`,
  );
  const edit2 = await api('PATCH', `invoices/${purchase.id}`, {
    items: [line(`Smoke hàng nhập ${tag}`, 4, 100000), sameLines[1]],
  });
  await rescan();
  const afterEdit2 = await linksOf(purchase.invoiceNo);
  check(
    'H2 sửa số lượng dòng 1 từ 5 xuống 4: sổ đảo rồi ghi lại, kho hóa đơn = 5',
    edit2.ok &&
      afterEdit2.length === 2 &&
      afterEdit2.every((l) => l.status === 'POSTED') &&
      (await invoiceStock()) === 5,
    `${brief(edit2)} ${JSON.stringify(afterEdit2.map((l) => [l.status, l.qty]))} tồn ${await invoiceStock()}`,
  );
  const dropSale = byAlias
    ? await api('PATCH', `${LEDGER}/links/${byAlias.id}`, { ignored: true })
    : null;
  check(
    'H3 bỏ qua dòng bán đã ghi sổ: kho hóa đơn = 7',
    dropSale?.ok && (await invoiceStock()) === 7,
    `${dropSale ? brief(dropSale) : ''} tồn ${await invoiceStock()}`,
  );

  // G. Hóa đơn mua bị xóa: quét lại thì sổ đảo.
  const del = await api('DELETE', `invoices/${purchase.id}`);
  await rescan();
  check(
    'G1 xóa hóa đơn mua rồi quét lại: kho hóa đơn về 0',
    del.ok && (await invoiceStock()) === 0,
    `${brief(del)} tồn ${await invoiceStock()}`,
  );
} finally {
  for (const id of invoiceIds) await api('DELETE', `invoices/${id}`);
  await rescan();
  check(
    'Z1 sau dọn: kho hóa đơn của mã thử = 0',
    (await invoiceStock()) === 0,
    String(await invoiceStock()),
  );
  if (itemId) await api('DELETE', `items-garage/${itemId}`);
  await db.end();
}

const failed = results.filter((x) => !x).length;
console.log(`TOTAL ${results.length}, FAILED ${failed}`);
process.exit(failed ? 1 : 0);
