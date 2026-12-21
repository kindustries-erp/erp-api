// Smoke hóa đơn nháp Viettel SInvoice của phiếu dịch vụ garage (`api/v2/cases-garage/:id/einvoice-drafts`).
// Chỉ chạy trên staging/dev, KHÔNG production. Env: E2E_API_URL (mặc định suy từ PORT), E2E_PASSWORD (bắt buộc),
// E2E_TAO_EMAIL (mặc định ai-test-admin).
// Phần gọi Viettel thật chỉ chạy khi E2E_SINVOICE_LIVE=1. Đặt cờ này CHỈ khi tiến trình API đang chạy với env
// SINVOICE_* của tài khoản test Viettel (SINVOICE_SUPPLIER_TAX_CODE=0100109106-xxx, SINVOICE_APP_KID, SINVOICE_API_KEY,
// SINVOICE_TEMPLATE_CODE/INVOICE_SERIES theo tài khoản, vd 509: 1/337 + K26TGZ), vì nháp sẽ được tạo thật trên Viettel.
// Cuối script xóa mềm phiếu và khách đã tạo.
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_TAO_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
const LIVE = process.env.E2E_SINVOICE_LIVE === '1';
if (!PASSWORD) {
  console.error('Thiếu E2E_PASSWORD.');
  process.exit(2);
}
const tag = Date.now();
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` :: ${detail}`}`);
};
const short = (v) => JSON.stringify(v)?.slice(0, 300);

const login = await fetch(`${BASE}/api/v2/auth-sessions/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
});
if (![200, 201].includes(login.status)) {
  console.error(`login -> ${login.status}`);
  process.exit(1);
}
const token = (await login.json()).data?.accessToken;
const authH = { Authorization: `Bearer ${token}` };

