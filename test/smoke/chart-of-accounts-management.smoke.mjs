// Smoke danh mục tài khoản V2 + quy tắc phân loại → tài khoản. GHI DB: chỉ chạy khi
// COA_SMOKE_WRITE=1, trên DB dev/demo. Tạo tài khoản SMOKE-* (xóa mềm khi xong), đổi tạm
// một quy tắc hóa đơn rồi trả lại. Env: E2E_API_URL, E2E_ADMIN_EMAIL, E2E_PASSWORD.
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD || process.env.COA_SMOKE_WRITE !== '1') {
  console.error('Cần E2E_PASSWORD và COA_SMOKE_WRITE=1 (smoke này ghi DB).');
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
const V1 = '/api/v1/accounting-core/chart-of-accounts';
const INV = '/api/v2/invoices';
const CF = '/api/v2/cashflow-vouchers-management';
const stamp = Date.now().toString().slice(-8);
const created = [];
const createdBooks = [];
const newAccount = async (suffix, extra = {}) => {
  const r = await call(COA, 'POST', {
    accountCode: `SMOKE-${stamp}-${suffix}`,
    accountName: `[SMOKE] ${suffix}`,
    ...extra,
  });
  if (r.d?.id) created.push(r.d.id);
  return r;
};
let restoreRule = null;

try {
  const list = await call(`${COA}?pageSize=200`);
  const codes = new Set((list.json?.items ?? []).map((a) => a.accountCode));
  check(
    'list có 341 và 3383',
    codes.has('341') && codes.has('3383'),
    list.info,
  );
  const opts = await call(`${COA}/column-options?column=accountType`);
  check('column-options trả items', Array.isArray(opts.json?.items), opts.info);

  const parent = await newAccount('P');
  check('tạo tài khoản', parent.status === 201, parent.info);
  const child = await newAccount('C', { parentId: parent.d?.id });
  check('tạo tài khoản con', child.d?.parent?.id === parent.d?.id, child.info);
  const dup = await newAccount('P');
  check('trùng mã trả 409', dup.status === 409, dup.info);
  const cycle = await call(`${COA}/${parent.d.id}`, 'PATCH', {
    parentId: child.d.id,
  });
  check('chặn vòng lặp cây', cycle.status === 400, cycle.info);
  const busy = await call(`${COA}/${parent.d.id}`, 'DELETE');
  check('chặn xóa tài khoản còn con', busy.status === 409, busy.info);

  const nullExtra = await call(`${COA}/${parent.d.id}`, 'PATCH', {
    extraData: null,
  });
  check(
    'PATCH tài khoản extraData null bị từ chối 400',
    nullExtra.status === 400,
    nullExtra.info,
  );

  const [x, y] = [await newAccount('X'), await newAccount('Y')];
  const race = await Promise.all([
    call(`${COA}/${x.d.id}`, 'PATCH', { parentId: y.d.id }),
    call(`${COA}/${y.d.id}`, 'PATCH', { parentId: x.d.id }),
  ]);
  check(
    'đổi mẹ song song: một lệnh qua, một lệnh bị chặn vòng lặp',
    race
      .map((r) => r.status)
      .sort()
      .join() === '200,400',
    race.map((r) => r.info).join(' | '),
  );
  // Gỡ quan hệ cha con để dọn được.
  await call(`${COA}/${x.d.id}`, 'PATCH', { parentId: null });
  await call(`${COA}/${y.d.id}`, 'PATCH', { parentId: null });

  const books = await call(`${CF}/cash-books`);
  const branchId = (books.json?.data ?? books.json)?.[0]?.branchId;
  const holder = await newAccount('Q');
  const book = await call(`${CF}/cash-books`, 'POST', {
    branchId,
    name: `[SMOKE] quỹ ${stamp}`,
    accountingAccountId: holder.d.id,
  });
  check('tạo sổ quỹ gắn tài khoản', book.status === 201, book.info);
  if (book.d?.id) {
    createdBooks.push(book.d.id);
    const used = await call(`${COA}/${holder.d.id}`, 'DELETE');
    check(
      'chặn xóa tài khoản đang gắn sổ quỹ',
      used.status === 409 && used.info.includes('quỹ'),
      used.info,
    );
    await call(`${CF}/cash-books/${book.d.id}`, 'DELETE');
    createdBooks.pop();
  }
  const gone = await newAccount('G');
  await call(`${COA}/${gone.d.id}`, 'DELETE');
  created.splice(created.indexOf(gone.d.id), 1);
  const badBook = await call(`${CF}/cash-books`, 'POST', {
    branchId,
    name: `[SMOKE] quỹ lỗi ${stamp}`,
    accountingAccountId: gone.d.id,
  });
  check(
    'không gán được tài khoản đã xóa cho sổ quỹ',
    badBook.status === 400,
    badBook.info,
  );
  if (badBook.d?.id) createdBooks.push(badBook.d.id);

  const seenByV1 = await call(`${V1}/${parent.d.id}`);
  check(
    'V1 thấy tài khoản tạo ở V2',
    seenByV1.d?.id === parent.d.id,
    seenByV1.info,
  );
  const v1Dup = await call(V1, 'POST', {
    account_code: parent.d.accountCode,
    account_name: 'x',
  });
  check('V1 trùng mã vẫn 400', v1Dup.status === 400, v1Dup.info);
  const v1New = await call(V1, 'POST', {
    account_code: `SMOKE-${stamp}-V1`,
    account_name: '[SMOKE] V1',
    account_type: 'expense',
  });
  check('V1 tạo được', v1New.d?.accountType === 'EXPENSE', v1New.info);
  if (v1New.d?.id) {
    created.push(v1New.d.id);
    const v1Up = await call(`${V1}/${v1New.d.id}`, 'PATCH', {
      account_name: '[SMOKE] V1 sửa',
    });
    const inV2 = await call(`${COA}/${v1New.d.id}`);
    check(
      'V1 sửa, V2 thấy',
      inV2.d?.accountName === '[SMOKE] V1 sửa',
      v1Up.info,
    );
  }

  const rules = await call(`${INV}/account-mappings?pageSize=200`);
  check('quy tắc hóa đơn', (rules.json?.items?.length ?? 0) > 0, rules.info);
  const cfRules = await call(`${CF}/account-mappings?pageSize=200`);
  check(
    'quy tắc dòng tiền',
    (cfRules.json?.items?.length ?? 0) > 0,
    cfRules.info,
  );

  const invoices = await call(`${INV}?direction=IN&pageSize=50`);
  const inv = (invoices.json?.items ?? []).find(
    (i) =>
      i.categoryId &&
      i.suggestedAccounting &&
      !i.suggestedAccounting.isFallback,
  );
  check('list hóa đơn có tài khoản gợi ý', !!inv, invoices.info);
  if (inv) {
    const rule = rules.json.items.find(
      (r) =>
        r.direction === 'IN' &&
        r.debitAccount?.id === inv.suggestedAccounting.debit?.id,
    );
    // Nhiều mã dùng chung một tài khoản: chỉ đổi quy tắc làm gợi ý của đúng hóa đơn này đổi.
    const candidates = rules.json.items.filter(
      (r) =>
        r.direction === 'IN' && r.debitAccount?.id === rule.debitAccount.id,
    );
    for (const r of candidates) {
      restoreRule = { id: r.id, debitAccountId: r.debitAccount.id };
      await call(`${INV}/account-mappings/${r.id}`, 'PATCH', {
        debitAccountId: parent.d.id,
      });
      const after = await call(`${INV}/${inv.id}`);
      const changed = after.d?.suggestedAccounting?.debit?.id === parent.d.id;
      if (changed) {
        check('sửa quy tắc thì gợi ý ở detail đổi theo', true);
        const used = await call(`${COA}/${parent.d.id}`, 'DELETE');
        check('chặn xóa tài khoản đang dùng', used.status === 409, used.info);
      }
      await call(`${INV}/account-mappings/${r.id}`, 'PATCH', {
        debitAccountId: restoreRule.debitAccountId,
      });
      restoreRule = null;
      if (changed) break;
    }
    const back = await call(`${INV}/${inv.id}`);
    check(
      'quy tắc đã trả lại như cũ',
      back.d?.suggestedAccounting?.debit?.id ===
        inv.suggestedAccounting.debit.id,
      back.info,
    );
  }

  const temp = await call(`${CF}/account-mappings`, 'POST', {
    direction: 'IN',
    classificationCode: `SMOKE:${stamp}`,
    creditAccountId: parent.d.id,
  });
  check('tạo quy tắc dòng tiền', temp.status === 201, temp.info);
  const again = await call(`${CF}/account-mappings`, 'POST', {
    direction: 'IN',
    classificationCode: `SMOKE:${stamp}`,
    creditAccountId: parent.d.id,
  });
  check('quy tắc trùng trả 409', again.status === 409, again.info);
  const crossScope = await call(
    `${INV}/account-mappings/${temp.d?.id}`,
    'DELETE',
  );
  check(
    'hóa đơn không xóa được quy tắc dòng tiền',
    crossScope.status === 404,
    crossScope.info,
  );
  const ruleNull = await call(`${CF}/account-mappings/${temp.d?.id}`, 'PATCH', {
    extraData: null,
  });
  check(
    'PATCH quy tắc extraData null bị từ chối 400',
    ruleNull.status === 400,
    ruleNull.info,
  );
  const removed = await call(`${CF}/account-mappings/${temp.d?.id}`, 'DELETE');
  check('xóa quy tắc', removed.status === 200, removed.info);

  const flows = await call(`${CF}?pageSize=200`);
  const items = flows.json?.items ?? [];
  const suggested = items.filter((r) => r.suggestedAccounting);
  check(
    'list dòng tiền có trường gợi ý',
    items.length > 0 && items.every((r) => 'suggestedAccounting' in r),
    flows.info,
  );
  console.log(`     ${suggested.length}/${items.length} dòng có gợi ý`);
  if (suggested.length) {
    const one = await call(`${CF}/${suggested[0].id}`);
    check(
      'detail dòng tiền khớp list',
      JSON.stringify(one.d?.suggestedAccounting) ===
        JSON.stringify(suggested[0].suggestedAccounting),
      one.info,
    );
  }
} finally {
  if (restoreRule) {
    await call(`${INV}/account-mappings/${restoreRule.id}`, 'PATCH', {
      debitAccountId: restoreRule.debitAccountId,
    });
  }
  for (const id of createdBooks) await call(`${CF}/cash-books/${id}`, 'DELETE');
  // Con trước, mẹ sau.
  for (const id of [...created].reverse()) {
    const r = await call(`${COA}/${id}`, 'DELETE');
    check(`dọn tài khoản ${id.slice(0, 8)}`, r.status === 200, r.info);
  }
}
console.log(failed ? `\n${failed} FAIL` : '\nTẤT CẢ PASS');
process.exit(failed ? 1 : 0);
