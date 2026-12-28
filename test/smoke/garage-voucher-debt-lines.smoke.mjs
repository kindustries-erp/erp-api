// Smoke phiếu thu chi garage trừ đúng khoản nợ đã chọn (KINDU-6533): danh sách khoản, chi một NCC, thu khách
// và bảo hiểm, ô Khác, các trường hợp bị chặn, hủy thì nợ về như cũ.
// CÓ GHI DB nên cần DEBT_LINES_SMOKE_WRITE=1; chỉ chạy trên dev/demo, KHÔNG staging hay production.
// Tự tìm phiếu dịch vụ còn nợ, chỉ trừ số tiền nhỏ, cuối script hủy mọi phiếu đã tạo.
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_ADMIN_EMAIL (mặc định ai-test-admin), E2E_PASSWORD (bắt buộc).
import { randomUUID } from 'node:crypto';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD || process.env.DEBT_LINES_SMOKE_WRITE !== '1') {
  console.error('Cần E2E_PASSWORD và DEBT_LINES_SMOKE_WRITE=1 (có ghi DB).');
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

async function call(method, path, body, headers = {}) {
  const r = await fetch(`${BASE}/api/v2${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Idempotency-Key': randomUUID(),
      'Content-Type': 'application/json',
      ...headers,
    },
    body: body && JSON.stringify(body),
  });
  const data = await r.json().catch(() => null);
  return {
    status: r.status,
    ok: r.ok,
    d: data?.data ?? data,
    text: JSON.stringify(data)?.slice(0, 300),
  };
}

const VOUCHERS = '/cashflow-garage/vouchers';
const TAG = `SMOKEDL${Date.now()}`;
const PART = 1000;
const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
}).format(new Date());
const linesOf = async (caseId, voucherId) =>
  (
    await call(
      'GET',
      `${VOUCHERS}/case-debt-lines?caseId=${caseId}${voucherId ? `&voucherId=${voucherId}` : ''}`,
    )
  ).d;
const keyOf = (l) => `${l.partyType}|${l.partyKey ?? ''}`;
const balances = (rows) =>
  Object.fromEntries(rows.map((l) => [keyOf(l), l.balance]));
/** Số còn nợ giảm bao nhiêu ở từng khoản so với `before` (bỏ khoản không đổi). */
const drops = (before, rows) =>
  Object.fromEntries(
    Object.entries(balances(rows))
      .map(([k, v]) => [k, (before[k] ?? 0) - v])
      .filter(([, v]) => v !== 0),
  );
const same = (a, b) =>
  JSON.stringify(Object.entries(a).sort()) ===
  JSON.stringify(Object.entries(b).sort());

/** Phiếu DV đầu tiên có đủ khoản còn nợ theo `match`, dò theo lô trên danh sách. */
async function findCase(match) {
  for (let page = 1; page <= 8; page += 1) {
    const list = await call('GET', `/cases-garage?page=${page}&pageSize=50`);
    const items = list.d?.items ?? [];
    for (let i = 0; i < items.length; i += 10) {
      const found = await Promise.all(
        items.slice(i, i + 10).map(async (c) => {
          const rows = await linesOf(c.id);
          return Array.isArray(rows) && match(rows) ? { id: c.id, rows } : null;
        }),
      );
      const hit = found.find(Boolean);
      if (hit) return hit;
    }
    if (items.length < 50) break;
  }
  return null;
}
const open = (rows, type) =>
  rows.filter((l) => l.partyType === type && l.balance > 10 * PART);

const vouchers = [];
async function save(caseId, lines, patch = {}) {
  const total = lines.reduce((s, l) => s + l.amount, 0);
  const r = await call('POST', VOUCHERS, {
    voucherType: 'PAYMENT',
    status: 'PAID',
    amount: total,
    transDate: today,
    paymentMethod: 'Tiền mặt',
    paymentContent: '9. Phụ tùng / vật tư',
    partnerName: 'E2E smoke chọn khoản',
    note: TAG,
    caseSplits: [{ caseId, amount: total, debtLines: lines }],
    ...patch,
  });
  if (r.d?.id) vouchers.push(r.d.id);
  return r;
}
const pick = (l, amount = PART) => ({
  partyType: l.partyType,
  partyKey: l.partyKey,
  amount,
});

try {
  const [pay, receive] = await Promise.all([
    findCase((rows) => open(rows, 'SUPPLIER').length >= 2),
    findCase(
      (rows) => open(rows, 'INSURER').length && open(rows, 'CUSTOMER').length,
    ),
  ]);
  check('Có phiếu DV nợ từ hai khoản NCC', !!pay, 'không tìm thấy dữ liệu');
  check('Có phiếu DV nợ cả khách và bảo hiểm', !!receive, 'không tìm thấy');

  if (pay) {
    const before = balances(pay.rows);
    const [first, second] = open(pay.rows, 'SUPPLIER');
    const v = await save(pay.id, [pick(second)], {
      amount: PART + 500,
      otherNote: 'Phí gửi xe',
    });
    check(
      'Tạo phiếu chi có ô Khác',
      v.ok && v.d?.otherNote === 'Phí gửi xe',
      v.text,
    );
    check(
      'Chỉ khoản NCC thứ hai giảm, khoản đứng trước không đổi, Khác không trừ nợ',
      same(drops(before, await linesOf(pay.id)), { [keyOf(second)]: PART }),
      JSON.stringify(drops(before, await linesOf(pay.id))),
    );
    const detail = await call('GET', `${VOUCHERS}/${v.d?.id}`);
    check(
      'Đọc lại phiếu: có khoản đã chọn và lý do',
      detail.d?.caseSplits?.[0]?.debtLines?.[0]?.partyKey === second.partyKey &&
        detail.d.otherNote === 'Phí gửi xe',
      detail.text,
    );
    const editing = await linesOf(pay.id, v.d?.id);
    check(
      'Đang sửa: còn nợ tính như chưa có phiếu này',
      same(balances(editing), before) &&
        editing.find((l) => keyOf(l) === keyOf(second))?.voucherAmount === PART,
      JSON.stringify(editing),
    );
    const edited = await call('PATCH', `${VOUCHERS}/${v.d?.id}`, {
      caseSplits: [{ caseId: pay.id, amount: PART, debtLines: [pick(first)] }],
    });
    const afterEdit = drops(before, await linesOf(pay.id));
    // Phiếu chi Đã chi có thể bị khóa sửa: khi đó phải giữ nguyên khoản cũ.
    check(
      'Sửa sang khoản khác: nợ chuyển đúng khoản',
      edited.ok && same(afterEdit, { [keyOf(first)]: PART }),
      `${edited.text} ${JSON.stringify(afterEdit)}`,
    );
    const cancelled = await call('POST', `${VOUCHERS}/${v.d?.id}/cancel`);
    check(
      'Hủy phiếu: nợ về như cũ',
      cancelled.ok && same(balances(await linesOf(pay.id)), before),
      cancelled.text,
    );

    const count = vouchers.length;
    for (const [name, run] of [
      [
        'Vượt số còn nợ',
        () => save(pay.id, [pick(second, second.balance + 1)]),
      ],
      [
        'Trộn hoa hồng với NCC',
        () =>
          save(pay.id, [
            pick(second),
            { partyType: 'COMMISSION_BROKER', amount: PART },
          ]),
      ],
      [
        'Khác thiếu lý do',
        () => save(pay.id, [pick(second)], { amount: 2 * PART }),
      ],
      [
        'Khoản không tồn tại',
        () => save(pay.id, [{ ...pick(second), partyKey: 'KHONG_CO' }]),
      ],
      [
        'Phiếu chi chọn khoản phải thu',
        () => save(pay.id, [{ partyType: 'CUSTOMER', amount: PART }]),
      ],
      [
        'Loại khoản sai',
        () => save(pay.id, [{ partyType: 'X', amount: PART }]),
      ],
    ]) {
      const r = await run();
      check(`${name}: 400`, r.status === 400, `${r.status} ${r.text}`);
    }
    check(
      'Lệnh bị chặn không ghi gì',
      vouchers.length === count &&
        same(balances(await linesOf(pay.id)), before),
    );

    const auto = await call('POST', VOUCHERS, {
      voucherType: 'PAYMENT',
      status: 'PAID',
      amount: PART,
      transDate: today,
      paymentMethod: 'Tiền mặt',
      paymentContent: '9. Phụ tùng / vật tư',
      partnerName: 'E2E smoke chọn khoản',
      note: TAG,
      caseSplits: [{ caseId: pay.id, amount: PART }],
    });
    if (auto.d?.id) vouchers.push(auto.d.id);
    const autoDrop = drops(before, await linesOf(pay.id));
    check(
      'Không chọn khoản: vẫn tự chia như cũ',
      auto.ok && Object.values(autoDrop).reduce((s, n) => s + n, 0) === PART,
      `${auto.text} ${JSON.stringify(autoDrop)}`,
    );
  }

  if (receive) {
    const before = balances(receive.rows);
    const [customer] = open(receive.rows, 'CUSTOMER');
    const [insurer] = open(receive.rows, 'INSURER');
    const v = await save(
      receive.id,
      [pick(customer), pick(insurer, 2 * PART)],
      {
        voucherType: 'RECEIPT',
        paymentContent: '2. Tất toán',
      },
    );
    const got = drops(before, await linesOf(receive.id));
    check(
      'Thu cả khách và bảo hiểm trong một phiếu, đúng số từng khoản',
      v.ok &&
        same(got, { [keyOf(customer)]: PART, [keyOf(insurer)]: 2 * PART }),
      `${v.text} ${JSON.stringify(got)}`,
    );
    await call('POST', `${VOUCHERS}/${v.d?.id}/cancel`);
    check(
      'Hủy phiếu thu: nợ về như cũ',
      same(balances(await linesOf(receive.id)), before),
    );
  }

  const missing = await call(
    'GET',
    `${VOUCHERS}/case-debt-lines?caseId=${randomUUID()}`,
  );
  check('Phiếu DV không tồn tại: 404', missing.status === 404, missing.text);
  const bad = await call('GET', `${VOUCHERS}/case-debt-lines?caseId=abc`);
  check('caseId sai: 400', bad.status === 400, bad.text);
} catch (error) {
  check('Chạy hết kịch bản', false, error?.stack);
} finally {
  for (const id of vouchers) {
    if ((await call('GET', `${VOUCHERS}/${id}`)).d?.status === 'CANCELLED')
      continue;
    const r = await call('POST', `${VOUCHERS}/${id}/cancel`);
    check(`Dọn phiếu ${id}`, r.ok, r.text);
  }
}

const failed = results.filter((ok) => !ok).length;
console.log(`\nTOTAL ${results.length}, FAILED ${failed}`);
process.exit(failed ? 1 : 0);