async function api(method, path, body) {
  const r = await fetch(`${BASE}/api/v2/cases-garage${path}`, {
    method,
    headers: { ...authH, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try {
    data = await r.json();
  } catch {
    data = null;
  }
  return { status: r.status, data, d: data?.data ?? data };
}
const msg = (r) => String(r.data?.message ?? r.d?.message ?? '');

const caseIds = [];
const customerIds = new Set();
async function createCase(suffix, quote) {
  const r = await api('POST', '', {
    licensePlate: `EIV-${suffix}-${tag % 10000}`,
    customerName: 'Smoke HĐ nháp',
    customerPhone: `09${String(tag + suffix.length).slice(-8)}`,
    customerIdentityNumber: '079123456789',
    payerName: 'Bảo hiểm Smoke',
    insurerTaxCode: '0100110768',
    // Viettel bắt địa chỉ người mua khi có MST.
    insurerAddress: 'Tầng 5, 15 Láng Hạ, Hà Nội',
    services: [
      {
        productTypeCode: 'DV',
        productName: 'Công sơn cản',
        quantity: 1,
        unitPrice: 1000000,
        taxRate: 8,
      },
      {
        productTypeCode: 'PT',
        productName: 'Đèn pha',
        quantity: 2,
        unitPrice: 1500000,
        taxRate: 10,
      },
    ],
    quote,
  });
  if (r.d?.id) caseIds.push(r.d.id);
  if (r.d?.customerId) customerIds.add(r.d.customerId);
  return r;
}

// 1. Phiếu đã kết thúc nhưng không muốn xuất hóa đơn: không có vai trò nào, tạo nháp 400; buyerRole sai 400.
const plain = await createCase('N', { wantsInvoice: false });
check(
  'tạo phiếu không xuất HĐ',
  [200, 201].includes(plain.status),
  `${plain.status} ${short(plain.data)}`,
);
for (const status of ['IN_PROGRESS', 'COMPLETED'])
  await api('PATCH', `/${plain.d?.id}/status`, { status });
const plainList = await api('GET', `/${plain.d?.id}/einvoice-drafts`);
check(
  'list: 200, chưa có nháp, không vai trò nào',
  plainList.status === 200 &&
    plainList.d?.items?.length === 0 &&
    plainList.d?.extraData?.availableRoles?.length === 0,
  short(plainList.data),
);
const denied = await api('POST', `/${plain.d?.id}/einvoice-drafts`, {
  buyerRole: 'CUSTOMER',
});
check(
  'tạo nháp khi chưa muốn xuất HĐ -> 400',
  denied.status === 400 && msg(denied).includes('Khách muốn xuất hóa đơn'),
  `${denied.status} ${msg(denied)}`,
);
const badRole = await api('POST', `/${plain.d?.id}/einvoice-drafts`, {
  buyerRole: 'X',
});
check('buyerRole sai -> 400', badRole.status === 400, `${badRole.status}`);

// 2. Xe bảo hiểm muốn xuất HĐ: chỉ khi phiếu kết thúc mới có cả khách và bảo hiểm.
const ins = await createCase('B', {
  wantsInvoice: true,
  isInsuranceVehicle: true,
  deductibleAmount: 500000,
});
const id = ins.d?.id;
check(
  'tạo phiếu xe bảo hiểm muốn xuất HĐ',
  [200, 201].includes(ins.status) && !!id,
  `${ins.status} ${short(ins.data)}`,
);
// Phiếu chưa kết thúc: không vai trò nào, tạo nháp 400.
const openRoles = await api('GET', `/${id}/einvoice-drafts`);
check(
  'phiếu chưa kết thúc: availableRoles rỗng',
  openRoles.d?.extraData?.availableRoles?.length === 0,
  short(openRoles.data),
);
const notDone = await api('POST', `/${id}/einvoice-drafts`, {
  buyerRole: 'CUSTOMER',
});
check(
  'tạo nháp khi phiếu chưa kết thúc -> 400',
  notDone.status === 400 && msg(notDone).includes('đã kết thúc'),
  `${notDone.status} ${msg(notDone)}`,
);
for (const status of ['IN_PROGRESS', 'COMPLETED']) {
  const st = await api('PATCH', `/${id}/status`, { status });
  check(
    `chuyển trạng thái ${status}`,
    st.status === 200,
    `${st.status} ${msg(st)}`,
  );
}
const roles = await api('GET', `/${id}/einvoice-drafts`);
check(
  'list: availableRoles = CUSTOMER, INSURER',
  short(roles.d?.extraData?.availableRoles) === short(['CUSTOMER', 'INSURER']),
  short(roles.data),
);

if (!LIVE) {
  console.log(
    'SKIP phần gọi Viettel (đặt E2E_SINVOICE_LIVE=1 và khởi động API với tài khoản test Viettel).',
  );
} else {
  const pv = await api('POST', `/${id}/einvoice-drafts/preview`, {
    buyerRole: 'INSURER',
  });
  check(
    'xem trước: 200, PDF base64',
    pv.status === 200 && String(pv.d?.base64 ?? '').startsWith('JVBER'),
    `${pv.status} ${msg(pv)}`,
  );

  // Phần BH trả đọc từ chi tiết phiếu (response tạo phiếu không có trường này).
  const detail = await api('GET', `/${id}`);
  const insurerAmount = Math.round(Number(detail.d?.insurerReceivableAmount));
  const c1 = await api('POST', `/${id}/einvoice-drafts`, {
    buyerRole: 'INSURER',
  });
  check(
    'tạo nháp bảo hiểm: created, SENT, tổng = phần BH trả',
    [200, 201].includes(c1.status) &&
      c1.d?.created === true &&
      c1.d?.draft?.status === 'SENT' &&
      c1.d?.draft?.totalAmountWithTax === insurerAmount,
    `${c1.status} ${short(c1.data)} insurer=${insurerAmount}`,
  );
  const c2 = await api('POST', `/${id}/einvoice-drafts`, {
    buyerRole: 'INSURER',
  });
  check(
    'bấm lại: created=false, cùng nháp',
    c2.d?.created === false && c2.d?.draft?.id === c1.d?.draft?.id,
    short(c2.data),
  );

  const kh = await api('POST', `/${id}/einvoice-drafts`, {
    buyerRole: 'CUSTOMER',
  });
  check(
    'tạo nháp khách: SENT',
    kh.d?.draft?.status === 'SENT',
    `${kh.status} ${short(kh.data)}`,
  );

  const pdf = await api('GET', `/${id}/einvoice-drafts/${c1.d?.draft?.id}/pdf`);
  check(
    'xem nháp: PDF từ payload đã gửi',
    pdf.status === 200 && String(pdf.d?.base64 ?? '').startsWith('JVBER'),
    `${pdf.status} ${msg(pdf)}`,
  );

  const rf = await api(
    'POST',
    `/${id}/einvoice-drafts/${c1.d?.draft?.id}/refresh`,
  );
  check(
    'làm mới: còn là nháp -> SENT',
    rf.status === 200 && rf.d?.status === 'SENT',
    `${rf.status} ${short(rf.data)}`,
  );

  const after = await api('GET', `/${id}/einvoice-drafts`);
  check('list: 2 nháp', after.d?.items?.length === 2, short(after.data));
}

// Dọn: xóa mềm phiếu và khách thử.
for (const cid of caseIds) {
  const r = await api('DELETE', `/${cid}`);
  check(`dọn phiếu ${cid}`, [200, 204].includes(r.status), `${r.status}`);
}
for (const cid of customerIds) {
  const r = await fetch(`${BASE}/api/v2/customers-garage/${cid}`, {
    method: 'DELETE',
    headers: authH,
  });
  check(`dọn khách ${cid}`, r.ok, `${r.status}`);
}

const failed = results.filter((x) => !x).length;
console.log(`TOTAL ${results.length}, FAILED ${failed}`);
process.exit(failed ? 1 : 0);
