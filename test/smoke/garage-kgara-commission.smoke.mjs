// Smoke hoa hồng KGara theo đơn (garage-kgara-commission, task 4.3.1).
// Mặc định CHỈ ĐỌC: số V1 = V2 của ca chuẩn, phần khách + bảo hiểm = tổng, sổ nợ có dòng hoa hồng, Excel V1 có cột hoa hồng.
// Cờ --write: tạo phiếu chi 6.1 (Đã chi, 100.000đ) gắn một phiếu dịch vụ còn nợ môi giới, kiểm dòng môi giới giảm đúng số,
// rồi xóa phiếu và kiểm dòng trở lại như cũ. Phiếu thử luôn bị xóa ở `finally`.
// Chỉ chạy trên staging/dev, KHÔNG production.
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_ADMIN_EMAIL (mặc định ai-test-admin), E2E_PASSWORD (bắt buộc),
//      E2E_COMMISSION_CASE (mặc định GR-PDV2610-0004), E2E_COMMISSION_PAID_CASE (mặc định GR-PDV2610-0001).
// Chạy: bun run test:smoke:garage-kgara-commission [-- --write]
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
const GENERAL_CASE = process.env.E2E_COMMISSION_CASE ?? 'GR-PDV2610-0004';
const PAID_CASE = process.env.E2E_COMMISSION_PAID_CASE ?? 'GR-PDV2610-0001';
const WRITE = process.argv.includes('--write');
const TEST_AMOUNT = 100000;
const BROKER = '6.1. HH môi giới';
if (!PASSWORD) {
  console.error('Thiếu E2E_PASSWORD.');
  process.exit(2);
}
if (/production/i.test(BASE)) {
  console.error('Không chạy trên production.');
  process.exit(2);
}

