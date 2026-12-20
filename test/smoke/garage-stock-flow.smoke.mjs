// Smoke Chặng A `garage-stock-flow`: phiếu dịch vụ sang Đang sửa sinh phiếu xuất kho và bút toán giá vốn.
// CÓ GHI DB, chỉ DB dev/demo. API phải chạy với `GARAGE_CASE_STOCK_ISSUE_FROM` đã đặt (ngày <= hôm nay).
// Env: E2E_PASSWORD (bắt buộc), GARAGE_STOCK_SMOKE_WRITE=1 (bắt buộc), SMOKE_DATABASE_URL (bắt buộc, DB của đúng
// API đang chạy; chỉ đọc sổ bút toán), E2E_API_URL, E2E_ADMIN_EMAIL (mặc định ai-test-admin),
// SMOKE_EXPECT_DB (mặc định erp_demo).
// Dọn cuối bài: xóa mềm phiếu dịch vụ, khách thử, mã hàng, nhóm hàng; hủy phiếu nhập (tồn về 0).
// Còn lại sau smoke: phiếu xuất và phiếu nhập ở trạng thái Đã hủy, bút toán kho bị từ chối (sổ chỉ ghi thêm).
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
const ITEM = `SMKST-${tag}`;
const GROUP = `SMKG${tag}`;
const PHONE = `09${tag}`;
const today = new Date().toLocaleDateString('sv-SE', {
  timeZone: 'Asia/Ho_Chi_Minh',
});
const results = [];
const check = (name, ok, detail = '') => {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` :: ${detail}`}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
      'Idempotency-Key': `smoke-stock-${tag}-${++keySeq}`,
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
const brief = (r) => `${r.status} ${JSON.stringify(r.data)?.slice(0, 220)}`;

const ISSUES = 'inventory-movements-garage-issues';
const RECEIPTS = 'inventory-movements-garage-receipts';
const onHand = async (code) =>
  Number(
    (
      await q(
        `SELECT COALESCE(SUM(qty_on_hand), 0) AS qty FROM garage_stock_balances
         WHERE ledger_scope = 'GARAGE' AND item_code = $1`,
        [code],
      )
    )[0].qty,
  );
const journalOf = (sourceId, sourceType = 'STOCK_ISSUE') =>
  q(
    `SELECT e.id, e.status, e.is_stale, e.warnings, e.total_amount,
            COALESCE(SUM(l.debit), 0) AS debit, COALESCE(SUM(l.credit), 0) AS credit,
            COUNT(l.id) AS lines,
            ARRAY_AGG(DISTINCT a.account_code) AS accounts
       FROM journal_entries_finance e
       LEFT JOIN journal_entry_lines_finance l ON l.entry_id = e.id
       LEFT JOIN chart_of_accounts_management a ON a.id = l.account_id
      WHERE e.source_type = $2 AND e.source_id = $1 AND NOT e.is_deleted
      GROUP BY e.id ORDER BY e.created_at`,
    [sourceId, sourceType],
  );
/** Bút toán kho dựng sau commit, không chặn request: chờ tới khi điều kiện đúng hoặc hết 10 giây. */
async function waitJournal(sourceId, done, sourceType) {
  let rows = [];
  for (let i = 0; i < 20; i++) {
    rows = await journalOf(sourceId, sourceType);
    if (done(rows)) break;
    await sleep(500);
  }
  return rows;
}

const caseIds = [];
const customerIds = new Set();
let itemId = null;
let groupId = null;
let receiptId = null;

async function createCase(label, productCode, quantity) {
  const r = await api('POST', 'cases-garage', {
    licensePlate: `SMS-${tag.slice(-5)}${label}`,
    customerName: 'Smoke kho',
    customerPhone: PHONE,
    services: [
      {
        productTypeCode: 'PT',
        productCode,
        productName: `Smoke phụ tùng ${label}`,
        quantity,
        unitPrice: 150000,
        taxRate: 10,
      },
      {
        productTypeCode: 'DV',
        productName: 'Công thay',
        quantity: 1,
        unitPrice: 100000,
        taxRate: 10,
      },
    ],
  });
  if (r.d?.id) caseIds.push(r.d.id);
  if (r.d?.customerId) customerIds.add(r.d.customerId);
  return r;
}
const stockIssueOf = async (caseId) =>
  (await api('GET', `cases-garage/${caseId}`)).d?.stockIssue ?? null;
const start = (caseId) =>
  api('PATCH', `cases-garage/${caseId}/status`, { status: 'IN_PROGRESS' });

