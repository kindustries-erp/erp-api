// Smoke tách tài khoản theo chi nhánh và hóa đơn (mã <gốc><XX><Y>) và tài khoản của hàng kho.
// GHI DB: chỉ chạy khi DIMENSION_SMOKE_WRITE=1, trên DB dev/demo. Dùng chi nhánh và tài khoản
// tạm tiền tố SMK, không bật tách trên tài khoản thật; cuối bài tắt tách và xóa mềm.
// Env: E2E_API_URL, E2E_ADMIN_EMAIL, E2E_PASSWORD.
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD || process.env.DIMENSION_SMOKE_WRITE !== '1') {
  console.error(
    'Cần E2E_PASSWORD và DIMENSION_SMOKE_WRITE=1 (smoke này ghi DB).',
  );
  process.exit(2);
}
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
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
const TOKEN = (await login.json()).data?.accessToken;

async function call(path, method = 'GET', body) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await r.json().catch(() => null);
  return {
    status: r.status,
    json,
    d: json?.data ?? json,
    info: `${r.status} ${JSON.stringify(json?.message ?? '').slice(0, 200)}`,
  };
}

const COA = '/api/v2/chart-of-accounts-management';
const BR = '/api/v2/branches';
const ITEMS = '/api/v2/items-garage';
const GROUPS = `${ITEMS}/groups`;
const stamp = Date.now().toString().slice(-6);
const state = {
  branchId: null,
  parentId: null,
  leafIds: [],
  groupId: null,
  itemId: null,
};

