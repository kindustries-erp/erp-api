// Smoke mã hàng tự sinh và dịch vụ gia công ngoài (GCN): `api/v2/items-garage`, `api/v2/cases-garage`.
// Chỉ chạy trên staging/dev, KHÔNG production. Env: E2E_API_URL (mặc định suy từ PORT), E2E_PASSWORD (bắt buộc),
// E2E_TAO_EMAIL (mặc định ai-test-admin), E2E_KGARA_CASE_CODE (phiếu KGara có GCN, mặc định GR-PDV2607-0065).
// Cuối script xóa mềm mã hàng, phiếu và khách đã tạo (số thứ tự mã đã cấp không dùng lại).
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_TAO_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
const KGARA_CODE = process.env.E2E_KGARA_CASE_CODE ?? 'GR-PDV2607-0065';
if (!PASSWORD) {
  console.error('Thiếu E2E_PASSWORD.');
  process.exit(2);
}
const tag = Date.now();
const results = [];
const check = (name, ok, detail) => {
  results.push(ok);
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` :: ${JSON.stringify(detail)?.slice(0, 400)}`}`,
  );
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

async function api(method, path, body) {
  const r = await fetch(`${BASE}/api/v2${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => null);
  return { status: r.status, ok: r.ok, data, d: data?.data ?? data };
}

const itemIds = [];
const newItem = async (body) => {
  const r = await api('POST', '/items-garage', {
    itemName: `Smoke GCN ${tag}`,
    ...body,
  });
  if (r.ok && r.d?.id) itemIds.push(r.d.id);
  return r;
};
const seq = (r, prefix) =>
  Number(r.d?.itemCode?.match(new RegExp(`^${prefix}-(\\d{6})$`))?.[1] ?? NaN);
let caseId = null;
let customerId = null;

try {
  // 1. Mã tự sinh theo loại
  const dv = await Promise.all(
    [1, 2, 3].map((n) =>
      newItem({
        itemName: `Smoke GCN ${tag} ${n}`,
        itemType: 'DV',
        isOutsourced: true,
        purchasePrice: 500000,
      }),
    ),
  );
  const dvSeq = dv.map((r) => seq(r, 'DV')).sort((a, b) => a - b);
  check(
    'DV: ba lần tạo cùng lúc ra ba mã DV-xxxxxx liên tiếp, giữ dấu GCN',
    dvSeq[1] === dvSeq[0] + 1 &&
      dvSeq[2] === dvSeq[0] + 2 &&
      dv.every((r) => r.d.isOutsourced === true),
    dv.map((r) => r.data),
  );
  const pt = await newItem({ itemType: 'PT', isOutsourced: true });
  check(
    'PT: nối dãy HH-xxxxxx, không nhận dấu GCN',
    seq(pt, 'HH') > 0 && pt.d.isOutsourced === false,
    pt.data,
  );
  const vt = await newItem({ itemType: 'VT' });
  check('VT: ra mã VT-xxxxxx', seq(vt, 'VT') > 0, vt.data);
  const noType = await newItem({});
  check('không mã, không loại -> 400', noType.status === 400, noType.data);
  const dup = await newItem({ itemCode: dv[0].d?.itemCode, itemType: 'DV' });
  check('gõ tay mã đã có -> 409', dup.status === 409, dup.data);
  const toPt = await api('PATCH', `/items-garage/${dv[0].d?.id}`, {
    itemType: 'VT',
  });
  check(
    'đổi loại khỏi DV thì bỏ dấu GCN, mã giữ nguyên',
    toPt.d?.isOutsourced === false && toPt.d?.itemCode === dv[0].d?.itemCode,
    toPt.data,
  );

  // 2. Phiếu nhập tay: tiền GCN là giá vốn của dòng, vào chi phí đúng một lần
  const created = await api('POST', '/cases-garage', {
    licensePlate: `GCN-${tag % 100000}`,
    customerName: 'Smoke GCN',
    customerPhone: `09${String(tag).slice(-8)}`,
    services: [
      {
        productTypeCode: 'DV',
        productName: 'Thay loa trần',
        quantity: 1,
        unitPrice: 4873120,
        partsCost: 2200000,
        isOutsourced: true,
      },
      {
        productTypeCode: 'DV',
        productName: 'Công bảo dưỡng',
        quantity: 1,
        unitPrice: 560000,
      },
      {
        productTypeCode: 'PT',
        productName: 'Lọc nhớt',
        quantity: 1,
        unitPrice: 600000,
        partsCost: 300000,
        isOutsourced: true,
      },
    ],
  });
  caseId = created.d?.id;
  customerId = created.d?.customerId;
  check('tạo phiếu có dòng GCN', created.ok && !!caseId, created.data);
  const detail = await api('GET', `/cases-garage/${caseId}`);
  check(
    'chi tiết: chỉ dòng dịch vụ đã đánh dấu có tiền GCN 2.200.000',
    JSON.stringify(
      detail.d?.services?.map((s) => [s.isOutsourced, s.outsourceCost]),
    ) ===
      JSON.stringify([
        [true, 2200000],
        [false, null],
        [false, null],
      ]) && detail.d?.unallocatedOutsourceCost === 0,
    detail.d?.services,
  );
  for (const status of ['IN_PROGRESS', 'COMPLETED'])
    await api('PATCH', `/cases-garage/${caseId}/status`, { status });
  const done = await api('GET', `/cases-garage/${caseId}`);
  check(
    'kết thúc phiếu: chi phí 2.500.000, lãi 3.533.120',
    done.d?.cost === 2500000 && done.d?.profit === 3533120,
    { cost: done.d?.cost, profit: done.d?.profit },
  );

  // 3. Phiếu KGara: tiền GCN đọc từ bút toán, gắn đúng dòng
  const list = await api('GET', `/cases-garage?search=${KGARA_CODE}`);
  const kgara = list.data?.items?.find((c) => c.caseCode === KGARA_CODE);
  if (!kgara) console.log(`SKIP phiếu KGara ${KGARA_CODE} không có ở DB này`);
  else {
    const k = await api('GET', `/cases-garage/${kgara.id}`);
    const gcn = k.d?.services?.filter((s) => s.isOutsourced) ?? [];
    check(
      `KGara ${KGARA_CODE}: có dòng GCN kèm tiền, không còn phần chưa gắn`,
      gcn.length > 0 &&
        gcn.every((s) => s.outsourceCost > 0) &&
        k.d.unallocatedOutsourceCost === 0,
      gcn,
    );
    console.log(
      `INFO ${gcn.map((s) => `${s.description}: ${s.outsourceCost}`).join('; ')}`,
    );
  }
} finally {
  const gone = await Promise.all([
    ...itemIds.map((id) => api('DELETE', `/items-garage/${id}`)),
    ...(caseId ? [api('DELETE', `/cases-garage/${caseId}`)] : []),
  ]);
  if (customerId)
    gone.push(await api('DELETE', `/customers-garage/${customerId}`));
  check(
    'dọn dữ liệu thử',
    gone.every((r) => r.ok),
    gone.filter((r) => !r.ok).map((r) => [r.status, r.data]),
  );
}
const failed = results.filter((ok) => !ok).length;
console.log(`${results.length - failed}/${results.length} PASS`);
process.exit(failed ? 1 : 0);
