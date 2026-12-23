// Smoke hóa đơn nháp SInvoice dùng chung (`api/v2/einvoice-drafts-finance`): danh sách mọi nguồn và nháp nhập tay.
// Chỉ chạy trên staging/dev, KHÔNG production. Env: E2E_API_URL, E2E_PASSWORD (bắt buộc), E2E_TAO_EMAIL.
// Phần gọi Viettel chỉ chạy khi E2E_SINVOICE_LIVE=1, và chỉ đặt khi API đang dùng tài khoản test Viettel
// (SINVOICE_SUPPLIER_TAX_CODE=0100109106-xxx): nháp được tạo thật và phải xóa tay trên web SInvoice.
import { randomUUID } from 'node:crypto';
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_TAO_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
const LIVE = process.env.E2E_SINVOICE_LIVE === '1';
if (!PASSWORD) {
  console.error('Thiếu E2E_PASSWORD.');
  process.exit(2);
}
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` :: ${detail}`}`);
};
const short = (r) => `${r.status} ${JSON.stringify(r.body)?.slice(0, 300)}`;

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

async function api(method, path, body) {
  const r = await fetch(`${BASE}/api/v2/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await r.json().catch(() => null);
  return { status: r.status, body: json, d: json?.data ?? json };
}
const ROOT = 'einvoice-drafts-finance';
const manual = (over = {}) => ({
  buyer: {
    name: 'Công ty Smoke',
    taxCode: '0100110768',
    address: '15 Láng Hạ, Hà Nội',
  },
  lines: [
    {
      itemName: 'Tư vấn',
      unitName: 'Gói',
      quantity: 2,
      unitPrice: 500000,
      taxRate: 8,
    },
  ],
  note: 'Smoke nháp nhập tay',
  ...over,
});

const list = await api('GET', `${ROOT}?pageSize=5`);
check(
  'danh sách: items + pagination',
  list.status === 200 &&
    Array.isArray(list.body?.items) &&
    list.body?.pagination?.pageSize === 5,
  short(list),
);
const garage = await api('GET', `${ROOT}?documentType=GARAGE_CASE&pageSize=50`);
const g = garage.body?.items?.[0];
check(
  'lọc nháp garage',
  garage.status === 200 &&
    (!g || (g.documentType === 'GARAGE_CASE' && g.manual === null)),
  short(garage),
);
if (g) {
  // Nháp có thể thuộc phiếu đã xóa mềm (404), nên tìm phiếu đầu tiên còn đọc được.
  let own = null;
  let alive = null;
  for (const item of garage.body.items) {
    const r = await api(
      'GET',
      `cases-garage/${item.documentId}/einvoice-drafts`,
    );
    if (r.status !== 200) continue;
    own = r;
    alive = item;
    break;
  }
  if (own)
    check(
      'phiếu garage vẫn đọc được nháp của mình từ bảng chung',
      own.body?.items?.some((i) => i.id === alive.id),
      short(own),
    );
  else console.log('SKIP: không có nháp garage nào thuộc phiếu còn sống');
  const s = await api(
    'GET',
    `${ROOT}?search=${encodeURIComponent(g.documentCode)}`,
  );
  check(
    'tìm theo mã chứng từ',
    s.status === 200 && s.body?.items?.some((i) => i.id === g.id),
    short(s),
  );
}
const badStatus = await api('GET', `${ROOT}?status=XYZ`);
check('trạng thái lạ -> 400', badStatus.status === 400, short(badStatus));
const noLines = await api('POST', `${ROOT}/manual`, {
  documentId: randomUUID(),
  ...manual({ lines: [] }),
});
check('không có dòng hàng -> 400', noLines.status === 400, short(noLines));
const badTax = await api('POST', `${ROOT}/manual`, {
  documentId: randomUUID(),
  ...manual({
    lines: [{ itemName: 'A', quantity: 1, unitPrice: 1000, taxRate: 7 }],
  }),
});
check('thuế suất 7% -> 400', badTax.status === 400, short(badTax));
const noAddress = await api('POST', `${ROOT}/manual`, {
  documentId: randomUUID(),
  ...manual({ buyer: { name: 'Cty', taxCode: '0100110768' } }),
});
check(
  'có MST mà thiếu địa chỉ -> 400',
  noAddress.status === 400,
  short(noAddress),
);
const missing = await api('POST', `${ROOT}/${randomUUID()}/refresh`);
check('nháp không tồn tại -> 404', missing.status === 404, short(missing));

if (LIVE) {
  const preview = await api('POST', `${ROOT}/manual/preview`, manual());
  check(
    'xem trước PDF',
    preview.status === 200 && preview.d?.base64?.startsWith('JVBE'),
    `${preview.status}`,
  );
  const documentId = randomUUID();
  const body = { documentId, ...manual() };
  // Gửi đồng thời hai lần để kiểm khóa theo mã form.
  const [a, b] = await Promise.all([
    api('POST', `${ROOT}/manual`, body),
    api('POST', `${ROOT}/manual`, body),
  ]);
  const created = [a, b].filter((r) => r.d?.created === true);
  check(
    'bấm đúp: chỉ một nháp được tạo',
    created.length === 1 && a.d?.draft?.id === b.d?.draft?.id,
    `${short(a)} | ${short(b)}`,
  );
  const draft = created[0]?.d?.draft;
  if (draft) {
    check(
      'tổng tiền có thuế',
      draft.totalAmountWithTax === 1080000,
      short(created[0]),
    );
    const pdf = await api('GET', `${ROOT}/${draft.id}/pdf`);
    check(
      'PDF nháp đã gửi',
      pdf.status === 200 && pdf.d?.base64?.startsWith('JVBE'),
      `${pdf.status}`,
    );
    const refresh = await api('POST', `${ROOT}/${draft.id}/refresh`);
    check(
      'tra trạng thái: vẫn là nháp',
      refresh.status === 200 && refresh.d?.status === 'SENT',
      short(refresh),
    );
    const replace = await api('POST', `${ROOT}/${draft.id}/replace`, {
      manual: manual({ note: 'Đổi' }),
    });
    check(
      'thay khi chưa xóa trên SInvoice -> 409',
      replace.status === 409,
      short(replace),
    );
    const found = await api(
      'GET',
      `${ROOT}?documentType=MANUAL&search=${draft.transactionUuid}`,
    );
    check(
      'nháp nhập tay có trong danh sách kèm nội dung đã nhập',
      found.body?.items?.[0]?.manual?.note === 'Smoke nháp nhập tay',
      short(found),
    );
    console.log(`Cần xóa tay trên SInvoice test: ${draft.transactionUuid}`);
  }
} else console.log('SKIP phần gọi Viettel (E2E_SINVOICE_LIVE khác 1)');

const failed = results.filter((r) => !r).length;
console.log(`${results.length - failed}/${results.length} PASS`);
process.exit(failed ? 1 : 0);