try {
  // A. Chuẩn bị: nhóm hàng có tài khoản kho và giá vốn, mã hàng, nhập tồn 5.
  const accounts = await q(
    `SELECT account_code, id FROM chart_of_accounts_management
      WHERE NOT is_deleted AND is_active AND account_code IN ('1561', '156', '632')`,
  );
  const acc = Object.fromEntries(accounts.map((a) => [a.account_code, a.id]));
  const inventoryAccountId = acc['1561'] ?? acc['156'] ?? null;
  const cogsAccountId = acc['632'] ?? null;
  const hasAccounts = Boolean(inventoryAccountId && cogsAccountId);
  if (hasAccounts) {
    const group = await api('POST', 'items-garage/groups', {
      groupCode: GROUP,
      groupName: `Smoke nhóm ${tag}`,
      inventoryAccountId,
      cogsAccountId,
    });
    groupId = group.d?.id ?? null;
    check('A1 tạo nhóm hàng có tài khoản', group.ok && groupId, brief(group));
  } else {
    console.log('INFO A1 thiếu tài khoản 156/632: bỏ kiểm tài khoản bút toán');
  }
  const item = await api('POST', 'items-garage', {
    itemCode: ITEM,
    itemName: `Smoke phụ tùng ${tag}`,
    unit: 'Cái',
    itemType: 'PT',
    ...(groupId ? { itemGroup: GROUP } : {}),
  });
  itemId = item.d?.id ?? null;
  check('A2 tạo mã hàng', item.ok && itemId, brief(item));

  const receipt = await api('POST', RECEIPTS, {
    voucherDate: today,
    partnerName: 'Smoke NCC',
    remarks: `smoke garage-stock-flow ${tag}`,
    lines: [
      {
        itemCode: ITEM,
        itemName: 'Smoke phụ tùng',
        unit: 'Cái',
        qty: 5,
        unitCost: 100000,
      },
    ],
  });
  receiptId = receipt.d?.id ?? null;
  const posted = receiptId
    ? await api('POST', `${RECEIPTS}/${receiptId}/post`)
    : receipt;
  check('A3 nhập tồn 5 và ghi sổ', posted.ok, brief(posted));
  check(
    'A4 tồn kho = 5',
    (await onHand(ITEM)) === 5,
    String(await onHand(ITEM)),
  );

  const ledger = await q(
    `SELECT t.invoice_flag, b.code FROM garage_stock_transactions t
       LEFT JOIN branches_management b ON b.id = t.branch_id
      WHERE t.item_code = $1`,
    [ITEM],
  );
  const defaultCode = process.env.GARAGE_DEFAULT_BRANCH_CODE ?? 'PQ';
  check(
    'A5 nhập khác không chọn chi nhánh: sổ kho ở chi nhánh mặc định, ngăn không hóa đơn',
    ledger.length === 1 &&
      ledger[0].code === defaultCode &&
      Number(ledger[0].invoice_flag) === 0,
    JSON.stringify(ledger),
  );
  const receiptEntry = (
    await waitJournal(receiptId, (rows) => rows.length > 0, 'STOCK_RECEIPT')
  )[0];
  check(
    'A6 nhập khác sinh bút toán chờ duyệt đối ứng tài khoản tạm, Nợ = Có = 500.000',
    receiptEntry?.status === 'PENDING' &&
      Number(receiptEntry.debit) === 500000 &&
      Number(receiptEntry.credit) === 500000 &&
      receiptEntry.accounts.some((c) => String(c).startsWith('T000')),
    JSON.stringify(receiptEntry),
  );

  // B. Đủ tồn: phiếu sang Đang sửa sinh phiếu xuất đã ghi sổ.
  const caseA = await createCase('A', ITEM, 2);
  check('B1 tạo phiếu dịch vụ', caseA.ok && caseA.d?.id, brief(caseA));
  const idA = caseA.d?.id;
  check(
    'B2 phiếu Đã báo giá chưa có phiếu xuất',
    idA && (await stockIssueOf(idA)) === null,
  );
  const startA = await start(idA);
  check('B3 chuyển Đang sửa', startA.ok, brief(startA));
  const issueA = await stockIssueOf(idA);
  check(
    'B4 phiếu xuất đã ghi sổ, không có lý do chờ',
    issueA?.status === 'POSTED' && !issueA?.pendingReason,
    JSON.stringify(issueA),
  );
  check(
    'B5 tồn kho giảm còn 3',
    (await onHand(ITEM)) === 3,
    String(await onHand(ITEM)),
  );

  const detailA = issueA ? await api('GET', `${ISSUES}/${issueA.id}`) : null;
  check(
    'B6 chi tiết phiếu xuất có nguồn và dòng gộp theo mã',
    detailA?.d?.sourceType === 'GARAGE_CASE' &&
      detailA.d.sourceId === idA &&
      detailA.d.sourceCode === caseA.d?.caseCode &&
      detailA.d.lines?.length === 1 &&
      Number(detailA.d.lines[0].qty) === 2,
    detailA ? brief(detailA) : 'không có phiếu xuất',
  );
  const bySource = await api('GET', `${ISSUES}?sourceId=${idA}`);
  check(
    'B7 lọc theo nguồn chỉ ra một phiếu',
    bySource.d?.items?.length === 1,
    brief(bySource),
  );
  const patch = issueA
    ? await api('PATCH', `${ISSUES}/${issueA.id}`, { remarks: 'sửa tay' })
    : null;
  check(
    'B8 phiếu có nguồn không sửa tay được -> 400',
    patch?.status === 400,
    patch ? brief(patch) : '',
  );

  const manualCancel = issueA
    ? await api('POST', `${ISSUES}/${issueA.id}/cancel`, { note: 'hủy tay' })
    : null;
  check(
    'B9 phiếu có nguồn không hủy tay được -> 400, tồn vẫn 3',
    manualCancel?.status === 400 && (await onHand(ITEM)) === 3,
    manualCancel ? brief(manualCancel) : '',
  );

  // C. Bút toán giá vốn chờ duyệt từ phiếu xuất.
  const journal = issueA
    ? await waitJournal(issueA.id, (rows) => rows.length > 0)
    : [];
  const entry = journal[0];
  check(
    'C1 có đúng một bút toán nguồn STOCK_ISSUE',
    journal.length === 1,
    `${journal.length}`,
  );
  check(
    'C2 bút toán chờ duyệt, Nợ = Có = 200.000',
    entry?.status === 'PENDING' &&
      Number(entry.debit) === 200000 &&
      Number(entry.credit) === 200000,
    JSON.stringify(entry),
  );
  if (hasAccounts && groupId) {
    const codes = entry?.accounts ?? [];
    check(
      'C3 tài khoản thuộc nhánh 632 và 156',
      codes.some((c) => String(c).startsWith('632')) &&
        codes.some((c) => String(c).startsWith('156')),
      JSON.stringify(codes),
    );
    check(
      'C4 không có cảnh báo thiếu tài khoản',
      !JSON.stringify(entry?.warnings ?? []).includes('ITEM_ACCOUNT_MISSING'),
      JSON.stringify(entry?.warnings),
    );
  }

  // D. Thiếu tồn: phiếu dịch vụ vẫn đổi trạng thái, phiếu xuất ở nháp kèm lý do.
  const caseB = await createCase('B', ITEM, 10);
  const startB = await start(caseB.d?.id);
  check('D1 thiếu tồn vẫn chuyển Đang sửa', startB.ok, brief(startB));
  const issueB = await stockIssueOf(caseB.d?.id);
  check(
    'D2 phiếu xuất nháp, lý do INSUFFICIENT_STOCK kèm mã hàng',
    issueB?.status === 'DRAFT' &&
      issueB.pendingReason === 'INSUFFICIENT_STOCK' &&
      issueB.pendingItemCodes?.includes(ITEM),
    JSON.stringify(issueB),
  );
  check(
    'D3 tồn kho vẫn là 3',
    (await onHand(ITEM)) === 3,
    String(await onHand(ITEM)),
  );

  // E. Mã chưa có trong danh mục: không tự tạo mã, phiếu xuất ở nháp.
  const unknown = `SMKNA-${tag}`;
  const caseC = await createCase('C', unknown, 1);
  const startC = await start(caseC.d?.id);
  const issueC = await stockIssueOf(caseC.d?.id);
  check(
    'E1 mã lạ: phiếu xuất nháp, lý do ITEM_NOT_IN_CATALOG',
    startC.ok &&
      issueC?.status === 'DRAFT' &&
      issueC.pendingReason === 'ITEM_NOT_IN_CATALOG',
    `${startC.status} ${JSON.stringify(issueC)}`,
  );
  const created = await q(
    'SELECT COUNT(*)::int AS n FROM items_garage WHERE item_code = $1',
    [unknown],
  );
  check('E2 không tự tạo mã hàng', created[0].n === 0, String(created[0].n));

  // E'. Phiếu chờ thứ hai (cần 4, tồn 3) để kiểm ghi sổ lại ở mục G.
  const caseD = await createCase('D', ITEM, 4);
  await start(caseD.d?.id);
  const issueD = await stockIssueOf(caseD.d?.id);
  check(
    'E3 phiếu cần 4 khi tồn 3: nháp chờ',
    issueD?.status === 'DRAFT' && issueD.pendingReason === 'INSUFFICIENT_STOCK',
    JSON.stringify(issueD),
  );

  // E''. Sửa số lượng 2 -> 5 khi phiếu xuất đã ghi sổ: hoàn 2 rồi xuất 5 (tồn rời chỉ có 3).
  const linesA = (await api('GET', `cases-garage/${idA}`)).d ?? {};
  const partA = (linesA.services ?? linesA.lines ?? []).find(
    (line) => line.productCode === ITEM,
  );
  const edit = partA
    ? await api('PUT', `cases-garage/${idA}/services/${partA.id}`, {
        productTypeCode: 'PT',
        productCode: ITEM,
        productName: 'Smoke phụ tùng A',
        quantity: 5,
        unitPrice: 150000,
        taxRate: 10,
      })
    : null;
  check(
    'E4 sửa số lượng dòng phụ tùng',
    edit?.ok,
    edit ? brief(edit) : 'không thấy dòng',
  );
  const replaced = await stockIssueOf(idA);
  check(
    'E5 phiếu xuất mới đã ghi sổ 5, tồn về 0',
    replaced?.status === 'POSTED' &&
      replaced.id !== issueA?.id &&
      (await onHand(ITEM)) === 0,
    `${JSON.stringify(replaced)} tồn ${await onHand(ITEM)}`,
  );

  // F. Xóa phiếu dịch vụ: phiếu xuất bị hủy, kho hoàn, bút toán chờ duyệt bị từ chối.
  const delA = await api('DELETE', `cases-garage/${idA}`);
  check('F1 xóa phiếu dịch vụ', delA.ok, brief(delA));
  const afterDel = issueA ? await api('GET', `${ISSUES}/${issueA.id}`) : null;
  check(
    'F2 phiếu xuất chuyển Đã hủy',
    afterDel?.d?.status === 'CANCELLED',
    afterDel ? brief(afterDel) : '',
  );
  check(
    'F3 tồn kho hoàn về 5',
    (await onHand(ITEM)) === 5,
    String(await onHand(ITEM)),
  );
  const rejected = issueA
    ? await waitJournal(issueA.id, (rows) =>
        rows.every((r) => r.status !== 'PENDING'),
      )
    : [];
  check(
    'F4 bút toán chờ duyệt không còn ở PENDING',
    rejected.length === 1 && rejected[0].status !== 'PENDING',
    JSON.stringify(rejected.map((r) => r.status)),
  );

  // G. Phiếu nháp chờ được ghi sổ lại khi phiếu dịch vụ đổi trạng thái lúc đã đủ tồn (tồn 5, cần 4).
  const doneD = await api('PATCH', `cases-garage/${caseD.d?.id}/status`, {
    status: 'COMPLETED',
  });
  const retried = await stockIssueOf(caseD.d?.id);
  check(
    'G1 phiếu nháp chờ được ghi sổ lại trên chính phiếu đó, tồn còn 1',
    doneD.ok &&
      retried?.status === 'POSTED' &&
      retried.id === issueD?.id &&
      !retried.pendingReason &&
      (await onHand(ITEM)) === 1,
    `${doneD.status} ${JSON.stringify(retried)} tồn ${await onHand(ITEM)}`,
  );
  const revenue = (
    await waitJournal(caseD.d?.id, (rows) => rows.length > 0, 'SERVICE_CASE')
  )[0];
  check(
    'G2 hoàn thành không có hóa đơn bán: bút toán doanh thu chờ duyệt, Nợ = Có',
    revenue?.status === 'PENDING' &&
      Number(revenue.debit) > 0 &&
      Number(revenue.debit) === Number(revenue.credit),
    JSON.stringify(revenue),
  );
} finally {
  // Dọn: phiếu dịch vụ (kéo theo hủy phiếu xuất), phiếu nhập, mã hàng, nhóm hàng, khách thử.
  for (const id of caseIds) await api('DELETE', `cases-garage/${id}`);
  if (receiptId) {
    const cancel = await api('POST', `${RECEIPTS}/${receiptId}/cancel`, {
      note: 'dọn smoke',
    });
    check('Z1 hủy phiếu nhập thử', cancel.ok, brief(cancel));
    check(
      'Z2 tồn kho mã thử về 0',
      (await onHand(ITEM)) === 0,
      String(await onHand(ITEM)),
    );
  }
  if (itemId) await api('DELETE', `items-garage/${itemId}`);
  if (groupId) await api('DELETE', `items-garage/groups/${groupId}`);
  for (const cid of customerIds) await api('DELETE', `customers-garage/${cid}`);
  await db.end();
}

const failed = results.filter((x) => !x).length;
console.log(`TOTAL ${results.length}, FAILED ${failed}`);
process.exit(failed ? 1 : 0);
