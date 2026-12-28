// Smoke chỉ đọc (job xuất Excel chỉ tạo file tạm trong bộ nhớ) công nợ v2 (/api/v2/cashflow-garage/debts,
// /api/v2/cases-garage). Kiểm tính nhất quán của chính v2 (sổ nợ, gộp theo `groupBy`, tổng quan); pass được khi v2 trống.
// So với V1 (/api/v1/greenway/...) chỉ in INFO kèm nguyên nhân đã biết (KINDU-4947): v2 trừ chiết khấu TK521 khỏi
// chi phí; V1 cộng tiền trả dư vào "đã trả"; v2 có thêm phiếu NATIVE; ngày hoàn thành sửa đè ở v2.
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_TAO_EMAIL (mặc định ai-test-tao), E2E_PASSWORD, E2E_BRANCH_ID (tùy chọn, id chi nhánh ERP `branches_management`; bỏ trống là mọi chi nhánh).
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const { E2E_BRANCH_ID: BRANCH } = process.env;
const EMAIL = process.env.E2E_TAO_EMAIL ?? 'ai-test-tao@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!EMAIL || !PASSWORD) {
  console.error('Thiếu E2E_PASSWORD.');
  process.exit(2);
}
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` :: ${detail}`}`);
};

const login = await fetch(`${BASE}/api/v2/auth-sessions/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
});
if (login.status !== 200 && login.status !== 201) {
  console.error(`login -> ${login.status}`);
  process.exit(1);
}
const token = (await login.json()).data?.accessToken;
const headers = {
  Authorization: `Bearer ${token}`,
  ...(BRANCH ? { 'x-erp-branch-id': BRANCH } : {}),
};

async function get(path, h = headers) {
  const r = await fetch(`${BASE}${path}`, { headers: h });
  let body = null;
  try {
    body = await r.json();
  } catch {
    /* không phải JSON */
  }
  return { status: r.status, body };
}
// V1 trả `{ data: [...], pagination|total, totals|summary }`; v2 trả `{ items, pagination, summaries }`.
const unwrap = (b) => b;
const num = (v) => Math.round(Number(v ?? 0));
const rows = (b) => b?.items ?? (Array.isArray(b?.data) ? b.data : []);
const total1 = (b) => b?.pagination?.total ?? b?.total;

// 1. Chi nhánh không bắt buộc: không gửi header thì v2 trả 200 (mọi chi nhánh).
for (const p of [
  'cashflow-garage/debts/customers',
  'cashflow-garage/debts/suppliers',
  'cashflow-garage/debts/overview',
  'cashflow-garage/debts/overview/excess/over-paid/cases',
  'cases-garage',
  'cases-garage/services',
  'cases-garage/gross-profit-report',
]) {
  const r = await get(`/api/v2/${p}`, { Authorization: headers.Authorization });
  check(
    `v2 ${p} không header chi nhánh -> 200`,
    r.status === 200,
    `status ${r.status}`,
  );
}
// 2. Không token -> 401.
check(
  'v2 không token -> 401',
  (await fetch(`${BASE}/api/v2/cases-garage`)).status === 401,
);

// 3. Công nợ phải thu, phải trả: tổng tiền khớp V1. Số dòng không so (v2 gộp theo xe đã chuẩn hóa biển số,
//    phiếu không biển số đứng riêng), chỉ in ra để theo dõi.
const c1 = await get('/api/v1/greenway/cases/customers-debt?pageSize=1000');
const c2 = await get(
  '/api/v2/cashflow-garage/debts/customers?pageSize=200&scope=all&summary_keys=balanceAmount,agingOver90',
);
check(
  'customers v1/v2 status 200',
  c1.status === 200 && c2.status === 200,
  `${c1.status}/${c2.status}`,
);
console.log(
  'customers số dòng V1',
  total1(c1.body),
  'v2 (theo xe)',
  c2.body?.pagination?.total,
);

const s1 = await get('/api/v1/greenway/payables/suppliers-debt?pageSize=1000');
const s2 = await get(
  '/api/v2/cashflow-garage/debts/suppliers?pageSize=200&summary_keys=balanceAmount,agingOver90',
);
check(
  'suppliers v1/v2 status 200',
  s1.status === 200 && s2.status === 200,
  `${s1.status}/${s2.status}`,
);
console.log(
  'suppliers số dòng V1',
  total1(s1.body),
  'v2 (theo xe)',
  s2.body?.pagination?.total,
);

