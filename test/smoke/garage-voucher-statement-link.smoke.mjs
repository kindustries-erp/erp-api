// Smoke gắn, gỡ sao kê/sổ quỹ trong phiếu thu chi garage V2 (KINDU-6514): gợi ý, tìm, gắn, gỡ, chặn vượt tiền.
// CÓ GHI DB nên cần STATEMENT_LINK_SMOKE_WRITE=1; chỉ chạy trên dev/demo, KHÔNG staging hay production.
// Tự tạo dòng sổ quỹ bằng một lô import và phiếu không gắn phiếu dịch vụ (không đụng công nợ);
// cuối script gỡ liên kết, hủy phiếu và hoàn tác lô.
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_ADMIN_EMAIL (mặc định ai-test-admin), E2E_PASSWORD (bắt buộc).
import { randomUUID } from 'node:crypto';

import ExcelJS from 'exceljs';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD || process.env.STATEMENT_LINK_SMOKE_WRITE !== '1') {
  console.error(
    'Cần E2E_PASSWORD và STATEMENT_LINK_SMOKE_WRITE=1 (có ghi DB).',
  );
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
const token = (await login.json()).data?.accessToken;

async function call(method, path, body) {
  const isForm = body instanceof FormData;
  const r = await fetch(`${BASE}/api/v2${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Idempotency-Key': randomUUID(),
      ...(isForm ? {} : { 'Content-Type': 'application/json' }),
    },
    body: isForm ? body : body && JSON.stringify(body),
  });
  const data = await r.json().catch(() => null);
  return {
    status: r.status,
    ok: r.ok,
    d: data?.data ?? data,
    text: JSON.stringify(data)?.slice(0, 300),
  };
}

const STATEMENTS = '/cashflow-vouchers-management';
const ORDERS = '/procurement-orders-garage';
const VOUCHERS = '/cashflow-garage/vouchers';
const TAG = `SMOKEGSK${Date.now()}`;
const AMOUNT = 1_234_567;
const PLATE = '51A99999';
const dayOf = (offset) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(
    new Date(Date.now() - offset * 86_400_000),
  );
const vnDate = (offset) => dayOf(offset).split('-').reverse().join('/');

/** [ngày lùi, thu, chi, nội dung] của các dòng sổ quỹ thử. */
const LINES = {
  plate: [1, AMOUNT, 0, `51A-999.99 ${TAG}`],
  match: [0, AMOUNT, 0, `khong bien so ${TAG}`],
  old: [10, AMOUNT, 0, `qua 3 ngay ${TAG}`],
  shared: [0, 3_000_000, 0, `chia hai phieu ${TAG}`],
  small: [0, 1000, 0, `khong du tien ${TAG}`],
  out: [0, 0, AMOUNT, `nguoc chieu ${TAG}`],
};

async function importLines() {
  const books = await call('GET', `${STATEMENTS}/cash-books`);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sổ quỹ');
  ws.addRow([
    'STT',
    'Ngày GD',
    'Thu',
    'Chi',
    'Số dư',
    'Diễn giải',
    'Tên đối ứng',
  ]);
  Object.values(LINES).forEach(([offset, credit, debit, text], i) =>
    ws.addRow([
      i + 1,
      `${vnDate(offset)} 09:0${i}:00`,
      credit,
      debit,
      0,
      text,
      'KHACH SMOKE',
    ]),
  );
  const form = new FormData();
  form.append('files', new Blob([await wb.xlsx.writeBuffer()]), `${TAG}.xlsx`);
  form.append('cashBookId', books.d?.[0]?.id ?? '');
  return call('POST', `${STATEMENTS}/import`, form);
}

const vouchers = [];
let orderId;
async function createVoucher(amount, patch = {}) {
  const r = await call('POST', VOUCHERS, {
    voucherType: 'RECEIPT',
    status: 'PAID',
    amount,
    transDate: dayOf(0),
    paymentMethod: 'Tiền mặt',
    paymentContent: '2. Tất toán',
    note: TAG,
    ...patch,
  });
  if (r.d?.id) vouchers.push(r.d.id);
  else check(`Tạo phiếu thử ${amount}`, false, r.text);
  return r.d?.id;
}

const view = (id) => call('GET', `${VOUCHERS}/${id}/management-link`);
const find = (id, search = TAG, extra = '') =>
  call(
    'GET',
    `${VOUCHERS}/${id}/management-candidates?pageSize=50&search=${encodeURIComponent(search)}${extra}`,
  );
const link = (id, managementVoucherId) =>
  call('POST', `${VOUCHERS}/${id}/management-link`, { managementVoucherId });
const unlink = (id) => call('DELETE', `${VOUCHERS}/${id}/management-link`);

let batchId;
try {
  const imported = await importLines();
  batchId = imported.d?.importBatchId;
  check('Tạo 6 dòng sổ quỹ thử', imported.d?.count === 6, imported.text);

  const a = await createVoucher(AMOUNT, { licensePlate: PLATE });
  const before = await view(a);
  check(
    'Phiếu chưa gắn: 2 dòng khớp, có cả hai nguồn, không đổi hạch toán',
    before.d?.linked === false &&
      before.d.line === null &&
      before.d.suggestionCount === 2 &&
      before.d.sources?.length === 2 &&
      before.d.affectsPosting === false,
    before.text,
  );

  const list = await find(a);
  const rows = list.d?.items ?? [];
  const byKey = Object.fromEntries(
    Object.entries(LINES).map(([key, line]) => [
      key,
      rows.find((r) => r.description?.includes(line[3])),
    ]),
  );
  check(
    'Dòng ngược chiều không hiện',
    rows.length === 5 && !byKey.out,
    list.text,
  );
  check(
    'Khớp tốt đứng đầu, dòng có biển số trên cùng',
    rows[0]?.id === byKey.plate?.id &&
      rows[1]?.id === byKey.match?.id &&
      rows.filter((r) => r.isMatch).length === 2,
    JSON.stringify(rows.map((r) => [r.description, r.isMatch])),
  );
  check(
    'Quá 3 ngày: chọn được nhưng không phải khớp tốt',
    byKey.old?.selectable && !byKey.old.isMatch,
    JSON.stringify(byKey.old),
  );
  check(
    'Không đủ tiền: không chọn được, đứng cuối',
    byKey.small?.selectable === false && rows.at(-1)?.id === byKey.small.id,
    JSON.stringify(byKey.small),
  );
  const paged = await call(
    'GET',
    `${VOUCHERS}/${a}/management-candidates?page=2&pageSize=2&search=${TAG}`,
  );
  check(
    'Phân trang: trang 2 nối tiếp trang 1',
    paged.d?.items?.[0]?.id === rows[2]?.id && paged.d.pagination?.total === 5,
    paged.text,
  );
  const byMoney = await find(a, '3.000.000');
  check(
    'Tìm theo số tiền có dấu chấm',
    byMoney.d?.items?.some((r) => r.id === byKey.shared?.id) &&
      byMoney.d.items.every(
        (r) => r.amount === 3_000_000 || /3\.000\.000/.test(r.description),
      ),
    byMoney.text,
  );
  const finds = async (search, line) =>
    (await find(a, search)).d?.items?.some((r) => r.id === line?.id);
  check(
    'Tìm nội dung có dấu ra dòng không dấu',
    await finds(`Quá 3 ngày ${TAG}`, byKey.old),
  );
  check(
    'Tìm biển số viết liền và có dấu gạch, chấm',
    (await finds('51A99999', byKey.plate)) &&
      (await finds('51a-999.99', byKey.plate)),
  );
  const byCode = await find(a, byKey.match?.voucherCode);
  check(
    'Tìm theo mã dòng',
    byCode.d?.items?.[0]?.id === byKey.match?.id,
    byCode.text,
  );

  const linked = await link(a, byKey.plate.id);
  const after = await view(a);
  check(
    'Gắn rồi: trả đúng dòng, hết gợi ý',
    linked.ok &&
      after.d?.linked === true &&
      after.d.line?.id === byKey.plate.id &&
      after.d.suggestionCount === 0,
    `${linked.text} ${after.text}`,
  );
  const second = await link(a, byKey.match.id);
  check('Phiếu đang gắn dòng khác: 409', second.status === 409, second.text);

  const b = await createVoucher(1_900_000);
  const c = await createVoucher(1_100_000);
  const d = await createVoucher(1_100_000);
  await link(b, byKey.shared.id);
  const rest = await find(c);
  const shared = rest.d?.items?.find((r) => r.id === byKey.shared.id);
  check(
    'Phần còn lại sau khi phiếu khác dùng 1.900.000 là 1.100.000 và khớp tốt',
    shared?.remainingAmount === 1_100_000 && shared.isMatch,
    JSON.stringify(shared),
  );
  const cLinked = await link(c, byKey.shared.id);
  check('Hai phiếu gắn cùng một dòng', cLinked.ok, cLinked.text);
  const over = await link(d, byKey.shared.id);
  check('Vượt số tiền dòng: 400', over.status === 400, over.text);
  const full = (await find(d)).d?.items?.find((r) => r.id === byKey.shared.id);
  check(
    'Dòng đã dùng hết: còn 0, không chọn được',
    full?.remainingAmount === 0 && full.selectable === false,
    JSON.stringify(full),
  );

  const removed = await unlink(a);
  const back = await view(a);
  check(
    'Gỡ rồi: về chưa gắn, gợi ý trở lại',
    removed.ok && back.d?.linked === false && back.d.suggestionCount === 2,
    `${removed.text} ${back.text}`,
  );
  const twice = await unlink(a);
  check(
    'Gỡ lần hai: 4xx',
    twice.status >= 400 && twice.status < 500,
    twice.text,
  );

  const missing = await link(a, randomUUID());
  check('Dòng không tồn tại: 404', missing.status === 404, missing.text);
  const noVoucher = await view(randomUUID());
  check('Phiếu không tồn tại: 404', noVoucher.status === 404, noVoucher.text);
  const badPage = await find(a, TAG, '&page=0');
  check('page=0: 400', badPage.status === 400, badPage.text);
  await call('POST', `${VOUCHERS}/${d}/cancel`);
  const cancelled = await view(d);
  check(
    'Phiếu hủy: không có gợi ý',
    cancelled.d?.suggestionCount === 0,
    cancelled.text,
  );

  // Phiếu đang soạn: tìm dòng, tạo phiếu kèm dòng, đổi dòng, bỏ gắn trong cùng lệnh.
  const draft = (extra) =>
    call(
      'GET',
      `${VOUCHERS}/management-candidates?voucherType=RECEIPT&pageSize=50&search=${TAG}${extra}`,
    );
  const typed = await draft(
    `&amount=${AMOUNT}&transDate=${dayOf(0)}&paymentMethod=${encodeURIComponent('Tiền mặt')}&licensePlate=${PLATE}`,
  );
  check(
    'Đang soạn: cùng gợi ý như phiếu đã lưu, có biển số đứng đầu',
    typed.d?.items?.[0]?.id === byKey.plate.id &&
      typed.d.items.filter((r) => r.isMatch).length === 2,
    typed.text,
  );
  const untyped = await draft('');
  check(
    'Đang soạn chưa có số tiền: dòng còn tiền đều chọn được, dòng đã hết thì không',
    untyped.d?.items?.find((r) => r.id === byKey.small.id)?.selectable &&
      untyped.d.items.find((r) => r.id === byKey.shared.id)?.selectable ===
        false &&
      untyped.d.items.every((r) => !r.isMatch),
    untyped.text,
  );
  const withLine = await createVoucher(AMOUNT, {
    managementVoucherId: byKey.match.id,
  });
  check(
    'Tạo phiếu kèm dòng sao kê: gắn luôn',
    (await view(withLine)).d?.line?.id === byKey.match.id,
  );
  const patch = (body) => call('PATCH', `${VOUCHERS}/${withLine}`, body);
  const grown = await patch({ amount: AMOUNT + 1000 });
  check(
    'Sửa số tiền phiếu đang gắn vượt dòng: 400',
    grown.status === 400,
    grown.text,
  );
  const moved = await patch({ managementVoucherId: byKey.old.id });
  check(
    'Sửa: đổi sang dòng khác',
    moved.ok && (await view(withLine)).d?.line?.id === byKey.old.id,
    moved.text,
  );
  const cleared = await patch({ managementVoucherId: null });
  check(
    'Sửa: bỏ gắn',
    cleared.ok && (await view(withLine)).d?.linked === false,
    cleared.text,
  );
  const noMoney = await call('POST', VOUCHERS, {
    voucherType: 'RECEIPT',
    status: 'PAID',
    amount: AMOUNT,
    transDate: dayOf(0),
    paymentMethod: 'Tiền mặt',
    paymentContent: '2. Tất toán',
    note: `${TAG} REJECT`,
    managementVoucherId: byKey.small.id,
  });
  const leftover = await call(
    'GET',
    `${VOUCHERS}?page=1&pageSize=5&search=${encodeURIComponent(`${TAG} REJECT`)}`,
  );
  check(
    'Tạo kèm dòng không đủ tiền: 400 và không có phiếu',
    noMoney.status === 400 && (leftover.d?.items ?? []).length === 0,
    `${noMoney.text} ${leftover.text}`,
  );

  // Phiếu chi theo đơn mua: gắn thì bút toán của phiếu rút, gỡ thì có lại.
  const order = await call('POST', ORDERS, {
    orderDate: dayOf(0),
    supplierName: 'E2E NCC smoke sao kê',
    remarks: TAG,
    lines: [
      {
        lineType: 'EXPENSE',
        itemName: 'E2E Găng tay bảo hộ',
        qtyOrdered: 1,
        unitPrice: AMOUNT,
      },
    ],
  });
  orderId = order.d?.id;
  await call('POST', `${ORDERS}/${orderId}/submit`, {});
  if (
    (await call('GET', `${ORDERS}/${orderId}`)).d?.status === 'PENDING_APPROVAL'
  )
    await call('POST', `${ORDERS}/${orderId}/approve`, {});
  await call('POST', `${ORDERS}/${orderId}/issue`, {});
  const pay = await createVoucher(AMOUNT, {
    voucherType: 'PAYMENT',
    paymentContent: '9. Phụ tùng / vật tư',
    procurementOrderId: orderId,
  });
  const entryOf = async () =>
    (await call('GET', `${ORDERS}/${orderId}/postings`)).d?.find?.(
      (p) => p.documentId === pay,
    )?.entry ?? null;
  const own = await entryOf();
  const payView = await view(pay);
  check(
    'Phiếu chi theo đơn mua: có bút toán riêng và được báo trước',
    own?.status === 'PENDING' && payView.d?.affectsPosting === true,
    `${JSON.stringify(own)} ${payView.text}`,
  );
  const outLine = (await find(pay)).d?.items?.[0];
  const payLinked = await link(pay, outLine?.id);
  const pulled = await entryOf();
  check(
    'Gắn phiếu chi: chỉ thấy dòng chi, bút toán của phiếu được rút',
    outLine?.description.includes(LINES.out[3]) &&
      payLinked.ok &&
      pulled?.status !== 'PENDING',
    `${payLinked.text} ${JSON.stringify(pulled)}`,
  );
  await unlink(pay);
  const again = await entryOf();
  check(
    'Gỡ phiếu chi: có lại bút toán chờ duyệt',
    again?.status === 'PENDING',
    JSON.stringify(again),
  );
} catch (error) {
  check('Chạy hết kịch bản', false, error?.stack);
} finally {
  for (const id of vouchers) {
    if ((await view(id)).d?.linked) await unlink(id);
    const r = await call('POST', `${VOUCHERS}/${id}/cancel`);
    console.log(`dọn phiếu ${id} -> ${r.status}`);
  }
  if (orderId) {
    const r = await call('POST', `${ORDERS}/${orderId}/cancel`, {
      reason: 'Dọn smoke',
    });
    console.log(`hủy đơn mua ${orderId} -> ${r.status} ${r.ok ? '' : r.text}`);
  }
  if (batchId) {
    const r = await call('DELETE', `${STATEMENTS}/batch/${batchId}`);
    check('Dọn: hoàn tác lô 6 dòng', r.d?.rolledBackCount === 6, r.text);
  }
}

const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} PASS`);
process.exit(failed ? 1 : 0);
