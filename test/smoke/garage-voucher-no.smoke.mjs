// Smoke cấp số phiếu Garage (KINDU-6469): nhiều người tạo phiếu cùng lúc thì mỗi phiếu một số, không lỗi.
// Năm loại: phiếu nhập mua hàng, phiếu nhập, xuất, điều chỉnh, điều chuyển kho. Chỉ tạo phiếu nháp rồi xóa mềm;
// phiếu nhập mua hàng cần đơn mua nên mỗi phiếu có một đơn thử riêng (chung đơn thì khóa đơn che mất lỗi), xong thì hủy đơn.
// CÓ GHI DB, chỉ DB dev/demo.
// Env: E2E_PASSWORD, SMOKE_DATABASE_URL (DB của đúng API đang chạy, chỉ để kiểm tên DB), GARAGE_VOUCHER_NO_WRITE=1,
// E2E_API_URL, E2E_ADMIN_EMAIL (mặc định ai-test-admin), SMOKE_EXPECT_DB (mặc định erp_demo).
import pg from 'pg';

import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
const DB_URL = process.env.SMOKE_DATABASE_URL;
const EXPECT_DB = process.env.SMOKE_EXPECT_DB ?? 'erp_demo';
const AT_ONCE = 10;
if (!PASSWORD || !DB_URL || process.env.GARAGE_VOUCHER_NO_WRITE !== '1') {
  console.error(
    'Cần E2E_PASSWORD, SMOKE_DATABASE_URL và GARAGE_VOUCHER_NO_WRITE=1 (smoke này ghi DB).',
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
const dbName = (await db.query('SELECT current_database() AS db')).rows[0].db;
await db.end();
if (dbName !== EXPECT_DB || /production/i.test(dbName)) {
  console.error(`DB thực tế là ${dbName}, khác ${EXPECT_DB}: dừng.`);
  process.exit(2);
}
console.log(`[DB] ${dbName} · API ${BASE}`);

const tag = String(Date.now()).slice(-8);
const today = new Date().toLocaleDateString('sv-SE', {
  timeZone: 'Asia/Ho_Chi_Minh',
});
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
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
      'Idempotency-Key': `smoke-voucherno-${tag}-${++keySeq}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await r.json().catch(() => null);
  return { status: r.status, data: json?.data ?? json };
}

const list = (r) => r.data?.items ?? r.data ?? [];
const warehouses = list(await api('GET', 'warehouses-garage'));
// Hai kho đang dùng bất kỳ: demo có chi nhánh chỉ có một kho nên cho phép khác chi nhánh
const [from, to] = warehouses.filter(
  (w) => w.isActive !== false && w.purpose !== 'TRANSIT',
);
const stock = { voucherDate: today, remarks: `Smoke cấp số ${tag}` };
const ORDERS = 'procurement-orders-garage';
const SUPPLIER =
  process.env.E2E_SUPPLIER_ID ?? '02c760ca-2a7c-454b-9c52-28712653062b';
const need = (label, r) => {
  if (r.status >= 300)
    throw new Error(`${label}: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
};
const orders = [];
/** Đơn mua đã phát hành, chưa có phiếu nhập nào. */
async function makeOrder() {
  const po = need(
    'đơn mua',
    await api('POST', ORDERS, {
      orderDate: today,
      supplierId: SUPPLIER,
      supplierName: `Smoke ${tag}`,
      lines: [
        {
          lineType: 'GOODS',
          itemName: `Smoke cấp số ${tag}`,
          qtyOrdered: 1,
          unitPrice: 1000,
        },
      ],
    }),
  );
  orders.push(po.id);
  await api('POST', `${ORDERS}/${po.id}/submit`, {});
  need('phát hành', await api('POST', `${ORDERS}/${po.id}/issue`, {}));
  return po.id;
}
const KINDS = [
  {
    name: 'Phiếu nhập mua hàng',
    path: 'garage-goods-receipts',
    no: 'receiptNo',
    perVoucher: async () => ({ garageProcurementOrderId: await makeOrder() }),
    body: {
      receiptDate: today,
      status: 'DRAFT',
      lines: [],
    },
  },
  ...['receipts', 'issues', 'adjustments'].map((kind) => ({
    name: `Phiếu kho ${kind}`,
    path: `inventory-movements-garage-${kind}`,
    no: 'voucherNo',
    body: stock,
  })),
  {
    name: 'Phiếu điều chuyển',
    path: 'inventory-movements-garage-transfers',
    no: 'voucherNo',
    body: {
      ...stock,
      branchId: from?.branchId,
      toBranchId: to?.branchId,
      fromWarehouseId: from?.id,
      toWarehouseId: to?.id,
    },
  },
];

for (const kind of KINDS) {
  const made = [];
  const create = async (extra = {}, own = {}) => {
    const r = await api('POST', kind.path, { ...kind.body, ...own, ...extra });
    if (r.status < 300) made.push(r.data);
    return r;
  };
  try {
    // Chuẩn bị xong hết rồi mới tạo phiếu, để các lệnh tạo phiếu thật sự chạy cùng lúc
    const own = [];
    for (let i = 0; i < AT_ONCE + 1; i += 1)
      own.push((await kind.perVoucher?.()) ?? {});
    const all = await Promise.all(
      Array.from({ length: AT_ONCE }, (_, i) => create({}, own[i])),
    );
    const bad = all.filter((r) => r.status >= 300);
    const numbers = new Set(made.map((d) => d[kind.no]).filter(Boolean));
    check(
      `${kind.name}: ${AT_ONCE} phiếu cùng lúc, đủ ${AT_ONCE} số khác nhau`,
      !bad.length && numbers.size === AT_ONCE,
      bad.length
        ? JSON.stringify(bad[0]).slice(0, 200)
        : `${[...numbers].sort()[0]} … ${[...numbers].sort().at(-1)}`,
    );
    const typed = `SMK-${tag}-${KINDS.indexOf(kind)}`;
    const first = await create({ [kind.no]: typed }, own[AT_ONCE]);
    check(
      `${kind.name}: giữ số tự gõ`,
      first.status < 300 && first.data?.[kind.no] === typed,
      String(first.status),
    );
    const again = await create({ [kind.no]: typed }, own[AT_ONCE]);
    check(
      `${kind.name}: gõ số đã có thì báo 409`,
      again.status === 409 && JSON.stringify(again.data).includes(typed),
      String(again.status),
    );
  } finally {
    const gone = await Promise.all(
      made.map((d) => api('DELETE', `${kind.path}/${d.id}`)),
    );
    check(
      `${kind.name}: dọn ${made.length} phiếu nháp`,
      gone.every((r) => r.status < 300),
    );
  }
}
const cancelled = await Promise.all(
  orders.map((id) =>
    api('POST', `${ORDERS}/${id}/cancel`, { reason: 'dọn smoke cấp số' }),
  ),
);
check(
  `Dọn ${orders.length} đơn mua thử`,
  cancelled.every((r) => r.status < 300),
);
console.log(failed ? `${failed} FAIL` : 'Tất cả PASS');
process.exit(failed ? 1 : 0);