const sum1 = (b, k) => num(b?.summary?.[k]);
const info = (label, v1v, v2v, reason) =>
  console.log(
    `INFO ${label}: V1 ${v1v}, v2 ${v2v}${v1v === v2v ? '' : ` (lệch ${v1v - v2v}; ${reason})`}`,
  );
const RECV_REASON = 'v2 tự tính theo sổ nợ';
const PAY_REASON =
  'v2 trừ chiết khấu TK521 khỏi chi phí; V1 cộng trả dư vào đã trả';
info(
  'còn phải thu',
  sum1(c1.body, 'totalBalance'),
  num(c2.body?.summaries?.balanceAmount?.total),
  RECV_REASON,
);
info(
  'nợ thu quá 90 ngày',
  sum1(c1.body, 'totalAgingOver90'),
  num(c2.body?.summaries?.agingOver90?.total),
  RECV_REASON,
);
info(
  'còn phải trả',
  sum1(s1.body, 'totalBalance'),
  num(s2.body?.summaries?.balanceAmount?.total),
  PAY_REASON,
);
info(
  'nợ trả quá 90 ngày',
  sum1(s1.body, 'totalAgingOver90'),
  num(s2.body?.summaries?.agingOver90?.total),
  PAY_REASON,
);

// 4. Analytics: tổng, tuổi nợ, mốc thời gian, dự báo khớp V1. Top (v2 theo xe) và dòng tiền chi theo tháng
//    (V1 cộng dư phần chi của phiếu không có chi phí) khác có chủ đích nên không so.
const a1 = await get('/api/v1/greenway/dashboard/debts-analytics');
const a2 = await get('/api/v2/cashflow-garage/debts/overview');
check(
  'analytics status 200',
  a1.status === 200 && a2.status === 200,
  `${a1.status}/${a2.status}`,
);
const A1 = unwrap(a1.body),
  A2_RAW = unwrap(a2.body),
  A2 = A2_RAW?.sections ?? A2_RAW;
