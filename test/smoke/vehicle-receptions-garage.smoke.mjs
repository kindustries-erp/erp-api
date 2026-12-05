// Smoke `api/v2/vehicle-receptions-garage` (phiếu tiếp nhận và bàn giao xe) trên API đang chạy.
// Chỉ chạy trên staging/dev, KHÔNG production. Xóa mềm các phiếu đã tạo ở cuối script.
// Env: E2E_API_URL (mặc định suy từ PORT), E2E_EMAIL (mặc định ai-test-admin), E2E_PASSWORD (bắt buộc).
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD) {
  console.error('Thiếu E2E_PASSWORD.');
  process.exit(2);
}
const ROOT = `${BASE}/api/v2/vehicle-receptions-garage`;
const tag = String(Date.now()).slice(-6);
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

async function call(method, path, { body, form, auth = true } = {}) {
  const res = await fetch(`${ROOT}${path}`, {
    method,
    headers: {
      ...(auth ? { Authorization: `Bearer ${token}` } : {}),
      ...(form ? {} : { 'Content-Type': 'application/json' }),
    },
    body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    // body rỗng hoặc không phải JSON
  }
  return { status: res.status, data, res };
}

// PNG 1x1 hợp lệ
const PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  ),
);
const photoForm = (file, extra = {}) => {
  const form = new FormData();
  form.append('stage', extra.stage ?? 'RECEPTION');
  form.append('angle', extra.angle ?? 'FRONT_LEFT');
  form.append('files', file.blob, file.name);
  return form;
};
const png = { blob: new Blob([PNG], { type: 'image/png' }), name: 'a.png' };
const txt = {
  blob: new Blob(['hello'], { type: 'text/plain' }),
  name: 'x.txt',
};

const created = [];
const base = {
  bodyType: 'SEDAN_4D',
  customerName: `Smoke ${tag}`,
  licensePlate: `99SM-${tag}`,
  // SĐT bắt buộc (khách garage); 84 + 9 số, đổi theo tag để mỗi lần chạy là khách mới
  customerPhone: `849${tag}00`,
};

// 1. Danh sách
const list = await call('GET', '?page=1&pageSize=5');
check(
  'list 200 có items + pagination',
  list.status === 200 && !!(list.data?.data?.items ?? list.data?.items),
  JSON.stringify(list.data)?.slice(0, 120),
);

// 2. Validate tạo phiếu
const bad = await call('POST', '', { body: { bodyType: 'SEDAN_4D' } });
check('tạo thiếu tên/biển số -> 400', bad.status === 400, String(bad.status));

// 3. Tạo hợp lệ
const c1 = await call('POST', '', { body: base });
const rec = c1.data?.data ?? c1.data;
check(
  'tạo hợp lệ -> 201, DRAFT, đủ checklist',
  c1.status === 201 &&
    rec?.status === 'DRAFT' &&
    (rec?.checks?.RECEPTION?.length ?? 0) > 0,
  `${c1.status} ${rec?.status}`,
);
if (!rec?.id) process.exit(1);
created.push(rec.id);
const id = rec.id;

// 4. Sửa header
const up = await call('PATCH', `/${id}`, {
  body: { ...base, vehicleBrandName: 'Smoke' },
});
check('PATCH header -> 200', up.status === 200, String(up.status));

// 5. Lưu checklist và đọc lại
const section = rec.checks.RECEPTION.find((s) => s.items.length > 0);
const itemCode = section.items[0].itemCode;
const put = await call('PUT', `/${id}/checks/RECEPTION`, {
  body: { items: [{ itemCode, result: 'NG', note: 'smoke' }] },
});
check(
  'PUT checks RECEPTION -> 200',
  put.status === 200,
  `${put.status} ${JSON.stringify(put.data)?.slice(0, 160)}`,
);
const got = await call('GET', `/${id}`);
const saved = (got.data?.data ?? got.data)?.checks?.RECEPTION?.flatMap(
  (s) => s.items,
).find((i) => i.itemCode === itemCode);
check(
  'đọc lại checklist đúng kết quả NG',
  saved?.result === 'NG' && saved?.note === 'smoke',
  JSON.stringify(saved),
);

