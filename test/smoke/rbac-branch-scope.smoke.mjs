// Smoke phân quyền theo chi nhánh (rbac_permissions.conditions.branchIds) trên API đang chạy, không qua UI.
// Cấu hình qua biến môi trường (xem erp-api/.agents/skills/erp-e2e-api-smoke/SKILL.md):
//   E2E_API_URL       (mặc định suy từ PORT trong erp-api/.env, xem e2e-ports.mjs)
//   E2E_ADMIN_EMAIL   (mặc định ai-test-admin@example.com)
//   E2E_PASSWORD      (BẮT BUỘC, mật khẩu tài khoản ai-test-*)
//   SMOKE_BRANCH_CODE (mặc định ĐT), SMOKE_OTHER_BRANCH_CODE (mặc định PQ)
// Tạo vai trò `SMOKE branch scope <tag>` và tài khoản `ai-test-branch-<tag>@example.com`; cuối bài xóa vai trò,
// vô hiệu hóa tài khoản. Không ghi dữ liệu nghiệp vụ. Chỉ chạy trên staging/dev. KHÔNG chạy trên DB production.
// Chạy: bun run test:smoke:rbac-branch-scope
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD) {
  console.error('Thiếu E2E_PASSWORD.');
  process.exit(2);
}
const CODE = process.env.SMOKE_BRANCH_CODE ?? 'ĐT';
const OTHER = process.env.SMOKE_OTHER_BRANCH_CODE ?? 'PQ';
const tag = Date.now();
const results = [];
const check = (step, pass, detail = '') => {
  results.push({ step, pass, detail: String(detail).slice(0, 90) });
};

async function raw(path, method, token, body, headers = {}) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try {
    data = await r.json();
  } catch {
    data = null;
  }
  return { status: r.status, data };
}
const login = async (email) => {
  const res = await raw('/api/v2/auth-sessions/login', 'POST', null, {
    email,
    password: PASSWORD,
  });
  return res.status === 200 ? res.data.data.accessToken : null;
};
const itemsOf = (res) => res.data?.items ?? res.data?.data?.items ?? [];
const totalOf = (res) =>
  res.data?.pagination?.total ?? res.data?.data?.pagination?.total ?? null;
const branchIdsOf = (row) =>
  row.branchIds ?? (row.branchId ? [row.branchId] : []);

const admin = await login(ADMIN_EMAIL);
if (!admin) {
  console.error('Đăng nhập admin thất bại.');
  process.exit(2);
}

const branches = itemsOf(
  await raw('/api/v2/branches?pageSize=200', 'GET', admin),
);
const scoped = branches.find((b) => b.code === CODE);
const other = branches.find((b) => b.code === OTHER);
if (!scoped || !other) {
  console.error(`Không tìm thấy chi nhánh ${CODE} hoặc ${OTHER}.`);
  process.exit(2);
}
const H = (id) => ({ 'x-erp-branch-id': id });