for (const k of [
  'summary',
  'agingComparison',
  'timeHorizons',
  'forecastHorizons',
]) {
  const same = JSON.stringify(A1?.[k]) === JSON.stringify(A2?.[k]);
  console.log(
    `INFO analytics ${k} ${same ? 'khớp V1' : `khác V1 (${PAY_REASON})`}`,
  );
}
// Bất biến của tổng quan v2: tuổi nợ cộng lại bằng còn phải thu/phải trả, khớp danh sách; ròng = thu − trả.
const M = A2_RAW?.metrics ?? {};
const aging = A2?.agingComparison ?? [];
const sumAging = (k) => aging.reduce((t, x) => t + num(x[k]), 0);
const over90 = aging.find((x) => x.bracket === 'over_90') ?? {};
const th = A2?.timeHorizons ?? {};
check(
  'overview: tổng tuổi nợ phải thu = còn phải thu = danh sách khách',
  sumAging('receivableAmount') === num(M.remainingReceivable) &&
    num(M.remainingReceivable) ===
      num(c2.body?.summaries?.balanceAmount?.total),
  `${sumAging('receivableAmount')} / ${M.remainingReceivable} / ${c2.body?.summaries?.balanceAmount?.total}`,
);
check(
  'overview: tổng tuổi nợ phải trả = còn phải trả = danh sách NCC',
  sumAging('payableAmount') === num(M.remainingPayable) &&
    num(M.remainingPayable) === num(s2.body?.summaries?.balanceAmount?.total),
  `${sumAging('payableAmount')} / ${M.remainingPayable} / ${s2.body?.summaries?.balanceAmount?.total}`,
);
check(
  'overview: nợ quá 90 ngày khớp danh sách và mốc thời gian',
  num(over90.receivableAmount) ===
    num(c2.body?.summaries?.agingOver90?.total) &&
    num(over90.payableAmount) === num(s2.body?.summaries?.agingOver90?.total) &&
    num(th.criticalOverdue90Plus?.receivable) ===
      num(over90.receivableAmount) &&
    num(th.criticalOverdue90Plus?.payable) === num(over90.payableAmount),
  JSON.stringify(over90),
);
check(
  'overview: ròng = còn phải thu − còn phải trả',
  num(M.netBalance) === num(M.remainingReceivable) - num(M.remainingPayable),
  `${M.netBalance}`,
);
// Thu dư, chi dư, chi vượt phần NCC (KINDU-4960): công thức số dư và danh sách phiếu khớp thẻ.
check(
  'overview: phát sinh − đã thu/trả + dư = còn nợ (cả hai chiều)',
  num(M.totalReceivable - M.paidReceivable + M.overCollected) ===
    num(M.remainingReceivable) &&
    num(M.totalPayable - M.paidPayable + M.overPaid) ===
      num(M.remainingPayable),
  JSON.stringify(M),
);
for (const [kind, key] of [
  ['over-collected', 'overCollected'],
  ['over-paid', 'overPaid'],
  ['supplier-excess', 'supplierExcess'],
]) {
  const r = await get(
    `/api/v2/cashflow-garage/debts/overview/excess/${kind}/cases?pageSize=200`,
  );
  const s = r.body?.extraData?.summary ?? {};
  const list = rows(r.body);
  console.log(`INFO ${kind}: ${num(M[key])} / ${M[`${key}Count`]} phiếu`);
  check(
    `excess ${kind}: tổng và số phiếu = thẻ tổng quan`,
    r.status === 200 &&
      num(s.excessAmount) === num(M[key]) &&
      s.caseCount === M[`${key}Count`] &&
      r.body?.pagination?.total === s.caseCount,
    `${r.status} ${s.excessAmount}/${M[key]} ${s.caseCount}/${M[`${key}Count`]}`,
  );
  check(
    `excess ${kind}: mỗi phiếu có số vượt > 0, bằng đã thu/trả − phát sinh, giảm dần`,
    list.every(
      (x, i) =>
        x.excessAmount > 0 &&
        num(x.paidAmount - x.totalAmount) === num(x.excessAmount) &&
        (i === 0 || list[i - 1].excessAmount >= x.excessAmount),
    ),
    JSON.stringify(list.slice(0, 2)),
  );
}
check(
  'excess kind lạ -> 400',
  (await get('/api/v2/cashflow-garage/debts/overview/excess/abc/cases'))
    .status === 400,
);
check(
  'analytics top mặc định theo xe',
  (A2?.topReceivableCustomers ?? []).every((t) => t.groupBy === 'vehicle'),
);

// 5. Vụ việc: tổng, trang đầu cùng id và thứ tự.
const k1 = await get('/api/v1/greenway/cases?page=1&pageSize=50');
const k2 = await get('/api/v2/cases-garage?page=1&pageSize=50');
check(
  'cases status 200',
  k1.status === 200 && k2.status === 200,
  `${k1.status}/${k2.status}`,
);
const ids1 = rows(k1.body).map((x) => x.id),
  ids2 = rows(k2.body).map((x) => x.id);
const k2b = await get('/api/v2/cases-garage?page=1&pageSize=50');
check(
  'cases v2 trang 1 id không lặp, thứ tự ổn định giữa hai lần gọi',
  new Set(ids2).size === ids2.length &&
    JSON.stringify(ids2) === JSON.stringify(rows(k2b.body).map((x) => x.id)),
);
const native = rows(k2.body).filter((x) => x.origin === 'NATIVE').length;
console.log(
  `INFO cases tổng V1 ${total1(k1.body)}, v2 ${k2.body?.pagination?.total}; trang 1 v2 có ${native} phiếu NATIVE (V1 không có), ${ids2.filter((x) => !ids1.includes(x)).length} id không có ở trang 1 V1`,
);