// 6. Ảnh: sai loại, đúng loại
const badPhoto = await call('POST', `/${id}/photos`, { form: photoForm(txt) });
check(
  'upload file .txt -> 400',
  badPhoto.status === 400,
  `${badPhoto.status} ${JSON.stringify(badPhoto.data)?.slice(0, 120)}`,
);
const okPhoto = await call('POST', `/${id}/photos`, { form: photoForm(png) });
const photos = okPhoto.data?.data ?? okPhoto.data;
const photoId = Array.isArray(photos) ? photos[0]?.id : undefined;
check(
  'upload ảnh png -> 201 có id',
  okPhoto.status === 201 && !!photoId,
  `${okPhoto.status}`,
);

// 7. Đọc ảnh: có token thì được, không token thì bị chặn
const withAuth = await fetch(`${ROOT}/${id}/photos/${photoId}/content`, {
  headers: { Authorization: `Bearer ${token}` },
});
check(
  'đọc nội dung ảnh có token -> 200 image/*',
  withAuth.status === 200 &&
    (withAuth.headers.get('content-type') ?? '').startsWith('image/'),
  `${withAuth.status} ${withAuth.headers.get('content-type')}`,
);
const noAuth = await fetch(`${ROOT}/${id}/photos/${photoId}/content`);
check(
  'đọc ảnh không token -> 401',
  noAuth.status === 401,
  String(noAuth.status),
);