try {
  // 1. Mã số chi nhánh
  const branches = await call(`${BR}?page=1&pageSize=500`);
  const taken = new Set(
    (branches.json?.items ?? []).map((b) => b.branchNo).filter(Boolean),
  );
  const freeNo = Array.from({ length: 10 }, (_, i) => String(99 - i)).find(
    (no) => !taken.has(no),
  );
  check(
    'list chi nhánh trả branchNo',
    (branches.json?.items ?? []).every((b) => 'branchNo' in b),
    branches.info,
  );
  const branch = await call(BR, 'POST', {
    code: `SMK${stamp}`,
    name: `[SMOKE] chi nhánh ${stamp}`,
    branchNo: freeNo,
  });
  state.branchId = branch.d?.id ?? null;
  check('tạo chi nhánh có mã số', branch.d?.branchNo === freeNo, branch.info);
  const badNo = await call(`${BR}/${state.branchId}`, 'PATCH', {
    branchNo: '7',
  });
  check('mã số không đủ 2 chữ số trả 400', badNo.status === 400, badNo.info);
  if (taken.size) {
    const dupNo = await call(`${BR}/${state.branchId}`, 'PATCH', {
      branchNo: [...taken][0],
    });
    check('trùng mã số trả 409', dupNo.status === 409, dupNo.info);
  }

  // 2. Bật tách và sinh tài khoản con trên cây tạm: mẹ → 2 lá
  const parent = await call(COA, 'POST', {
    accountCode: `SMK${stamp}`,
    accountName: `[SMOKE] mẹ ${stamp}`,
  });
  state.parentId = parent.d?.id ?? null;
  for (const suffix of ['1', '2']) {
    const leaf = await call(COA, 'POST', {
      accountCode: `SMK${stamp}${suffix}`,
      accountName: `[SMOKE] lá ${suffix}`,
      parentId: state.parentId,
    });
    if (leaf.d?.id) state.leafIds.push(leaf.d.id);
  }
  check('tạo cây tạm 1 mẹ 2 lá', state.leafIds.length === 2, parent.info);

  const early = await call(
    `${COA}/${state.parentId}/generate-children`,
    'POST',
    {
      branchIds: [state.branchId],
    },
  );
  check('chưa bật tách thì không sinh được', early.status >= 400, early.info);

  const on = await call(`${COA}/${state.parentId}`, 'PATCH', { isSplit: true });
  check('bật công tắc tách', on.d?.isSplit === true, on.info);
  const gen = await call(`${COA}/${state.parentId}/generate-children`, 'POST', {
    branchIds: [state.branchId],
  });
  const codes = (gen.json?.items ?? []).map((a) => a.accountCode).sort();
  const expected = ['1', '2']
    .flatMap((leaf) => [0, 1].map((y) => `SMK${stamp}${leaf}${freeNo}${y}`))
    .sort();
  check(
    'sinh đủ lá × chi nhánh × Y, mã <gốc><XX><Y>',
    JSON.stringify(codes) === JSON.stringify(expected) &&
      gen.json?.extraData?.created === 4,
    `${gen.info} ${codes.join(',')}`,
  );
  const again = await call(
    `${COA}/${state.parentId}/generate-children`,
    'POST',
    {
      branchIds: [state.branchId],
    },
  );
  check(
    'chạy lại không sinh trùng',
    again.json?.extraData?.created === 0 &&
      again.json?.extraData?.skippedExisting === 4,
    again.info,
  );

  const child = (gen.json?.items ?? [])[0];
  check(
    'tài khoản con mang đủ chiều',
    child?.branchId === state.branchId &&
      state.leafIds.includes(child?.baseAccountId) &&
      [0, 1].includes(child?.invoiceFlag),
    JSON.stringify(child ?? null).slice(0, 200),
  );
  const leaf = await call(`${COA}/${state.leafIds[0]}`);
  check('lá gốc đã đóng hạch toán', leaf.d?.isPostable === false, leaf.info);
  const postable = await call(`${COA}/options?postableOnly=true`);
  const postableIds = new Set((postable.json?.items ?? []).map((a) => a.id));
  check(
    'options postableOnly: có con, không có lá gốc',
    postableIds.has(child?.id) && !postableIds.has(state.leafIds[0]),
    postable.info,
  );

  const editChild = await call(`${COA}/${child.id}`, 'PATCH', {
    accountCode: `SMK${stamp}X`,
  });
  check(
    'không sửa tay mã tài khoản con',
    editChild.status >= 400,
    editChild.info,
  );
  const delChild = await call(`${COA}/${child.id}`, 'DELETE');
  check(
    'không xóa con khi gốc còn tách',
    delChild.status === 409,
    delChild.info,
  );
  const lockedNo = await call(`${BR}/${state.branchId}`, 'PATCH', {
    branchNo: freeNo === '99' ? '98' : '99',
  });
  check(
    'đã có tài khoản con thì khóa đổi mã số',
    lockedNo.status === 409,
    lockedNo.info,
  );

  // 3. Nhóm hàng và tài khoản hiệu lực của mã hàng
  const group = await call(GROUPS, 'POST', {
    groupCode: `smk-${stamp}`,
    groupName: `[SMOKE] nhóm ${stamp}`,
    inventoryAccountId: state.leafIds[0],
  });
  state.groupId = group.d?.id ?? null;
  check(
    'tạo nhóm hàng, mã chuẩn hóa chữ hoa',
    group.d?.groupCode === `SMK-${stamp}`,
    group.info,
  );
  const childInGroup = await call(`${GROUPS}/${state.groupId}`, 'PATCH', {
    revenueAccountId: child.id,
  });
  check(
    'nhóm hàng không nhận tài khoản con',
    childInGroup.status === 400,
    childInGroup.info,
  );

  const item = await call(ITEMS, 'POST', {
    itemCode: `VT-SMK${stamp}`,
    itemName: `[SMOKE] hàng ${stamp}`,
    itemGroup: `SMK-${stamp}`,
    cogsAccountId: state.leafIds[1],
  });
  state.itemId = item.d?.id ?? null;
  const eff = item.d?.effectiveAccounts;
  check(
    'tài khoản hiệu lực: kho theo nhóm, giá vốn ghi đè, doanh thu trống',
    eff?.inventoryAccountId === state.leafIds[0] &&
      eff?.sources?.inventoryAccountId === 'GROUP' &&
      eff?.cogsAccountId === state.leafIds[1] &&
      eff?.sources?.cogsAccountId === 'ITEM' &&
      eff?.revenueAccountId === null,
    `${item.info} ${JSON.stringify(eff ?? null)}`,
  );
  const busyGroup = await call(`${GROUPS}/${state.groupId}`, 'DELETE');
  check('chặn xóa nhóm còn mã hàng', busyGroup.status >= 400, busyGroup.info);
} finally {
  // Dọn: mã hàng → nhóm → tắt tách → con → lá → mẹ → chi nhánh
  const tidy = async (name, path, method = 'DELETE', body) => {
    const r = await call(path, method, body);
    check(`dọn ${name}`, r.status === 200, r.info);
  };
  if (state.itemId) await tidy('mã hàng', `${ITEMS}/${state.itemId}`);
  if (state.groupId) await tidy('nhóm hàng', `${GROUPS}/${state.groupId}`);
  if (state.parentId) {
    const off = await call(`${COA}/${state.parentId}`, 'PATCH', {
      isSplit: false,
    });
    check(
      'tắt tách khi con chưa có bút toán duyệt',
      off.d?.isSplit === false,
      off.info,
    );
    const all = await call(`${COA}/options`);
    const children = (all.json?.items ?? []).filter((a) =>
      state.leafIds.includes(a.baseAccountId),
    );
    check(
      'tắt tách thì con ngừng dùng',
      children.every((c) => c.isActive === false),
      `${children.length} con`,
    );
    for (const c of children)
      await tidy(`con ${c.accountCode}`, `${COA}/${c.id}`);
    const reopened = await call(`${COA}/${state.leafIds[0]}`);
    check(
      'lá gốc mở lại hạch toán',
      reopened.d?.isPostable === true,
      reopened.info,
    );
    for (const id of state.leafIds) await tidy('lá', `${COA}/${id}`);
    await tidy('mẹ', `${COA}/${state.parentId}`);
  }
  if (state.branchId) await tidy('chi nhánh', `${BR}/${state.branchId}`);
}
console.log(failed ? `\n${failed} FAIL` : '\nTẤT CẢ PASS');
process.exit(failed ? 1 : 0);
