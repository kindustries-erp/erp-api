// Smoke `api/v2/customer-care-garage` (chăm sóc khách qua Zalo) trên API đang chạy. Chỉ chạy trên staging/dev, KHÔNG production.
// Không gửi tin Zalo thật: chỉ kiểm các ca đọc, các ca bị từ chối (bật thiếu cấu hình, gửi thử SĐT ngoài danh sách,
// webhook sai chữ ký vẫn 200) và tạo rồi gỡ một cờ không nhận tin cho SĐT giả.
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_TAO_EMAIL (mặc định ai-test-tao, có quyền CRUD garage_customer_care),
// E2E_PASSWORD (bắt buộc).
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const ROUTE = `${BASE}/api/v2/customer-care-garage`;
const EMAIL = process.env.E2E_TAO_EMAIL ?? 'ai-test-tao@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD) {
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

async function api(method, path, body, auth = true) {
  const r = await fetch(`${ROUTE}${path}`, {
    method,
    headers: {
      ...(auth ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
    },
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
const isList = (d) => Array.isArray(d?.items) && d?.pagination !== undefined;

// 1. Xác thực.
const anon = await api('GET', '/settings', undefined, false);
check('chưa đăng nhập -> 401', anon.status === 401, anon.status);

// 2. Cài đặt chiến dịch.
const settings = await api('GET', '/settings');
const keys = Array.isArray(settings.d) ? settings.d.map((s) => s.key) : [];
check(
  'GET settings có THANKS_AFTER_SERVICE và BIRTHDAY',
  settings.status === 200 &&
    keys.includes('THANKS_AFTER_SERVICE') &&
    keys.includes('BIRTHDAY'),
  `${settings.status} ${JSON.stringify(keys)}`,
);
const thanks = await api('GET', '/settings/THANKS_AFTER_SERVICE');
check(
  'GET settings/THANKS_AFTER_SERVICE',
  thanks.status === 200 && thanks.d?.key === 'THANKS_AFTER_SERVICE',
  thanks.status,
);
const missing = await api('GET', '/settings/XYZ');
check(
  'chiến dịch không tồn tại -> 404',
  missing.status === 404,
  missing.status,
);

// Bật khi chưa đủ cấu hình (chưa ánh xạ tham số hoặc chưa kết nối Zalo) -> 400. Bỏ qua nếu đã bật sẵn.
if (thanks.d?.enabled === false) {
  const enable = await api('PATCH', '/settings/THANKS_AFTER_SERVICE', {
    enabled: true,
  });
  check(
    'bật THANKS khi thiếu cấu hình -> 400',
    enable.status === 400,
    `${enable.status} ${JSON.stringify(enable.data)}`,
  );
}
const birthday = await api('PATCH', '/settings/BIRTHDAY', { enabled: true });
check(
  'bật BIRTHDAY (giai đoạn 2) -> 400',
  birthday.status === 400,
  birthday.status,
);
const hours = await api('PATCH', '/settings/THANKS_AFTER_SERVICE', {
  sendHourFrom: 21,
  sendHourTo: 8,
});
check('giờ gửi từ >= đến -> 400', hours.status === 400, hours.status);
const badDelay = await api('PATCH', '/settings/THANKS_AFTER_SERVICE', {
  delayDays: 99,
});
check('delayDays ngoài 1..30 -> 400', badDelay.status === 400, badDelay.status);

// 3. Gửi thử tới SĐT ngoài danh sách cho phép -> 400 (không gọi Zalo).
const testSend = await api('POST', '/settings/THANKS_AFTER_SERVICE/test-send', {
  phone: '0900000001',
});
check(
  'gửi thử SĐT ngoài danh sách -> 400',
  testSend.status === 400,
  testSend.status,
);

// 4. Danh sách và báo cáo.
for (const path of ['/messages', '/feedbacks', '/opt-outs']) {
  const r = await api('GET', `${path}?page=1&pageSize=5`);
  check(
    `GET ${path} dạng list v2`,
    r.status === 200 && isList(r.d),
    `${r.status}`,
  );
}
const month = new Date().toISOString().slice(0, 7);
const report = await api('GET', `/reports/monthly?month=${month}`);
check(
  'GET reports/monthly',
  report.status === 200 && report.d?.month === month && report.d?.feedbacks,
  report.status,
);
const badMonth = await api('GET', '/reports/monthly?month=2026-13');
check('tháng sai định dạng -> 400', badMonth.status === 400, badMonth.status);

// 4b. Lọc nhiều giá trị (bảng V2) và danh sách người nhận báo.
const multi = await api(
  'GET',
  '/messages?status=PENDING,SENT&campaign=THANKS_AFTER_SERVICE',
);
check(
  'lọc nhiều trạng thái',
  multi.status === 200 && isList(multi.d),
  multi.status,
);
const badStatus = await api('GET', '/messages?status=PENDING,XYZ');
check(
  'trạng thái không hợp lệ -> 400',
  badStatus.status === 400,
  badStatus.status,
);
// Gửi ngay: chỉ kiểm lỗi (không gửi tin thật).
const sendMissing = await api(
  'POST',
  '/messages/00000000-0000-4000-8000-000000000000/send-now',
);
check(
  'gửi ngay tin không tồn tại -> 404',
  sendMissing.status === 404,
  sendMissing.status,
);
const done = await api(
  'GET',
  '/messages?status=SKIPPED_EXPIRED,CANCELLED_STALE,FAILED,SENT&pageSize=1',
);
const doneId = done.d?.items?.[0]?.id;
if (doneId) {
  const notPending = await api('POST', `/messages/${doneId}/send-now`);
  check(
    'gửi ngay tin không còn chờ gửi -> 409',
    notPending.status === 409,
    `${notPending.status} ${JSON.stringify(notPending.data)}`,
  );
} else {
  console.log('SKIP  gửi ngay tin không còn chờ gửi (chưa có tin đã xử lý)');
}
const recipients = await api('GET', '/notify-recipients');
check(
  'GET notify-recipients chỉ trả id, email, tên',
  recipients.status === 200 &&
    Array.isArray(recipients.d) &&
    recipients.d.every(
      (u) => Object.keys(u).sort().join() === 'email,fullName,id',
    ),
  `${recipients.status}`,
);

// 5. Kết nối Zalo: không lộ token.
const conn = await api('GET', '/zalo/connection');
const connText = JSON.stringify(conn.data ?? {});
check(
  'GET zalo/connection không trả token',
  conn.status === 200 && !/accessToken|refreshToken|secret/i.test(connText),
  `${conn.status} ${connText.slice(0, 200)}`,
);

// 6. Cờ không nhận tin: tạo, trùng -> 409, gỡ.
const fakePhone = `0399${String(Date.now()).slice(-6)}`;
const created = await api('POST', '/opt-outs', {
  phone: fakePhone,
  reason: 'smoke test',
});
check(
  'tạo cờ không nhận tin',
  created.status === 201 && created.d?.id,
  created.status,
);
const dup = await api('POST', '/opt-outs', { phone: fakePhone });
check('tạo trùng cờ -> 409', dup.status === 409, dup.status);
if (created.d?.id) {
  const revoked = await api('DELETE', `/opt-outs/${created.d.id}`, {
    reason: 'smoke cleanup',
  });
  check(
    'gỡ cờ (revoked_at, không xóa dòng)',
    revoked.status === 200 && revoked.d?.revokedAt,
    `${revoked.status} ${JSON.stringify(revoked.data)}`,
  );
}

// 7. Webhook công khai: sai chữ ký vẫn 200 (Zalo cần 200 khi lưu URL) nhưng không xử lý.
const hook = await fetch(`${ROUTE}/zalo/webhook`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-ZEvent-Signature': 'mac=00',
  },
  body: JSON.stringify({ event_name: 'user_received_message', timestamp: '1' }),
});
const hookBody = await hook.json().catch(() => null);
check(
  'webhook sai chữ ký -> 200, chỉ trả {ok:true}',
  hook.status === 200 && JSON.stringify(hookBody) === '{"ok":true}',
  `${hook.status} ${JSON.stringify(hookBody)}`,
);

const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} PASS`);
process.exit(failed ? 1 : 0);
