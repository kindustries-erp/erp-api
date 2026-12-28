// Smoke tiền khác theo phiếu dịch vụ và thu dư, chi dư (KINDU-6547): trả thừa lên đúng cột, vượt mà chưa đồng ý
// bị chặn, tiền khác không trừ nợ, phần chi vào giá vốn, phiếu chia hai phiếu dịch vụ hiện ở cả hai.
// CÓ GHI DB nên cần CASE_OTHER_SMOKE_WRITE=1; chỉ chạy trên dev/demo, KHÔNG staging hay production.
// Tự tìm phiếu dịch vụ còn nợ ít, cuối script hủy mọi phiếu đã tạo.
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_ADMIN_EMAIL (mặc định ai-test-admin), E2E_PASSWORD (bắt buộc).
import { randomUUID } from 'node:crypto';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD || process.env.CASE_OTHER_SMOKE_WRITE !== '1') {
  console.error('Cần E2E_PASSWORD và CASE_OTHER_SMOKE_WRITE=1 (có ghi DB).');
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
  const r = await fetch(`${BASE}/api/v2${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Idempotency-Key': randomUUID(),
      'Content-Type': 'application/json',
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
const TAG = `SMOKECO${Date.now()}`;
const OVER = 1000;
const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
}).format(new Date());
const period = today.slice(0, 7);

const linesOf = async (caseId) =>
  (await call('GET', `${VOUCHERS}/case-debt-lines?caseId=${caseId}`)).d;
const balanceOf = async (caseId) =>
  JSON.stringify(
    (await linesOf(caseId)).map((l) => [l.partyType, l.partyKey, l.balance]),
  );
const moneyOf = async (c) => {
  const list = await call(
    'GET',
    `/cases-garage?page=1&pageSize=50&search=${encodeURIComponent(c.caseCode)}`,
  );
  const row = (list.d?.items ?? []).find((i) => i.id === c.id) ?? {};
  return {
    paid: row.paidAmount,
    out: row.paidOutAmount,
    overIn: row.overCollectedAmount,
    overOut: row.overPaidAmount,
  };
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Dòng giá vốn của một phiếu chi, tìm theo số phiếu ghi trong ghi chú. */
async function opexOf(voucherCode) {
  const r = await call(
    'GET',
    `/operating-expenses-garage?periodFrom=${period}&periodTo=${period}&page=1&pageSize=200`,
  );
  if (!Array.isArray(r.d?.items)) throw new Error(`Đọc giá vốn: ${r.text}`);
  return r.d.items
    .filter((x) => x.note?.includes(voucherCode))
    .map((x) => [x.categoryKey, Number(x.amount)]);
}

async function findCases(type, count) {
  const hits = [];
  for (let page = 1; page <= 8 && hits.length < count; page += 1) {
    const items =
      (await call('GET', `/cases-garage?page=${page}&pageSize=50`)).d?.items ??
      [];
    for (let i = 0; i < items.length && hits.length < count; i += 10) {
      const found = await Promise.all(
        items.slice(i, i + 10).map(async (c) => {
          if (c.status !== 'COMPLETED') return null;
          const lines = await linesOf(c.id);
          if (!Array.isArray(lines)) return null;
          const line = lines.find(
            (l) => l.partyType === type && l.balance > 10 * OVER,
          );
          // Phiếu sổ lệch tổng vẫn tính Thu dư trên cả phiếu: bên kia còn nợ thì bù mất phần dư.
          if (
            type === 'CUSTOMER' &&
            lines.some(
              (l) =>
                l.direction === 'RECEIVABLE' && l !== line && l.balance > 0,
            )
          )
            return null;
          return line ? { id: c.id, caseCode: c.caseCode, line } : null;
        }),
      );
      hits.push(...found.filter(Boolean));
    }
    if (items.length < 50) break;
  }
  return hits.slice(0, count);
}

const vouchers = [];
async function save(amount, caseSplits, patch = {}) {
  const r = await call('POST', VOUCHERS, {
    voucherType: 'PAYMENT',
    status: 'PAID',
    amount,
    transDate: today,
    paymentMethod: 'Tiền mặt',
    paymentContent: '9. Phụ tùng / vật tư',
    partnerName: 'E2E smoke tiền khác',
    note: TAG,
    caseSplits,
    ...patch,
  });
  if (r.d?.id) vouchers.push(r.d.id);
  return r;
}
const cancel = (id) => call('POST', `${VOUCHERS}/${id}/cancel`);
const RECEIPT = { voucherType: 'RECEIPT', paymentContent: '2. Tất toán' };
const pick = ({ line }, amount, acceptOver) => ({
  partyType: line.partyType,
  partyKey: line.partyKey,
  amount,
  ...(acceptOver ? { acceptOver } : {}),
});

/** Thu hoặc chi quá số còn nợ: chưa đồng ý thì chặn, đồng ý thì phần vượt lên cột dư. */
async function overFlow(c, patch, overKey, label) {
  const [money, before] = await Promise.all([moneyOf(c), balanceOf(c.id)]);
  const amount = c.line.balance + OVER;
  const split = (accept) => [
    { caseId: c.id, amount, debtLines: [pick(c, amount, accept)] },
  ];
  const blocked = await save(amount, split(false), patch);
  check(
    `${label}: vượt mà chưa đồng ý bị chặn, nợ không đổi`,
    blocked.status === 400 && (await balanceOf(c.id)) === before,
    blocked.text,
  );
  const v = await save(amount, split(true), patch);
  const line = (await linesOf(c.id)).find(
    (l) => l.partyType === c.line.partyType && l.partyKey === c.line.partyKey,
  );
  check(
    `${label}: đồng ý thì lưu, khoản hết nợ và dư đúng phần vượt`,
    v.ok && line?.settledAmount - line?.originalAmount === OVER,
    `${v.text} ${JSON.stringify(line)}`,
  );
  const after = await moneyOf(c);
  if (overKey === 'overIn')
    check(
      `${label}: đã thu tăng đúng số thu, cột Thu dư đúng phần vượt`,
      after.paid - money.paid === amount &&
        after.overIn - money.overIn === OVER,
      JSON.stringify({ money, after }),
    );
  await cancel(v.d?.id);
  check(
    `${label}: hủy phiếu thì nợ và số dư về như cũ`,
    (await balanceOf(c.id)) === before && same(await moneyOf(c), money),
  );
}

try {
  const [pays, receives] = await Promise.all([
    findCases('SUPPLIER', 2),
    findCases('CUSTOMER', 1),
  ]);
  check('Có dữ liệu để thử', pays.length === 2 && receives.length === 1);
  const [a, b] = pays;
  const [r] = receives;

  await overFlow(r, RECEIPT, 'overIn', 'Khách trả thừa');
  await overFlow(a, {}, 'overOut', 'Chi NCC quá');

  // Khách chỉ đưa tiền khác: không cần tick khoản nợ nào.
  const [rMoney, rDebt] = await Promise.all([moneyOf(r), balanceOf(r.id)]);
  const only = [
    { caseId: r.id, amount: 0, otherAmount: 700, otherNote: 'Tiền gửi xe' },
  ];
  const parking = await save(700, only, RECEIPT);
  check('Phiếu thu chỉ có tiền khác: lưu được', parking.ok, parking.text);
  check(
    'Tiền khác không đổi nợ, đã thu, thu dư',
    (await balanceOf(r.id)) === rDebt && same(await moneyOf(r), rMoney),
  );
  check(
    'Tiền khác của phiếu thu không vào giá vốn',
    same(await opexOf(parking.d?.voucherCode), []),
  );

  // Một phiếu chi cho hai phiếu dịch vụ: phiếu đầu trả NCC, phiếu sau chỉ có tiền khác.
  const before = await Promise.all([balanceOf(a.id), balanceOf(b.id)]);
  const two = [
    {
      caseId: a.id,
      amount: OVER,
      debtLines: [pick(a, OVER)],
      otherAmount: 200,
      otherNote: 'Phí cẩu xe',
    },
    { caseId: b.id, amount: 0, otherAmount: 300, otherNote: 'Phí gửi xe' },
  ];
  const v = await save(OVER + 500, two);
  const code = v.d?.voucherCode;
  check('Phiếu chi hai phiếu dịch vụ kèm tiền khác', v.ok, v.text);
  check(
    'Giá vốn chỉ gồm tiền khác của hai phiếu',
    same(await opexOf(code), [['CHI_NGOAI_PHIEU_DV', 500]]),
    JSON.stringify(await opexOf(code)),
  );
  const shareIn = async (c) =>
    (
      await call('GET', `${VOUCHERS}?caseId=${c.id}&page=1&pageSize=200`)
    ).d?.items?.find((x) => x.id === v.d?.id)?.caseShare;
  check(
    'Phiếu hiện ở cả hai phiếu dịch vụ, đúng phần của từng phiếu',
    same(await shareIn(a), {
      amount: OVER,
      otherAmount: 200,
      otherNote: 'Phí cẩu xe',
    }) &&
      same(await shareIn(b), {
        amount: 0,
        otherAmount: 300,
        otherNote: 'Phí gửi xe',
      }),
    JSON.stringify([await shareIn(a), await shareIn(b)]),
  );
  const edited = await call('PATCH', `${VOUCHERS}/${v.d?.id}`, {
    amount: OVER + 100,
    caseSplits: [{ ...two[0], otherAmount: 100 }],
  });
  check(
    'Sửa tiền khác: giá vốn đổi theo',
    edited.ok && same(await opexOf(code), [['CHI_NGOAI_PHIEU_DV', 100]]),
    `${edited.text} ${JSON.stringify(await opexOf(code))}`,
  );
  await cancel(v.d?.id);
  check(
    'Hủy phiếu: giá vốn mất, nợ về như cũ',
    same(await opexOf(code), []) &&
      same(await Promise.all([balanceOf(a.id), balanceOf(b.id)]), before),
  );

  const outside = await save(400, [{ caseId: a.id, amount: 400 }], {
    paymentContent: '12. Chi ngoài phiếu dịch vụ',
  });
  check(
    'Nội dung 12 vẫn ghi giá vốn một lần',
    same(await opexOf(outside.d?.voucherCode), [['CHI_NGOAI_PHIEU_DV', 400]]),
    outside.text,
  );

  const count = vouchers.length;
  for (const [name, run] of [
    [
      'Tiền khác thiếu lý do',
      () => save(700, [{ ...only[0], otherNote: ' ' }], RECEIPT),
    ],
    [
      'Tiền khác với nội dung 12',
      () => save(700, only, { paymentContent: '12. Chi ngoài phiếu dịch vụ' }),
    ],
    [
      'Phiếu dịch vụ không có số tiền nào',
      () => save(700, [{ caseId: r.id, amount: 0 }], RECEIPT),
    ],
    ['Tiền khác vượt số tiền phiếu', () => save(600, only, RECEIPT)],
  ]) {
    const x = await run();
    check(`${name}: 400`, x.status === 400, `${x.status} ${x.text}`);
  }
  check('Lệnh bị chặn không ghi gì', vouchers.length === count);
} catch (error) {
  check('Chạy hết kịch bản', false, error?.stack);
} finally {
  for (const id of vouchers) {
    if ((await call('GET', `${VOUCHERS}/${id}`)).d?.status === 'CANCELLED')
      continue;
    const x = await cancel(id);
    check(`Dọn phiếu ${id}`, x.ok, x.text);
  }
}

const failed = results.filter((ok) => !ok).length;
console.log(`\nTOTAL ${results.length}, FAILED ${failed}`);
process.exit(failed ? 1 : 0);