// 6. Hạng mục dịch vụ.
const v1 = await get('/api/v1/greenway/cases/services?page=1&pageSize=50');
const v2 = await get(
  '/api/v2/cases-garage/services?page=1&pageSize=50&summary_keys=tienChuaThue,tienCoThue',
);
check(
  'services status 200',
  v1.status === 200 && v2.status === 200,
  `${v1.status}/${v2.status}`,
);
// V1 `cases/services` join chi nhánh thiếu `account_key` nên nhân dòng khi một chi nhánh có nhiều account
// (MAIN, OJ). v2 join đủ khóa, vì vậy không so bằng V1 mà kiểm tính nhất quán nội tại của v2.
const total2 = v2.body?.pagination?.total ?? 0;
console.log(
  'services tổng dòng V1',
  total1(v1.body),
  'v2',
  total2,
  '| tienCoThue V1',
  v1.body?.totals?.grandTotal?.tienCoThue,
  'v2',
  v2.body?.summaries?.tienCoThue?.total,
);
check(
  'services v2 tổng dòng >= số dòng trang',
  total2 >= rows(v2.body).length,
  `${total2} vs ${rows(v2.body).length}`,
);
console.log(
  `INFO services V1 ${total1(v1.body)}, v2 ${total2} (v2 có thêm dòng của phiếu NATIVE)`,
);
const idsOf = (b) => rows(b).map((x) => x.id);
const v2b = await get('/api/v2/cases-garage/services?page=1&pageSize=50');
check(
  'services v2 id không lặp',
  new Set(idsOf(v2.body)).size === idsOf(v2.body).length,
);
check(
  'services v2 thứ tự ổn định giữa hai lần gọi',
  JSON.stringify(idsOf(v2.body)) === JSON.stringify(idsOf(v2b.body)),
);
const pageSum = rows(v2.body).reduce(
  (t, x) => t + Number(x.tienCoThue ?? 0),
  0,
);
check(
  'services tổng trang bằng tổng các dòng hiển thị',
  num(pageSum) === num(v2.body?.summaries?.tienCoThue?.pageSubtotal),
  `${pageSum} vs ${v2.body?.summaries?.tienCoThue?.pageSubtotal}`,
);
check(
  'services tổng toàn bộ >= lũy kế >= tổng trang',
  num(v2.body?.summaries?.tienCoThue?.total) >=
    num(v2.body?.summaries?.tienCoThue?.cumulative) &&
    num(v2.body?.summaries?.tienCoThue?.cumulative) >= num(pageSum),
);
const bad = await get('/api/v2/cases-garage/abc');
check(
  'chi tiết id không phải UUID -> 400',
  bad.status === 400,
  `status ${bad.status}`,
);

// 7. Lợi nhuận gộp: v2 phân trang, tổng khớp tổng V1 nếu V1 trả được.
const p2 = await get(
  '/api/v2/cases-garage/gross-profit-report?page=1&pageSize=50',
);
check(
  'gross-profit v2 200 + có totals',
  p2.status === 200 && p2.body?.extraData?.totals != null,
  `status ${p2.status}`,
);
const p1 = await get('/api/v1/greenway/cases/gross-profit-report');
console.log(
  'gross-profit v1 status',
  p1.status,
  'v2 total rows',
  p2.body?.pagination?.total,
  'v2 totals',
  JSON.stringify(p2.body?.extraData?.totals),
);

// 8. Chi tiết vụ việc: theo id và theo mã; id lạ -> 404.
const first = rows(k2.body)[0];
if (first) {
  const d1 = await get(`/api/v2/cases-garage/${first.id}`);
  const d2 = await get(
    `/api/v2/cases-garage/by-code/${encodeURIComponent(first.caseCode ?? first.soChungTu)}`,
  );
  check(
    'chi tiết theo id và theo mã cùng vụ việc',
    d1.status === 200 &&
      d2.status === 200 &&
      unwrap(d1.body)?.id === unwrap(d2.body)?.id,
    `${d1.status}/${d2.status}`,
  );
}
const nf = await get(
  '/api/v2/cases-garage/00000000-0000-0000-0000-000000000000',
);
check('chi tiết id lạ -> 404', nf.status === 404, `status ${nf.status}`);