let roleId = null;
let userId = null;
try {
  const role = await raw('/api/v2/rbac-roles', 'POST', admin, {
    name: `SMOKE branch scope ${tag}`,
    description: 'Tạo bởi rbac-branch-scope.smoke.mjs',
  });
  roleId = role.data?.id ?? role.data?.data?.id;
  check('tạo vai trò', !!roleId, role.status);

  const conditions = { branchIds: [scoped.id] };
  const resources = [
    'employees',
    'invoices',
    'invoice_debts',
    'bank_statements',
    'cash_statements',
    'journal_entries',
  ];
  const permissions = resources.flatMap((resource) =>
    ['read', 'create', 'update'].map((action) => ({
      resource,
      action,
      conditions,
    })),
  );
  const saved = await raw(
    `/api/v2/rbac-roles/${roleId}/permissions`,
    'PATCH',
    admin,
    { permissions },
  );
  check('lưu quyền kèm conditions.branchIds', saved.status < 300, saved.status);
  const readBack = await raw(
    `/api/v2/rbac-roles/${roleId}/permissions`,
    'GET',
    admin,
  );
  const back =
    readBack.data?.permissions ?? readBack.data?.data ?? readBack.data ?? [];
  check(
    'đọc lại quyền còn nguyên conditions',
    Array.isArray(back) &&
      back.length === permissions.length &&
      back.every((p) => p.conditions?.branchIds?.[0] === scoped.id),
    Array.isArray(back) ? back.length : typeof back,
  );

  const bad = await raw(
    `/api/v2/rbac-roles/${roleId}/permissions`,
    'PATCH',
    admin,
    {
      permissions: [
        {
          resource: 'invoices',
          action: 'read',
          conditions: { branchIds: CODE },
        },
      ],
    },
  );
  const afterBad = await raw(
    `/api/v2/rbac-roles/${roleId}/permissions`,
    'GET',
    admin,
  );
  const kept =
    afterBad.data?.permissions ?? afterBad.data?.data ?? afterBad.data ?? [];
  check(
    'lưu branchIds sai kiểu bị 400 và quyền cũ còn nguyên',
    bad.status === 400 &&
      Array.isArray(kept) &&
      kept.length === permissions.length,
    `${bad.status} / ${Array.isArray(kept) ? kept.length : '?'}`,
  );

  const email = `ai-test-branch-${tag}@example.com`;
  const user = await raw('/api/v2/users-management', 'POST', admin, {
    email,
    password: PASSWORD,
  });
  userId = user.data?.id ?? user.data?.data?.id;
  check('tạo tài khoản ai-test-branch', !!userId, user.status);
  const assigned = await raw(
    `/api/v2/rbac-roles/${roleId}/users`,
    'PATCH',
    admin,
    {
      userIds: [userId],
    },
  );
  check('gán vai trò', assigned.status < 300, assigned.status);

  const token = await login(email);
  check('đăng nhập tài khoản giới hạn', !!token);

  const me = await raw('/api/v2/auth-sessions/profile', 'GET', token);
  const mine = me.data?.data?.permissions ?? me.data?.permissions ?? [];
  check(
    'profile trả conditions.branchIds cho web',
    mine.length > 0 &&
      mine.every((p) => p.conditions?.branchIds?.[0] === scoped.id),
    `${me.status} / ${mine.length}`,
  );

  // ---- Hóa đơn ----
  const invAdminAll = await raw(
    '/api/v2/invoices?page=1&pageSize=5',
    'GET',
    admin,
  );
  const invAdminScoped = await raw(
    '/api/v2/invoices?page=1&pageSize=5',
    'GET',
    admin,
    undefined,
    H(scoped.id),
  );
  const invUser = await raw(
    '/api/v2/invoices?page=1&pageSize=50',
    'GET',
    token,
  );
  check(
    'hóa đơn: tài khoản giới hạn đọc được danh sách',
    invUser.status === 200,
    invUser.status,
  );
  check(
    `hóa đơn: mọi dòng thuộc ${CODE}`,
    itemsOf(invUser).length > 0 &&
      itemsOf(invUser).every((r) => branchIdsOf(r).includes(scoped.id)),
    itemsOf(invUser).length,
  );
  check(
    'hóa đơn: tổng của tài khoản giới hạn bằng tổng admin lọc cùng chi nhánh',
    totalOf(invUser) !== null && totalOf(invUser) === totalOf(invAdminScoped),
    `${totalOf(invUser)} / ${totalOf(invAdminScoped)}`,
  );
  check(
    'hóa đơn: admin không bị ảnh hưởng (thấy nhiều hơn một chi nhánh)',
    totalOf(invAdminAll) > totalOf(invAdminScoped),
    `${totalOf(invAdminAll)} > ${totalOf(invAdminScoped)}`,
  );
  const invOtherHeader = await raw(
    '/api/v2/invoices?page=1&pageSize=5',
    'GET',
    token,
    undefined,
    H(other.id),
  );
  check(
    `hóa đơn: gửi header ${OTHER} bị 403`,
    invOtherHeader.status === 403,
    invOtherHeader.status,
  );

  const otherInv = itemsOf(
    await raw(
      '/api/v2/invoices?page=1&pageSize=50',
      'GET',
      admin,
      undefined,
      H(other.id),
    ),
  ).find((r) => !branchIdsOf(r).includes(scoped.id));
  const ownInv = itemsOf(invUser)[0];
  if (otherInv) {
    const res = await raw(`/api/v2/invoices/${otherInv.id}`, 'GET', token);
    check(
      `hóa đơn: mở hóa đơn ${OTHER} theo id bị 403`,
      res.status === 403,
      res.status,
    );
    const bulk = await raw('/api/v2/invoices/bulk-set-notes', 'PATCH', token, {
      ids: [otherInv.id],
      notes: 'smoke',
    });
    check(
      `hóa đơn: sửa hàng loạt hóa đơn ${OTHER} bị 403`,
      bulk.status === 403,
      bulk.status,
    );
    const att = await raw(
      `/api/v2/invoices/${otherInv.id}/attachments`,
      'GET',
      token,
    );
    check(
      `hóa đơn: tệp đính kèm của hóa đơn ${OTHER} bị 403`,
      att.status === 403,
      att.status,
    );
  } else {
    check(`hóa đơn: có hóa đơn ${OTHER} để thử`, false, 'không có dữ liệu');
  }
  if (ownInv) {
    const res = await raw(`/api/v2/invoices/${ownInv.id}`, 'GET', token);
    check(
      `hóa đơn: mở hóa đơn ${CODE} theo id được`,
      res.status === 200,
      res.status,
    );
    const graph = await raw(
      `/api/v2/invoices/${ownInv.id}/traceability`,
      'GET',
      token,
    );
    const graphNodes = graph.data?.nodes ?? graph.data?.data?.nodes ?? [];
    check(
      'hóa đơn: sơ đồ chứng từ liên kết của hóa đơn mình 200, nút bị che không lộ số tiền',
      graph.status === 200 &&
        graphNodes
          .filter((n) => n.restricted)
          .every((n) => n.amount === null && n.partnerName === null),
      `${graph.status} nút=${graphNodes.length} che=${graphNodes.filter((n) => n.restricted).length}`,
    );
  }
  const stats = await raw('/api/v2/invoices/stats', 'GET', token);
  check('hóa đơn: stats 200', stats.status === 200, stats.status);
  const lines = await raw(
    '/api/v2/invoices/lines?page=1&pageSize=5',
    'GET',
    token,
  );
  const linesAdmin = await raw(
    '/api/v2/invoices/lines?page=1&pageSize=5',
    'GET',
    admin,
  );
  check(
    'dòng hóa đơn: đọc được và ít hơn toàn công ty',
    lines.status === 200 &&
      totalOf(lines) !== null &&
      totalOf(lines) < totalOf(linesAdmin),
    `${lines.status} ${totalOf(lines)} / ${totalOf(linesAdmin)}`,
  );
  const lineItems = await raw(
    '/api/v2/invoices/lines/items?page=1&pageSize=5',
    'GET',
    token,
  );
  check(
    'dòng hóa đơn theo mặt hàng 200',
    lineItems.status === 200,
    lineItems.status,
  );
  if (otherInv) {
    const zip = await raw('/api/v2/invoices/files/zip/preview', 'POST', token, {
      types: ['pdf'],
      ids: [otherInv.id],
    });
    check(
      `zip: hóa đơn ${OTHER} không lọt vào bản xem trước`,
      zip.status === 200 &&
        (zip.data?.invoiceCount ?? zip.data?.data?.invoiceCount) === 0,
      `${zip.status} ${JSON.stringify(zip.data).slice(0, 60)}`,
    );
    const sync = await raw(
      `/api/v2/invoices/${otherInv.id}/sync-detail`,
      'POST',
      token,
    );
    check(
      `đồng bộ chi tiết hóa đơn ${OTHER} bị 403`,
      sync.status === 403,
      sync.status,
    );
  }
  const exportHistory = await raw(
    '/api/v2/invoices/lines/export/history',
    'GET',
    token,
  );
  check(
    'xuất dòng hóa đơn: lịch sử 200',
    exportHistory.status === 200,
    exportHistory.status,
  );
  const suggestions = await raw(
    '/api/v2/invoices/adjustment-matches/suggestions',
    'GET',
    token,
  );
  check(
    'route giữ chặn (ghép hóa đơn điều chỉnh) bị 403',
    suggestions.status === 403,
    suggestions.status,
  );
  const branchList = await raw(
    '/api/v2/branches?pageSize=100',
    'GET',
    token,
    undefined,
    {
      ...H(scoped.id),
      'x-erp-branch-strict': '1',
    },
  );
  check(
    `chi nhánh: trang đang khóa chỉ nhận ${CODE}`,
    itemsOf(branchList).length === 1 && itemsOf(branchList)[0].id === scoped.id,
    itemsOf(branchList).length,
  );
  const branchAll = await raw('/api/v2/branches?pageSize=100', 'GET', admin);
  check(
    'chi nhánh: không khóa thì vẫn đủ danh sách',
    itemsOf(branchAll).length > 1,
    itemsOf(branchAll).length,
  );
  const debts = await raw(
    '/api/v1/erp-invoices/debts?page=1&pageSize=5',
    'GET',
    token,
  );
  check(
    'công nợ: danh sách 200 (guard ép branch_id)',
    debts.status === 200,
    debts.status,
  );
  const debtsOther = await raw(
    `/api/v1/erp-invoices/debts?page=1&pageSize=5&branch_id=${other.id}`,
    'GET',
    token,
  );
  check(
    `công nợ: ?branch_id=${OTHER} bị 403`,
    debtsOther.status === 403,
    debtsOther.status,
  );
  const debtDetail = await raw(
    '/api/v1/erp-invoices/debts/0000000000/invoices',
    'GET',
    token,
  );
  check(
    'route chưa rà (chi tiết công nợ theo MST) bị 403',
    debtDetail.status === 403,
    debtDetail.status,
  );
  const DEBT_KEYS = 'summary_keys=totalAmount,balanceAmount';
  const debtsV2 = await raw(
    `/api/v2/invoice-debts-finance?page=1&pageSize=5&${DEBT_KEYS}`,
    'GET',
    token,
  );
  const debtsV2Scoped = await raw(
    `/api/v2/invoice-debts-finance?page=1&pageSize=5&${DEBT_KEYS}`,
    'GET',
    admin,
    undefined,
    H(scoped.id),
  );
  const debtsV2All = await raw(
    `/api/v2/invoice-debts-finance?page=1&pageSize=5&${DEBT_KEYS}`,
    'GET',
    admin,
  );
  const debtTotal = (res) => res.data?.summaries?.totalAmount?.total;
  check(
    'công nợ V2: danh sách 200 (guard ép chi nhánh)',
    debtsV2.status === 200 && totalOf(debtsV2) > 0,
    `${debtsV2.status}, ${totalOf(debtsV2)} đối tác`,
  );
  check(
    `công nợ V2: người giới hạn chỉ thấy số liệu ${CODE}`,
    totalOf(debtsV2) === totalOf(debtsV2Scoped) &&
      debtTotal(debtsV2) === debtTotal(debtsV2Scoped) &&
      totalOf(debtsV2) < totalOf(debtsV2All),
    `${totalOf(debtsV2)}/${totalOf(debtsV2Scoped)}/${totalOf(debtsV2All)}`,
  );
  const debtsV2Other = await raw(
    '/api/v2/invoice-debts-finance?page=1&pageSize=5',
    'GET',
    token,
    undefined,
    H(other.id),
  );
  check(
    `công nợ V2: chi nhánh ${OTHER} bị 403`,
    debtsV2Other.status === 403,
    debtsV2Other.status,
  );
  const debtsV2Options = await raw(
    '/api/v2/invoice-debts-finance/column-options?column=partnerName&pageSize=5',
    'GET',
    token,
  );
  const ledgerPath =
    '/api/v2/invoice-debts-finance/ledger-lines?partner_key=UNASSIGNED&pageSize=50';
  const ledgerV2 = await raw(ledgerPath, 'GET', token);
  check(
    `công nợ V2: sổ chi tiết 131 chỉ có dòng của ${CODE}`,
    ledgerV2.status === 200 &&
      itemsOf(ledgerV2).every((r) => r.branchId === scoped.id),
    `${ledgerV2.status}, ${itemsOf(ledgerV2).length} dòng`,
  );
  const ledgerV2Other = await raw(
    ledgerPath,
    'GET',
    token,
    undefined,
    H(other.id),
  );
  check(
    `công nợ V2: sổ chi tiết chi nhánh ${OTHER} bị 403`,
    ledgerV2Other.status === 403,
    ledgerV2Other.status,
  );
  const debtsV2Grouped = await raw(
    `/api/v2/invoice-debts-finance?page=1&pageSize=5&group_links=1&${DEBT_KEYS}`,
    'GET',
    token,
  );
  check(
    'công nợ V2: xem gộp theo nhóm liên kết giữ nguyên tổng và không nhiều dòng hơn',
    debtsV2Grouped.status === 200 &&
      debtTotal(debtsV2Grouped) === debtTotal(debtsV2) &&
      totalOf(debtsV2Grouped) <= totalOf(debtsV2),
    `${debtsV2Grouped.status}, ${totalOf(debtsV2Grouped)}/${totalOf(debtsV2)} dòng`,
  );
  check(
    'công nợ V2: column-options 200',
    debtsV2Options.status === 200 && itemsOf(debtsV2Options).length > 0,
    debtsV2Options.status,
  );

  // ---- Nhân sự ----
  const emp = await raw('/api/v2/employees?page=1&pageSize=50', 'GET', token);
  check('nhân sự: đọc được danh sách', emp.status === 200, emp.status);
  check(
    `nhân sự: mọi dòng thuộc ${CODE}`,
    itemsOf(emp).every((r) => branchIdsOf(r).includes(scoped.id)),
    itemsOf(emp).length,
  );
  const empOther = await raw(
    `/api/v2/employees?page=1&pageSize=5&branchId=${other.id}`,
    'GET',
    token,
  );
  check(
    `nhân sự: ?branchId=${OTHER} bị 403`,
    empOther.status === 403,
    empOther.status,
  );
  const empCreate = await raw('/api/v2/employees', 'POST', token, {
    fullName: `Smoke ${tag}`,
    branchIds: [other.id],
  });
  check(
    `nhân sự: tạo nhân viên gán ${OTHER} bị 403`,
    empCreate.status === 403,
    empCreate.status,
  );

  // ---- Bút toán ----
  const je = await raw(
    '/api/v2/journal-entries-finance?page=1&pageSize=50',
    'GET',
    token,
  );
  check('bút toán: đọc được danh sách', je.status === 200, je.status);
  check(
    `bút toán: lọc chặt, mọi dòng thuộc ${CODE} (không kèm bút toán chưa gán)`,
    itemsOf(je).every((r) => branchIdsOf(r).includes(scoped.id)),
    itemsOf(je).length,
  );

  // ---- Sao kê, quỹ, thu chi ----
  const cf = await raw(
    '/api/v2/cashflow-vouchers-management?page=1&pageSize=50',
    'GET',
    token,
  );
  check('thu chi: đọc được danh sách', cf.status === 200, cf.status);
  check(
    `thu chi: mọi dòng thuộc ${CODE}`,
    itemsOf(cf).every((r) => branchIdsOf(r).includes(scoped.id)),
    itemsOf(cf).length,
  );
  const banks = await raw(
    '/api/v2/cashflow-vouchers-management/bank-accounts',
    'GET',
    token,
  );
  check(
    'thu chi: danh sách tài khoản ngân hàng 200',
    banks.status === 200,
    banks.status,
  );
  const allBanks = await raw(
    '/api/v2/cashflow-vouchers-management/bank-accounts',
    'GET',
    admin,
  );
  const listOf = (res) =>
    Array.isArray(res.data) ? res.data : (res.data?.data ?? itemsOf(res));
  const otherBank = listOf(allBanks).find(
    (a) => a.branchId && a.branchId !== scoped.id,
  );
  const ownBank = listOf(banks)[0];
  check(
    `thu chi: tài khoản ngân hàng chỉ của ${CODE}`,
    listOf(banks).every((a) => a.branchId === scoped.id),
    listOf(banks).length,
  );
  if (otherBank) {
    const bal = await raw(
      `/api/v2/cashflow-vouchers-management/bank-account-balances?bankAccountId=${otherBank.id}`,
      'GET',
      token,
    );
    check(
      'thu chi: số dư đầu kỳ của tài khoản chi nhánh khác bị 403',
      bal.status === 403,
      bal.status,
    );
    const gaps = await raw(
      `/api/v2/cashflow-vouchers-management/import/gaps?bankAccountId=${otherBank.id}`,
      'GET',
      token,
    );
    check(
      'thu chi: khoảng thiếu sao kê của tài khoản chi nhánh khác bị 403',
      gaps.status === 403,
      gaps.status,
    );
  } else {
    check(
      'thu chi: có tài khoản chi nhánh khác để thử',
      false,
      'không có dữ liệu',
    );
  }
  if (ownBank) {
    const bal = await raw(
      `/api/v2/cashflow-vouchers-management/bank-account-balances?bankAccountId=${ownBank.id}`,
      'GET',
      token,
    );
    check(
      'thu chi: số dư đầu kỳ của tài khoản mình 200',
      bal.status === 200,
      bal.status,
    );
  }
  const cfExport = await raw(
    '/api/v2/cashflow-vouchers-management/export/excel/background/history',
    'GET',
    token,
  );
  check(
    'thu chi: lịch sử xuất file 200',
    cfExport.status === 200,
    cfExport.status,
  );
  const files = await raw(
    '/api/v2/cashflow-vouchers-management/statement-files?page=1&pageSize=5',
    'GET',
    token,
  );
  check('thu chi: file sao kê 200', files.status === 200, files.status);
  const b03Year = new Date().getFullYear();
  const b03Other = await raw(
    `/api/v2/cashflow-vouchers-management/reports/b03?year=${b03Year}&branchId=${other.id}`,
    'GET',
    token,
  );
  check(
    'thu chi: B03 với ?branchId chi nhánh khác bị 403',
    b03Other.status === 403,
    b03Other.status,
  );
  const b03Own = await raw(
    `/api/v2/cashflow-vouchers-management/reports/b03?year=${b03Year}`,
    'GET',
    token,
  );
  check(
    'thu chi: B03 của chi nhánh mình 200',
    b03Own.status === 200,
    b03Own.status,
  );
  if (otherBank) {
    // Bị chặn trước khi ghi nên không để lại dữ liệu.
    const manual = await raw(
      '/api/v2/cashflow-vouchers-management/manual',
      'POST',
      token,
      {
        sourceType: 'BANK',
        bankAccountId: otherBank.id,
        transactedAt: new Date().toISOString(),
        direction: 'IN',
        amount: 1000,
        description: 'smoke rbac-branch-scope',
      },
    );
    check(
      'thu chi: tạo tay trên tài khoản chi nhánh khác bị 403',
      manual.status === 403,
      manual.status,
    );
  }

  // ---- Báo cáo tài chính ----
  const year = new Date().getFullYear();
  const tb = await raw(
    `/api/v2/financial-statements-finance/trial-balance?dateFrom=${year}-01-01&dateTo=${year}-12-31`,
    'GET',
    token,
  );
  check(
    'báo cáo: bảng cân đối phát sinh không bị 403',
    tb.status !== 403,
    tb.status,
  );
  const tbOther = await raw(
    `/api/v2/financial-statements-finance/trial-balance?dateFrom=${year}-01-01&dateTo=${year}-12-31&branchId=${other.id}`,
    'GET',
    token,
  );
  check(
    `báo cáo: ?branchId=${OTHER} bị 403`,
    tbOther.status === 403,
    tbOther.status,
  );
} finally {
  if (roleId) {
    const del = await raw(`/api/v2/rbac-roles/${roleId}`, 'DELETE', admin);
    check('dọn: xóa vai trò', del.status < 300, del.status);
  }
  if (userId) {
    const off = await raw(
      `/api/v2/users-management/${userId}/deactivate`,
      'POST',
      admin,
    );
    check('dọn: vô hiệu hóa tài khoản', off.status < 300, off.status);
  }
}

console.table(results);
const failed = results.filter((r) => !r.pass);
console.log(
  failed.length
    ? `FAIL ${failed.length}/${results.length}`
    : `ALL ${results.length} CHECKS PASSED`,
);
process.exit(failed.length ? 1 : 0);
