// Smoke nhiều kho và điều chuyển Garage (KINDU-6243): tạo kho xưởng và kho hàng lỗi, nhập kho, chuyển trong
// chi nhánh, xuất tự lấy kho xưởng trước, gửi và nhận sang chi nhánh khác kèm bút toán, hủy trả hàng về.
// CÓ GHI DB, chỉ DB dev/demo. Env: E2E_PASSWORD, GARAGE_STOCK_SMOKE_WRITE=1, SMOKE_DATABASE_URL (chỉ đọc),
// E2E_API_URL, E2E_ADMIN_EMAIL (mặc định ai-test-admin), SMOKE_EXPECT_DB (mặc định erp_demo).
// Còn lại sau smoke: phiếu thử (đã hủy), dòng sổ kho của mã thử, mã hàng và hai kho thử (xóa mềm).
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
const ITEM = `SMKWH-${tag}`;
const NAME = `Smoke nhiều kho ${tag}`;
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
      'Idempotency-Key': `smoke-warehouses-${tag}-${++keySeq}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => null);
  return { status: r.status, ok: r.ok, data, d: data?.data ?? data };
}
const brief = (r) => `${r.status} ${JSON.stringify(r.data)?.slice(0, 260)}`;

const TRANSFERS = 'inventory-movements-garage-transfers';
const RECEIPTS = 'inventory-movements-garage-receipts';
const ISSUES = 'inventory-movements-garage-issues';
const LEDGER = 'inventory-movements-garage-ledger';
/** Số lượng mã thử theo id kho, đọc qua API phân bổ. */
const spread = async () =>
  Object.fromEntries(
    (
      (await api('GET', `${LEDGER}/item-warehouses?itemCode=${ITEM}`)).d
        ?.items ?? []
    ).map((row) => [row.warehouseId, row.qtyOnHand]),
  );
const same = (actual, expected) =>
  Object.keys(actual).length === Object.keys(expected).length &&
  Object.entries(expected).every(([key, qty]) => actual[key] === qty);
const branchQty = async (branchId) =>
  Number(
    (
      await q(
        `SELECT COALESCE(SUM(qty_on_hand), 0) AS qty FROM garage_stock_balances
          WHERE ledger_scope = 'GARAGE' AND item_code = $1 AND branch_id = $2`,
        [ITEM, branchId],
      )
    )[0].qty,
  );
const journalOf = (id) =>
  q(
    `SELECT e.id, l.branch_id, l.invoice_flag AS flag, a.account_code AS code,
            l.debit::float AS debit, l.credit::float AS credit
       FROM journal_entries_finance e
       JOIN journal_entry_lines_finance l ON l.entry_id = e.id
       LEFT JOIN chart_of_accounts_management a ON a.id = l.account_id
      WHERE e.source_type = 'STOCK_TRANSFER' AND e.source_id = $1
        AND NOT e.is_deleted AND e.status IN ('PENDING', 'POSTED')`,
    [id],
  );
const syncJournal = (id) =>
  api('POST', 'posting-flow-finance/sync', {
    scope: 'STOCK',
    dateFrom: today,
    dateTo: today,
    ids: [id],
  });

const cancels = [];
const warehouseIds = [];
let itemId = null;
let groupId = null;
try {
  // A. Danh mục kho.
  const home = (await api('GET', 'branches/garage-default')).d;
  const from = home?.branchId ?? home?.id;
  const all = (await api('GET', 'warehouses-garage?pageSize=100')).d?.items ?? [];
  const find = (branchId, purpose) =>
    all.find((w) => w.branchId === branchId && w.purpose === purpose);
  const main = find(from, 'MAIN');
  const transit = find(from, 'TRANSIT');
  const otherMain = all.find(
    (w) => w.branchId !== from && w.purpose === 'MAIN' && w.isDefault,
  );
  const to = otherMain?.branchId;
  check(
    'A1 mỗi chi nhánh có sẵn kho chính và kho đang chuyển',
    main && transit && otherMain,
    JSON.stringify(all).slice(0, 300),
  );
  const makeWarehouse = async (code, name, purpose) => {
    const r = await api('POST', 'warehouses-garage', {
      branchId: from,
      code: `${code}${tag}`,
      name: `${name} ${tag}`,
      purpose,
    });
    if (r.d?.id) warehouseIds.push(r.d.id);
    return r;
  };
  const shop = await makeWarehouse('SX', 'Smoke kho xưởng', 'WORKSHOP');
  const defect = await makeWarehouse('SL', 'Smoke kho lỗi', 'DEFECT');
  const badTransit = await api('POST', 'warehouses-garage', {
    branchId: from,
    code: `SD${tag}`,
    name: 'Không được tạo',
    purpose: 'TRANSIT',
  });
  check(
    'A2 tạo kho xưởng, kho hàng lỗi; không tự tạo được kho đang chuyển',
    shop.ok && defect.ok && badTransit.status === 400,
    `${brief(shop)} | ${brief(defect)} | ${brief(badTransit)}`,
  );
  const [M, S, D] = [main.id, shop.d?.id, defect.d?.id];

  const accounts = Object.fromEntries(
    (
      await q(
        `SELECT account_code, id FROM chart_of_accounts_management
          WHERE NOT is_deleted AND is_active AND account_code IN ('1561', '156', '632')`,
      )
    ).map((a) => [a.account_code, a.id]),
  );
  const group = await api('POST', 'items-garage/groups', {
    groupCode: `SMKWH${tag}`,
    groupName: `Nhóm smoke nhiều kho ${tag}`,
    inventoryAccountId: accounts['1561'] ?? accounts['156'],
    cogsAccountId: accounts['632'],
  });
  groupId = group.d?.id ?? null;
  const item = await api('POST', 'items-garage', {
    itemGroup: `SMKWH${tag}`,
    itemCode: ITEM,
    itemName: NAME,
    unit: 'Cái',
    itemType: 'PT',
  });
  itemId = item.d?.id ?? null;
  const line = (qty, unitCost) => ({
    itemCode: ITEM,
    itemName: NAME,
    unit: 'Cái',
    qty,
    ...(unitCost && { unitCost }),
  });
  const receipt = await api('POST', RECEIPTS, {
    voucherDate: today,
    branchId: from,
    remarks: `smoke garage-warehouses ${tag}`,
    lines: [line(10, 50000)],
  });
  if (receipt.d?.id) cancels.unshift([RECEIPTS, receipt.d.id]);
  const posted = await api('POST', `${RECEIPTS}/${receipt.d?.id}/post`, {});
  check(
    'A3 phiếu nhập không chọn kho thì vào kho chính',
    posted.ok && same(await spread(), { [M]: 10 }),
    `${brief(receipt)} | ${brief(posted)} ${JSON.stringify(await spread())}`,
  );

  // B. Điều chuyển trong chi nhánh.
  const transfer = async (body) => {
    const r = await api('POST', TRANSFERS, {
      voucherDate: today,
      branchId: from,
      remarks: `smoke garage-warehouses ${tag}`,
      ...body,
    });
    if (r.d?.id) cancels.unshift([TRANSFERS, r.d.id]);
    return r;
  };
  const inner = await transfer({
    fromWarehouseId: M,
    toWarehouseId: S,
    lines: [line(4)],
  });
  const sendInner = await api('POST', `${TRANSFERS}/${inner.d?.id}/send`, {});
  const postInner = await api('POST', `${TRANSFERS}/${inner.d?.id}/post`, {});
  check(
    'B1 chuyển 4 sang kho xưởng: đổi số lượng hai kho, tồn chi nhánh giữ nguyên, không có bước gửi',
    sendInner.status === 400 &&
      postInner.ok &&
      same(await spread(), { [M]: 6, [S]: 4 }) &&
      (await branchQty(from)) === 10 &&
      Number(postInner.d?.totalAmount) === 200000,
    `${brief(inner)} | ${brief(sendInner)} | ${brief(postInner)} ${JSON.stringify(await spread())}`,
  );
  await syncJournal(inner.d?.id);
  check(
    'B2 chuyển trong chi nhánh không có bút toán',
    (await journalOf(inner.d?.id)).length === 0,
  );
  const tooMany = await transfer({
    fromWarehouseId: S,
    toWarehouseId: D,
    lines: [line(5)],
  });
  const postTooMany = await api(
    'POST',
    `${TRANSFERS}/${tooMany.d?.id}/post`,
    {},
  );
  const sameWarehouse = await transfer({
    fromWarehouseId: S,
    toWarehouseId: S,
    lines: [line(1)],
  });
  check(
    'B3 vượt tồn của kho gửi hoặc hai kho trùng nhau -> 400, kho không đổi',
    postTooMany.status === 400 &&
      sameWarehouse.status === 400 &&
      same(await spread(), { [M]: 6, [S]: 4 }),
    `${brief(postTooMany)} | ${brief(sameWarehouse)}`,
  );
  const toDefect = await transfer({
    fromWarehouseId: M,
    toWarehouseId: D,
    lines: [line(2)],
  });
  await api('POST', `${TRANSFERS}/${toDefect.d?.id}/post`, {});
  const issue = await api('POST', ISSUES, {
    voucherDate: today,
    branchId: from,
    remarks: `smoke garage-warehouses ${tag}`,
    lines: [line(5)],
  });
  if (issue.d?.id) cancels.unshift([ISSUES, issue.d.id]);
  const postIssue = await api('POST', `${ISSUES}/${issue.d?.id}/post`, {});
  check(
    'B4 xuất 5 không chọn kho: lấy hết 4 ở kho xưởng rồi 1 ở kho chính, kho hàng lỗi không bị lấy',
    postIssue.ok && same(await spread(), { [M]: 3, [D]: 2 }),
    `${brief(issue)} | ${brief(postIssue)} ${JSON.stringify(await spread())}`,
  );

  // C. Điều chuyển khác chi nhánh.
  const outer = await transfer({
    toBranchId: to,
    fromWarehouseId: M,
    toWarehouseId: otherMain.id,
    lines: [line(3)],
  });
  const outerId = outer.d?.id;
  const early = await api('POST', `${TRANSFERS}/${outerId}/post`, {});
  const sent = await api('POST', `${TRANSFERS}/${outerId}/send`, {});
  check(
    'C1 gửi: hàng sang kho đang chuyển của bên gửi, bên nhận chưa có; chưa gửi thì không nhận được',
    early.status === 400 &&
      sent.ok &&
      sent.d?.status === 'SENT' &&
      sent.d?.crossBranch === true &&
      same(await spread(), { [D]: 2, [transit.id]: 3 }) &&
      (await branchQty(to)) === 0,
    `${brief(outer)} | ${brief(early)} | ${brief(sent)} ${JSON.stringify(await spread())}`,
  );
  await syncJournal(outerId);
  check('C2 mới gửi chưa có bút toán', (await journalOf(outerId)).length === 0);
  const received = await api('POST', `${TRANSFERS}/${outerId}/post`, {});
  check(
    'C3 nhận: hàng vào kho chính bên nhận, bên gửi hết hàng đang chuyển',
    received.ok &&
      received.d?.status === 'POSTED' &&
      Boolean(received.d?.receivedAt) &&
      same(await spread(), { [D]: 2, [otherMain.id]: 3 }) &&
      (await branchQty(to)) === 3 &&
      (await branchQty(from)) === 2,
    `${brief(received)} ${JSON.stringify(await spread())}`,
  );
  await syncJournal(outerId);
  const journal = await journalOf(outerId);
  const sum = (rows, key) => rows.reduce((acc, row) => acc + row[key], 0);
  const stock = journal.filter((row) => /^15/.test(row.code ?? ''));
  const balanced = [from, to].every((branchId) => {
    const rows = journal.filter((row) => row.branch_id === branchId);
    return (
      rows.length > 0 &&
      Math.abs(sum(rows, 'debit') - sum(rows, 'credit')) < 0.01
    );
  });
  check(
    'C4 bút toán: Nợ hàng tồn bên nhận 150.000, Có hàng tồn bên gửi 150.000, mỗi chi nhánh tự cân',
    balanced &&
      stock.some((row) => row.branch_id === to && row.debit === 150000) &&
      stock.some((row) => row.branch_id === from && row.credit === 150000),
    JSON.stringify(journal),
  );

  // D. Tồn và thẻ kho theo kho.
  const balanceOf = async (warehouseId) =>
    (
      await api(
        'GET',
        `${LEDGER}/balances?search=${ITEM}${warehouseId ? `&warehouseId=${warehouseId}` : ''}`,
      )
    ).d?.items?.[0];
  const total = await balanceOf();
  const inDefect = await balanceOf(D);
  check(
    'D1 tồn chung 5 (nhập 10, xuất 5, không tính điều chuyển); lọc kho hàng lỗi còn 2, giá trị 100.000',
    total?.qtyOnHand === 5 &&
      total?.qtyReceived === 10 &&
      total?.qtyIssued === 5 &&
      inDefect?.qtyOnHand === 2 &&
      inDefect?.inventoryValue === 100000,
    `${JSON.stringify(total)} | ${JSON.stringify(inDefect)}`,
  );
  const card = async (extra = '') =>
    (await api('GET', `${LEDGER}/transactions?itemCode=${ITEM}${extra}`)).d
      ?.items ?? [];
  const whole = await card();
  const shopCard = await card(`&warehouseId=${S}`);
  check(
    'D2 thẻ kho chung ẩn chuyển trong chi nhánh, thẻ của kho xưởng có dòng chuyển đến; số phiếu hiện đủ',
    whole.every((row) => row.transactionType !== 'TRANSFER') &&
      whole.every((row) => row.documentNo) &&
      shopCard.some((row) => row.transactionType === 'TRANSFER') &&
      shopCard[0]?.balanceQty === 0,
    `${JSON.stringify(whole).slice(0, 400)} | ${JSON.stringify(shopCard).slice(0, 300)}`,
  );
  const union = await api(
    'GET',
    `inventory-movements-garage-vouchers?type=TRANSFER&search=${received.d?.voucherNo}`,
  );
  check(
    'D3 danh sách chứng từ kho có phiếu điều chuyển kèm tuyến chuyển',
    union.d?.items?.length === 1 &&
      /→/.test(union.d.items[0].partnerName ?? ''),
    brief(union),
  );
  const offWithStock = await api('PATCH', `warehouses-garage/${D}`, {
    isActive: false,
  });
  check(
    'D4 kho còn hàng không ngừng dùng được',
    offWithStock.status >= 400 && offWithStock.status < 500,
    brief(offWithStock),
  );

  const optionsOf = async (warehouseId) =>
    (
      await api(
        'GET',
        `${LEDGER}/column-options?column=qtyOnHand&pageSize=200&warehouseId=${warehouseId}&filters=${encodeURIComponent(JSON.stringify({ itemCode: [ITEM] }))}`,
      )
    ).data?.items?.map((row) => row.value);
  check(
    'D5 gợi ý lọc số tồn theo đúng kho đang xem',
    same(await optionsOf(D), ['2']) && same(await optionsOf(S), ['0']),
    `${JSON.stringify(await optionsOf(D))} ${JSON.stringify(await optionsOf(S))}`,
  );

  // E. Hủy phiếu đã nhận: hàng về kho gửi, bút toán mất hiệu lực.
  const used = await api('POST', ISSUES, {
    voucherDate: today,
    branchId: to,
    remarks: `smoke garage-warehouses ${tag}`,
    lines: [line(1)],
  });
  if (used.d?.id) cancels.unshift([ISSUES, used.d.id]);
  const postUsed = await api('POST', `${ISSUES}/${used.d?.id}/post`, {});
  const blocked = await api('POST', `${TRANSFERS}/${outerId}/cancel`, {});
  check(
    'E0 bên nhận đã xuất hàng thì không hủy được phiếu nhận, tồn giữ nguyên',
    postUsed.ok &&
      blocked.status === 409 &&
      same(await spread(), { [D]: 2, [otherMain.id]: 2 }),
    `${brief(postUsed)} | ${brief(blocked)} ${JSON.stringify(await spread())}`,
  );
  await api('POST', `${ISSUES}/${used.d?.id}/cancel`, { note: 'smoke' });
  const undo = await api('POST', `${TRANSFERS}/${outerId}/cancel`, {
    note: 'smoke',
  });
  await syncJournal(outerId);
  const left = await journalOf(outerId);
  check(
    'E1 hủy phiếu đã nhận: hàng về kho chính bên gửi, không còn bút toán hiệu lực',
    undo.ok && same(await spread(), { [M]: 3, [D]: 2 }) && left.length === 0,
    `${brief(undo)} ${JSON.stringify(await spread())} ${JSON.stringify(left).slice(0, 300)}`,
  );
  // Kho xưởng đã hết hàng nên xóa được; hủy phiếu xuất từng lấy ở đó thì hàng về kho chính.
  const closeShop = await api('DELETE', `warehouses-garage/${S}`);
  if (closeShop.ok) warehouseIds.splice(warehouseIds.indexOf(S), 1);
  const undoIssue = await api('POST', `${ISSUES}/${issue.d?.id}/cancel`, {
    note: 'smoke',
  });
  check(
    'E2 hủy phiếu xuất lấy từ kho đã xóa: hàng về kho chính, tồn kho khớp tồn chi nhánh',
    closeShop.ok &&
      undoIssue.ok &&
      same(await spread(), { [M]: 8, [D]: 2 }) &&
      (await branchQty(from)) === 10,
    `${brief(closeShop)} | ${brief(undoIssue)} ${JSON.stringify(await spread())}`,
  );
} catch (error) {
  check('chạy hết kịch bản', false, error.stack);
} finally {
  for (const [path, id] of cancels) {
    const status = (await api('GET', `${path}/${id}`)).d?.status;
    if (status === 'POSTED' || status === 'SENT')
      await api('POST', `${path}/${id}/cancel`, { note: 'dọn smoke' });
  }
  const rest = await spread();
  check(
    'Z1 dọn xong: mã thử không còn tồn ở kho nào',
    Object.keys(rest).length === 0,
    JSON.stringify(rest),
  );
  const removed = [];
  for (const id of warehouseIds)
    removed.push((await api('DELETE', `warehouses-garage/${id}`)).ok);
  if (itemId) await api('DELETE', `items-garage/${itemId}`);
  if (groupId) await api('DELETE', `items-garage/groups/${groupId}`);
  check(
    'Z2 xóa được kho thử còn lại sau khi hết hàng',
    removed.length > 0 && removed.every(Boolean),
    JSON.stringify(removed),
  );
  await db.end();
}
const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} PASS`);
process.exit(failed ? 1 : 0);