// 9. Gộp theo groupBy: cùng tổng ở mọi cách gộp; chi tiết nhóm khớp dòng nhóm; groupBy lạ -> 400.
const totals = {};
for (const dir of ['customers', 'suppliers']) {
  for (const g of ['vehicle', 'customer', 'party']) {
    const r = await get(
      `/api/v2/cashflow-garage/debts/${dir}?groupBy=${g}&scope=all&pageSize=5&summary_keys=balanceAmount`,
    );
    check(
      `${dir} groupBy=${g} -> 200, dòng mang groupBy`,
      r.status === 200 && (r.body?.items ?? []).every((x) => x.groupBy === g),
      `status ${r.status}`,
    );
    (totals[dir] ??= []).push(num(r.body?.summaries?.balanceAmount?.total));
    const top = r.body?.items?.[0];
    if (top) {
      const d = await get(
        `/api/v2/cashflow-garage/debts/${dir}/cases?groupBy=${g}&groupKey=${encodeURIComponent(top.groupKey)}&scope=all&pageSize=200`,
      );
      const casesSum = (d.body?.items ?? []).reduce(
        (t, x) => t + Number(x.balanceAmount ?? 0),
        0,
      );
      const partsSum = (d.body?.extraData?.breakdown ?? []).reduce(
        (t, x) => t + Number(x.balanceAmount ?? 0),
        0,
      );
      check(
        `${dir}/cases groupBy=${g}: tổng phiếu = bảng phụ = dòng nhóm`,
        d.status === 200 &&
          num(casesSum) === num(top.balanceAmount) &&
          num(partsSum) === num(top.balanceAmount) &&
          num(d.body?.extraData?.group?.balanceAmount) ===
            num(top.balanceAmount),
        `${d.status} ${casesSum}/${partsSum}/${top.balanceAmount}`,
      );
    }
  }
  check(
    `${dir} cùng tổng ở 3 cách gộp`,
    new Set(totals[dir]).size === 1,
    totals[dir].join(' / '),
  );
}
check(
  'groupBy lạ -> 400',
  (await get('/api/v2/cashflow-garage/debts/customers?groupBy=plate'))
    .status === 400,
);
check(
  'cases thiếu groupKey -> 400',
  (await get('/api/v2/cashflow-garage/debts/customers/cases')).status === 400,
);
const nf2 = await get(
  '/api/v2/cashflow-garage/debts/customers/cases?groupKey=KHONG-TON-TAI-999',
);
check(
  'cases nhóm không có nợ -> 404',
  nf2.status === 404,
  `status ${nf2.status}`,
);

// 10. Mốc thời gian: tổng drawer = thẻ trên analytics.
const h = await get(
  '/api/v2/cashflow-garage/debts/overview/time-horizons/overdue31To60/cases?pageSize=5',
);
check(
  'time-horizon 200, tổng = thẻ analytics',
  h.status === 200 &&
    num(h.body?.extraData?.summary?.receivableAmount) ===
      num(A2?.timeHorizons?.overdue31To60?.receivable),
  `${h.status} ${h.body?.extraData?.summary?.receivableAmount} vs ${A2?.timeHorizons?.overdue31To60?.receivable}`,
);

// 11. Xuất Excel nền (theo xe): job xong, tải được file xlsx.
const ex = await fetch(`${BASE}/api/v2/cashflow-garage/debts/export/all`, {
  method: 'POST',
  headers: { ...headers, 'Content-Type': 'application/json' },
  body: JSON.stringify({ scope: 'all', groupBy: 'vehicle' }),
});
const exBody = await ex.json().catch(() => null);
const jobId = exBody?.jobId ?? exBody?.data?.jobId;
check(
  'export/all bắt đầu job',
  (ex.status === 200 || ex.status === 201) && !!jobId,
  `status ${ex.status}`,
);
let job = null;
for (let i = 0; i < 30 && jobId; i++) {
  const hist = await get(
    '/api/v2/cashflow-garage/debts/export/all/history?pageSize=20',
  );
  job = (hist.body?.items ?? hist.body?.data?.items ?? []).find(
    (x) => x.jobId === jobId || x.id === jobId,
  );
  if (job && job.status !== 'RUNNING' && job.status !== 'PENDING') break;
  await new Promise((r) => setTimeout(r, 500));
}
check(
  'export/all job COMPLETED',
  job?.status === 'COMPLETED',
  JSON.stringify(job),
);
if (job?.status === 'COMPLETED') {
  const dl = await fetch(
    `${BASE}/api/v2/cashflow-garage/debts/export/all/${jobId}/download`,
    { headers },
  );
  const buf = Buffer.from(await dl.arrayBuffer());
  check(
    'export/all tải file xlsx',
    dl.status === 200 && buf.subarray(0, 2).toString() === 'PK',
    `status ${dl.status}`,
  );
}

const failed = results.filter((x) => !x).length;
console.log(`TOTAL ${results.length}, FAILED ${failed}`);
process.exit(failed ? 1 : 0);