// 8. IDOR: dùng photoId của phiếu này với phiếu khác
const c2 = await call('POST', '', {
  body: { ...base, licensePlate: `99SM-B${tag}` },
});
const other = (c2.data?.data ?? c2.data)?.id;
if (other) {
  created.push(other);
  const idor = await fetch(`${ROOT}/${other}/photos/${photoId}/content`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  check(
    'IDOR: photoId của phiếu A qua phiếu B -> 404/403',
    idor.status === 404 || idor.status === 403,
    String(idor.status),
  );
}

// 9. Nhận xe
const recv = await call('POST', `/${id}/receive`);
check(
  'receive -> 2xx RECEIVED',
  (recv.status === 200 || recv.status === 201) &&
    (recv.data?.data ?? recv.data)?.status === 'RECEIVED',
  `${recv.status} ${JSON.stringify(recv.data)?.slice(0, 160)}`,
);

// 10. Khóa sau khi nhận
const lockedChecks = await call('PUT', `/${id}/checks/RECEPTION`, {
  body: { items: [{ itemCode, result: 'OK' }] },
});
check(
  'sửa checklist lúc nhận sau khi nhận -> 4xx',
  lockedChecks.status >= 400 && lockedChecks.status < 500,
  String(lockedChecks.status),
);
const lockedPhoto = await call('POST', `/${id}/photos`, {
  form: photoForm(png),
});
check(
  'thêm ảnh lúc nhận sau khi nhận -> 4xx',
  lockedPhoto.status >= 400 && lockedPhoto.status < 500,
  String(lockedPhoto.status),
);
const delPhoto = await call('POST', `/${id}/photos`, {
  form: photoForm(png, { stage: 'DELIVERY', angle: 'FRONT' }),
});
check(
  'thêm ảnh lúc giao sau khi nhận -> 201',
  delPhoto.status === 201,
  String(delPhoto.status),
);

// 10b. Tạo phiếu dịch vụ (RO) từ phiếu đã nhận: lấy dữ liệu điền sẵn (form web), sửa, rồi gửi lên.
// Một RO chỉ gắn một phiếu tiếp nhận.
const draft = await call('GET', `/${id}/case-draft`);
const caseBody = draft.data?.data ?? draft.data;
check(
  'case-draft -> 200, điền sẵn biển số và SĐT',
  draft.status === 200 &&
    caseBody?.licensePlate === base.licensePlate &&
    caseBody?.customerPhone === base.customerPhone,
  `${draft.status} ${JSON.stringify(draft.data)?.slice(0, 160)}`,
);
const noBody = await call('POST', `/${id}/create-case`, { body: {} });
check(
  'create-case thiếu biển số/SĐT -> 400',
  noBody.status === 400,
  String(noBody.status),
);
const mkCase = await call('POST', `/${id}/create-case`, {
  body: {
    ...caseBody,
    services: [
      {
        lineNumber: 1,
        productTypeCode: 'DV',
        productName: 'Smoke thay nhớt',
        quantity: 1,
        unitPrice: 100000,
      },
    ],
  },
});
const linked = mkCase.data?.data ?? mkCase.data;
check(
  'create-case -> 2xx, phiếu có caseId và caseCode',
  (mkCase.status === 200 || mkCase.status === 201) &&
    !!linked?.caseId &&
    !!linked?.caseCode,
  `${mkCase.status} ${JSON.stringify(mkCase.data)?.slice(0, 160)}`,
);
const caseId = linked?.caseId;
if (caseId) {
  const again = await call('POST', `/${id}/create-case`, { body: caseBody });
  check(
    'create-case lần hai -> 409',
    again.status === 409,
    String(again.status),
  );
  const ro = await call('GET', `/../cases-garage/${caseId}`);
  const roData = ro.data?.data ?? ro.data;
  check(
    'RO mới mang biển số, phiếu nguồn và hạng mục nhập ở form',
    ro.status === 200 &&
      roData?.licensePlate === base.licensePlate &&
      roData?.extraData?.reception?.receptionNo === linked.receptionNo &&
      (roData?.services?.length ?? 0) === 1,
    `${ro.status} ${JSON.stringify(roData)?.slice(0, 200)}`,
  );
  const draftAgain = await call('GET', `/${id}/case-draft`);
  check(
    'case-draft khi phiếu đã gắn RO -> 409',
    draftAgain.status === 409,
    String(draftAgain.status),
  );
  if (other) {
    const steal = await call('PATCH', `/${other}`, { body: { caseId } });
    check(
      'gắn RO đã có phiếu khác vào phiếu thứ hai -> 409',
      steal.status === 409,
      String(steal.status),
    );
  }
}

// 11. Xóa phiếu đã nhận bị chặn; hủy cần lý do
const delReceived = await call('DELETE', `/${id}`);
check(
  'xóa phiếu đã nhận -> 4xx',
  delReceived.status >= 400 && delReceived.status < 500,
  String(delReceived.status),
);
const cancelNoReason = await call('POST', `/${id}/cancel`, { body: {} });
check(
  'hủy không lý do -> 400',
  cancelNoReason.status === 400,
  String(cancelNoReason.status),
);
const cancel = await call('POST', `/${id}/cancel`, {
  body: { reason: 'smoke' },
});
check(
  'hủy có lý do -> 2xx CANCELLED',
  (cancel.status === 200 || cancel.status === 201) &&
    (cancel.data?.data ?? cancel.data)?.status === 'CANCELLED',
  String(cancel.status),
);

// 12. Dọn: xóa mềm phiếu nháp, rồi không còn đọc được
for (const rid of created) {
  const r = await call('GET', `/${rid}`);
  const status = (r.data?.data ?? r.data)?.status;
  if (status === 'DRAFT') {
    const d = await call('DELETE', `/${rid}`);
    check(
      `xóa mềm nháp ${rid.slice(0, 8)} -> 200/204`,
      d.status === 200 || d.status === 204,
      String(d.status),
    );
    const after = await call('GET', `/${rid}`);
    check(
      'nháp đã xóa không còn đọc được -> 404',
      after.status === 404,
      String(after.status),
    );
  }
}

// 13. Dọn RO tạo từ phiếu (xóa mềm)
if (caseId) {
  const d = await call('DELETE', `/../cases-garage/${caseId}`);
  check(
    'xóa mềm RO smoke -> 2xx',
    d.status >= 200 && d.status < 300,
    String(d.status),
  );
}

const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} PASS`);
process.exit(failed ? 1 : 0);