const results = [];
const check = (name, ok, detail = '') => {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` :: ${detail}`}`);
};
const num = (v) => Math.round(Number(v ?? 0));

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
const auth = { Authorization: `Bearer ${token}` };

async function call(method, path, body) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => null);
  return {
    status: r.status,
    ok: r.ok,
    d: data?.data ?? data,
    message: JSON.stringify(data?.message ?? data?.error ?? ''),
  };
}
const get = (path) => call('GET', path);

async function v1Case(code) {
  const r = await get(
    `/api/v1/greenway/cases?q=${encodeURIComponent(code)}&pageSize=5`,
  );
  const rows = Array.isArray(r.d) ? r.d : (r.d?.data ?? []);
  return rows.find((x) => x.soChungTu === code) ?? null;
}
const v2Case = async (code) =>
  (await get(`/api/v2/cases-garage/by-code/${encodeURIComponent(code)}`)).d;
async function ledger(caseId) {
  const r = await get(
    `/api/v2/cashflow-garage/debts/ledger?caseId=${caseId}&pageSize=50`,
  );
  return r.d?.items ?? r.d ?? [];
}
const line = (rows, partyType) => rows.find((x) => x.partyType === partyType);

const created = [];
try {
  // ---------- B1. Ca HH chung: V1 = V2, đúng số chuẩn ----------
  const g1 = await v1Case(GENERAL_CASE);
  const g2 = await v2Case(GENERAL_CASE);
  check(`B1 ${GENERAL_CASE} có ở V1 và V2`, g1 && g2?.id, `${!!g1}/${g2?.id}`);
  if (g1 && g2?.id) {
    const general = num(g1.kgaraCommissions?.general);
    check(
      'B1 HH chung V1 = V2',
      general === num(g2.generalCommissionAmount),
      `${general} vs ${g2.generalCommissionAmount}`,
    );
    check(
      'B1 chi phí V1 = V2',
      num(g1.chiPhi) === num(g2.cost),
      `${g1.chiPhi} vs ${g2.cost}`,
    );
    check(
      'B1 lãi V1 = V2',
      num(g1.loiNhuan) === num(g2.profit),
      `${g1.loiNhuan} vs ${g2.profit}`,
    );
    if (GENERAL_CASE === 'GR-PDV2610-0004') {
      check(
        'B1 số chuẩn: HH chung 9.302.000, lãi 22.998.000',
        general === 9302000 && num(g2.profit) === 22998000,
        `${general}/${g2.profit}`,
      );
      check(
        'B1 số chuẩn: lãi có thuế 29.582.000',
        num(g1.tienCoThue) - num(g1.chiPhi) === 29582000,
        `${num(g1.tienCoThue) - num(g1.chiPhi)}`,
      );
    }
    check(
      'B1 phải thu: khách + bảo hiểm + chưa phân bên = tổng (V1)',
      num(g1.phaiThuKhachHang) +
        num(g1.phaiThuBaoHiem) +
        num(g1.phaiThuChuaPhanBen) ===
        num(g1.tienCoThue),
      `${g1.phaiThuKhachHang}+${g1.phaiThuBaoHiem}+${g1.phaiThuChuaPhanBen} vs ${g1.tienCoThue}`,
    );
    const rows = await ledger(g2.id);
    const receivable = rows
      .filter((x) => x.direction === 'RECEIVABLE' && !x.excluded)
      .reduce((s, x) => s + num(x.originalAmount), 0);
    check(
      'B1 sổ nợ: tổng phải thu = tổng phiếu',
      receivable === num(g2.totalAmountWithTax),
      `${receivable} vs ${g2.totalAmountWithTax}`,
    );
    const supplier = line(rows, 'SUPPLIER');
    check(
      'B1 sổ nợ: phải trả NCC không gồm HH chung',
      supplier && num(supplier.originalAmount) === num(g2.payableAmount),
      `${supplier?.originalAmount} vs ${g2.payableAmount}`,
    );
  }

  // ---------- B2. Ca môi giới đã trả bằng phiếu 6.1 ----------
  const p2 = await v2Case(PAID_CASE);
  check(`B2 ${PAID_CASE} có ở V2`, p2?.id);
  if (p2?.id) {
    const rows = await ledger(p2.id);
    const broker = line(rows, 'COMMISSION_BROKER');
    const supplier = line(rows, 'SUPPLIER');
    check(
      'B2 có dòng môi giới riêng',
      broker,
      JSON.stringify(rows.map((x) => x.partyType)),
    );
    if (broker && supplier) {
      check(
        'B2 NCC + môi giới = chi phí phải trả',
        num(supplier.originalAmount) + num(broker.originalAmount) ===
          num(p2.payableAmount),
        `${supplier.originalAmount}+${broker.originalAmount} vs ${p2.payableAmount}`,
      );
      if (PAID_CASE === 'GR-PDV2610-0001') {
        check(
          'B2 số chuẩn: môi giới 21.875.000 đã trả hết',
          num(broker.originalAmount) === 21875000 &&
            num(broker.balanceAmount) === 0,
          `${broker.originalAmount}/${broker.balanceAmount}`,
        );
        check(
          'B2 số chuẩn: NCC 114.295.000, còn 49.572.400',
          num(supplier.originalAmount) === 114295000 &&
            num(supplier.balanceAmount) === 49572400,
          `${supplier.originalAmount}/${supplier.balanceAmount}`,
        );
      }
    }
  }

  // ---------- B3. Màn phải trả có dòng hoa hồng ----------
  const pay = await get(
    '/api/v2/cashflow-garage/debts/ledger?direction=PAYABLE&partyType=COMMISSION_BROKER&pageSize=5',
  );
  check(
    'B3 sổ nợ có dòng COMMISSION_BROKER',
    pay.ok && (pay.d?.items ?? []).length > 0,
    `${pay.status}`,
  );

  // ---------- B4. Excel V1 có 3 cột hoa hồng ----------
  const x = await fetch(
    `${BASE}/api/v1/greenway/cases/export/excel?date_from=2026-10-01&date_to=2026-10-31&q=${encodeURIComponent(GENERAL_CASE)}`,
    { headers: auth },
  );
  if (x.ok) {
    const { default: ExcelJS } = await import('exceljs');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await x.arrayBuffer()));
    const headers = [];
    wb.worksheets.forEach((ws) =>
      ws.eachRow({ includeEmpty: false }, (row, n) => {
        if (n <= 6) row.eachCell((c) => headers.push(String(c.value ?? '')));
      }),
    );
    const need = ['HH môi giới', 'HH giám định viên', 'HH chung'];
    const missing = need.filter((h) => !headers.some((v) => v.includes(h)));
    check(
      'B4 Excel V1 có cột HH môi giới, giám định viên, chung',
      missing.length === 0,
      `thiếu ${missing.join(', ')}`,
    );
  } else {
    check('B4 Excel V1 tải được', false, `${x.status}`);
  }

  // ---------- C. Ghi: phiếu chi 6.1 trừ đúng dòng môi giới, xóa thì trở lại ----------
  if (WRITE) {
    const v1Path = '/api/v1/greenway/cashflow-vouchers';
    const base = {
      voucherType: 'PAYMENT',
      paymentMethod: 'Tiền mặt',
      paymentContent: BROKER,
      paymentStatus: 'PAID',
      amount: TEST_AMOUNT,
      transDate: new Date().toISOString().slice(0, 10),
      note: 'SMOKE garage-kgara-commission (tự xóa)',
    };
    const track = (r) => {
      if (r.ok && r.d?.id) created.push(r.d.id);
      return r;
    };
    const noCase = track(await call('POST', v1Path, base));
    check(
      'C1 phiếu 6.1 không gắn phiếu dịch vụ bị từ chối',
      noCase.status === 400,
      `${noCase.status} ${noCase.message}`,
    );
    const g1 = await v1Case(GENERAL_CASE);
    if (g1) {
      const noBroker = track(
        await call('POST', v1Path, { ...base, caseId: g1.id }),
      );
      check(
        `C2 phiếu 6.1 gắn ${GENERAL_CASE} (không có HH môi giới) bị từ chối`,
        noBroker.status === 400,
        `${noBroker.status} ${noBroker.message}`,
      );
    }

    const open = await get(
      '/api/v2/cashflow-garage/debts/ledger?direction=PAYABLE&partyType=COMMISSION_BROKER&pageSize=200',
    );
    const target = (open.d?.items ?? []).find(
      (x) =>
        !x.excluded &&
        num(x.balanceAmount) >= TEST_AMOUNT &&
        String(x.dueBaseDate) >= '2026-07-01',
    );
    check(
      'C3 có phiếu dịch vụ còn nợ môi giới để thử',
      target,
      `${open.status}`,
    );
    if (target) {
      const c2 = (await get(`/api/v2/cases-garage/${target.caseId}`)).d;
      const c1 = await v1Case(c2?.caseCode ?? c2?.code);
      console.log(
        `   phiếu thử: ${c2?.caseCode ?? c2?.code} (môi giới còn ${num(target.balanceAmount)})`,
      );
      const before = await ledger(target.caseId);
      const bBroker = num(line(before, 'COMMISSION_BROKER')?.balanceAmount);
      const bSupplier = num(line(before, 'SUPPLIER')?.balanceAmount);
      const r = track(await call('POST', v1Path, { ...base, caseId: c1?.id }));
      check(
        'C4 tạo phiếu 6.1 Đã chi gắn phiếu dịch vụ',
        r.ok,
        `${r.status} ${r.message}`,
      );
      if (r.ok) {
        const after = await ledger(target.caseId);
        check(
          'C5 dòng môi giới giảm đúng 100.000',
          num(line(after, 'COMMISSION_BROKER')?.balanceAmount) ===
            bBroker - TEST_AMOUNT,
          `${bBroker} -> ${line(after, 'COMMISSION_BROKER')?.balanceAmount}`,
        );
        check(
          'C6 dòng NCC không đổi',
          num(line(after, 'SUPPLIER')?.balanceAmount) === bSupplier,
          `${bSupplier} -> ${line(after, 'SUPPLIER')?.balanceAmount}`,
        );
        const del = await call('DELETE', `${v1Path}/${r.d.id}`);
        if (del.ok) created.splice(created.indexOf(r.d.id), 1);
        check('C7 xóa phiếu thử', del.ok, `${del.status} ${del.message}`);
        const restored = await ledger(target.caseId);
        check(
          'C8 xóa phiếu: dòng môi giới trở lại như cũ',
          num(line(restored, 'COMMISSION_BROKER')?.balanceAmount) === bBroker,
          `${bBroker} vs ${line(restored, 'COMMISSION_BROKER')?.balanceAmount}`,
        );
        check(
          'C8 xóa phiếu: dòng NCC như cũ',
          num(line(restored, 'SUPPLIER')?.balanceAmount) === bSupplier,
        );
      }
    }
  } else {
    console.log('(bỏ qua phần ghi; thêm --write để chạy C1–C8)');
  }
} finally {
  for (const id of created) {
    const r = await call('DELETE', `/api/v1/greenway/cashflow-vouchers/${id}`);
    console.log(`cleanup ${id} -> ${r.status}`);
  }
}

const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} PASS`);
process.exit(failed ? 1 : 0);
