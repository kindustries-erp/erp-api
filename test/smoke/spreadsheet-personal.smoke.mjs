// Smoke API Spreadsheet Personal (`/api/v2/spreadsheet-personal`) trên API đang chạy.
// Chạy: bun run test:smoke:spreadsheet-personal (nạp E2E_PASSWORD từ env hoặc erp-api/.env).
import { resolveApiUrl } from './e2e-ports.mjs';

const BASE = resolveApiUrl();
const EMAIL_A = process.env.E2E_TAO_EMAIL ?? 'ai-test-tao@example.com';
const EMAIL_B = process.env.E2E_DUYET_EMAIL ?? 'ai-test-admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD) {
  console.error('Thiếu E2E_PASSWORD.');
  process.exit(2);
}

const API = `${BASE}/api/v2/spreadsheet-personal`;

async function login(email) {
  const r = await fetch(`${BASE}/api/v2/auth-sessions/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const data = await r.json().catch(() => ({}));
  return data?.accessToken || data?.data?.accessToken || null;
}

async function main() {
  const tokenA = await login(EMAIL_A);
  const tokenB = await login(EMAIL_B);
  if (!tokenA || !tokenB) {
    console.error('Login failed for test accounts');
    process.exit(1);
  }

  // 1. Create spreadsheet as User A
  const createRes = await fetch(API, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenA}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      title: `Smoke Sheet ${Date.now()}`,
      activeSheetId: 's1',
      sheets: [
        {
          id: 's1',
          name: 'Sheet1',
          rowCount: 20,
          colCount: 10,
          freezeRow: 1,
          filterRow: 0,
          cells: {
            A1: { raw: 'Hạng mục', style: { bold: true } },
            B1: { raw: 'Số tiền', style: { bold: true, align: 'right' } },
            A2: { raw: 'Chi phí 1' },
            B2: { raw: '1500000', style: { format: 'currency_vnd' } },
            A3: { raw: 'Tổng', style: { bold: true } },
            B3: { raw: '=SUM(B2:B2)', style: { bold: true, format: 'currency_vnd' } },
          },
        },
      ],
    }),
  });
  const created = await createRes.json();
  if (createRes.status !== 201 && createRes.status !== 200) {
    throw new Error(`Create failed: ${createRes.status}`);
  }
  console.log('PASS  create spreadsheet-personal:', created.id);

  // 2. User B must get 403 Forbidden when accessing User A's spreadsheet
  const stealRes = await fetch(`${API}/${created.id}`, {
    headers: { Authorization: `Bearer ${tokenB}` },
  });
  if (stealRes.status !== 403) {
    throw new Error(`Expected 403 for cross-user access, got ${stealRes.status}`);
  }
  console.log('PASS  cross-user isolation (403)');

  // 3. Export .xlsx from saved record
  const exportRes = await fetch(`${API}/${created.id}/export`, {
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  const ct = exportRes.headers.get('content-type') || '';
  const buf = await exportRes.arrayBuffer();
  if (exportRes.status !== 200 || !ct.includes('spreadsheetml') || buf.byteLength < 1000) {
    throw new Error(`Export failed: status=${exportRes.status} ct=${ct} bytes=${buf.byteLength}`);
  }
  console.log('PASS  export .xlsx:', buf.byteLength, 'bytes');

  // 4. Soft delete + permanent cleanup
  const delRes = await fetch(`${API}/${created.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  if (!delRes.ok) throw new Error(`Soft delete failed: ${delRes.status}`);

  const purgeRes = await fetch(`${API}/${created.id}/permanent`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  if (!purgeRes.ok) throw new Error(`Hard delete failed: ${purgeRes.status}`);
  console.log('PASS  soft delete & permanent cleanup');
}

main().catch((err) => {
  console.error('FAIL ', err);
  process.exit(1);
});
