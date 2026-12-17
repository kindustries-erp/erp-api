/**
 * scripts/analyze-cases-garage-money.ts
 *
 * CHỈ ĐỌC. Đối chiếu các khoản tiền của `cases_garage` (xe KGARA_SYNC) với nguồn: khóa KGara ở đầu
 * phiếu, tổng dòng, cấn trừ và bảng lãi gộp. Dùng làm bằng chứng để chốt quy tắc tính của V2.
 * Phiên kết nối bị ép `default_transaction_read_only=on`; không có cờ ghi.
 *
 * Env: BẮT BUỘC chỉ định tường minh: <.env.xxx> | --env=<file> | --target=<tenant>-<stage> | ENV_FILE
 * Ví dụ: TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register \
 *   scripts/analyze-cases-garage-money.ts .env
 */
import 'reflect-metadata';
import { Client } from 'pg';
import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
  ScriptEnvError,
} from '../src/common/scripts/load-script-env';

type Row = Record<string, any>;

const SAMPLE_SIZE = 5;
const TOLERANCE = 1;

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const z = (v: unknown): number => num(v) ?? 0;
const same = (a: number, b: number) => Math.abs(a - b) <= TOLERANCE;
const fmt = (n: number) => Math.round(n).toLocaleString('vi-VN');

interface Check {
  label: string;
  /** Trả null khi không áp dụng được; ngược lại trả [giá trị A, giá trị B]. */
  pair: (c: Case) => [number, number] | null;
}

interface Case {
  code: string;
  status: string;
  excluded: boolean;
  g: Row;
  raw: Row;
  v1: Row;
  gp: Row | null;
  gpRows: number;
  lines: Row[];
  receipts: number | null;
  payments: number | null;
}

function runCheck(cases: Case[], check: Check): void {
  let applicable = 0;
  let count = 0;
  let sumDiff = 0;
  const samples: string[] = [];
  for (const c of cases) {
    const pair = check.pair(c);
    if (!pair) continue;
    applicable++;
    const [a, b] = pair;
    if (same(a, b)) continue;
    count++;
    sumDiff += a - b;
    if (samples.length < SAMPLE_SIZE) {
      samples.push(`${c.code} [${c.status}] ${fmt(a)} ≠ ${fmt(b)}`);
    }
  }
  console.log(
    `• ${check.label}: lệch ${count}/${applicable}, tổng (A−B) ${fmt(sumDiff)}`,
  );
  for (const s of samples) console.log(`    ${s}`);
}

function section(title: string): void {
  console.log(`\n=== ${title}`);
}

const rawNum = (c: Case, key: string) => num(c.raw[key]);
const lineSum = (c: Case, key: string) =>
  c.lines.reduce((s, l) => s + z(l[key]), 0);
const rawLineSum = (c: Case, key: string): number | null => {
  const list = c.raw.ListPhieuDichVuChiTiet;
  if (!Array.isArray(list)) return null;
  return list.reduce((s: number, l: Row) => s + z(l?.[key]), 0);
};
const withLines = (c: Case, a: number, b: number): [number, number] | null =>
  c.lines.length ? [a, b] : null;
const withRaw = (c: Case, a: number, key: string): [number, number] | null => {
  const b = rawNum(c, key);
  return b === null ? null : [a, b];
};

const paidDerived = (c: Case) => c.receipts ?? z(c.g.paid_amount);
const total = (c: Case) => z(c.g.total_amount_with_tax);

const CHECKS: Record<string, Check[]> = {
  'Tổng phải thu': [
    {
      label: 'đang lưu vs raw.TongTienThanhToan',
      pair: (c) => withRaw(c, total(c), 'TongTienThanhToan'),
    },
    {
      label: 'đang lưu vs raw.TienCoThue',
      pair: (c) => withRaw(c, total(c), 'TienCoThue'),
    },
    {
      label: 'đang lưu vs tổng tien_co_thue của dòng còn hiệu lực',
      pair: (c) => withLines(c, total(c), lineSum(c, 'tien_co_thue')),
    },
    {
      label: 'raw.TongTienThanhToan vs TienCoThue − TienChietKhau',
      pair: (c) => {
        const a = rawNum(c, 'TongTienThanhToan');
        const gross = rawNum(c, 'TienCoThue');
        return a === null || gross === null
          ? null
          : [a, gross - z(c.raw.TienChietKhau)];
      },
    },
    {
      label: 'raw.TongTienThanhToan vs TienThanhToanKH + TienThanhToanBH',
      pair: (c) => {
        const a = rawNum(c, 'TongTienThanhToan');
        const kh = rawNum(c, 'TienThanhToanKH');
        const bh = rawNum(c, 'TienThanhToanBH');
        return a === null || (kh === null && bh === null)
          ? null
          : [a, z(kh) + z(bh)];
      },
    },
    {
      label: 'raw.TienCoThue vs tổng TienCoThue các dòng trong raw',
      pair: (c) => {
        const a = rawNum(c, 'TienCoThue');
        const b = rawLineSum(c, 'TienCoThue');
        return a === null || b === null ? null : [a, b];
      },
    },
    {
      label: 'raw.TienCoThue vs TienChuaThue + TienThue',
      pair: (c) => {
        const a = rawNum(c, 'TienCoThue');
        const pre = rawNum(c, 'TienChuaThue');
        return a === null || pre === null ? null : [a, pre + z(c.raw.TienThue)];
      },
    },
  ],
  'Đã thu / còn thu': [
    {
      label: 'paid_amount lưu vs tổng RECEIPT (phiếu có RECEIPT)',
      pair: (c) =>
        c.receipts === null ? null : [z(c.g.paid_amount), c.receipts],
    },
    {
      label: 'phiếu KHÔNG có RECEIPT nhưng paid_amount lưu khác 0',
      pair: (c) => (c.receipts !== null ? null : [z(c.g.paid_amount), 0]),
    },
    {
      label: 'paid_amount lưu vs raw.TienDaThanhToan',
      pair: (c) => withRaw(c, z(c.g.paid_amount), 'TienDaThanhToan'),
    },
    {
      label: 'outstanding lưu vs max(0, tổng − đã thu dẫn xuất)',
      pair: (c) => [
        z(c.g.outstanding_amount),
        Math.max(0, total(c) - paidDerived(c)),
      ],
    },
    {
      label: 'thu dư: đã thu dẫn xuất vượt tổng phải thu',
      pair: (c) => [Math.max(paidDerived(c), total(c)), total(c)],
    },
  ],
  'Chi phí / đã chi': [
    {
      label: 'cost lưu vs kgara_gross_profit.chi_phi',
      pair: (c) =>
        num(c.gp?.chi_phi) === null ? null : [z(c.g.cost), z(c.gp?.chi_phi)],
    },
    {
      label: 'cost lưu vs raw.TongVon (khóa do ERP chèn)',
      pair: (c) => withRaw(c, z(c.g.cost), 'TongVon'),
    },
    {
      label: 'cost lưu vs tổng TongVon các dòng raw (khóa do ERP chèn)',
      pair: (c) => {
        const b = rawLineSum(c, 'TongVon');
        return b ? [z(c.g.cost), b] : null;
      },
    },
    {
      label: 'cost lưu vs tổng gia_von_phu_tung của dòng',
      pair: (c) => withLines(c, z(c.g.cost), lineSum(c, 'gia_von_phu_tung')),
    },
    {
      label: 'chi dư: đã chi vượt chi phí',
      pair: (c) => [Math.max(z(c.payments), z(c.g.cost)), z(c.g.cost)],
    },
  ],
  'Doanh thu / lãi': [
    {
      label: 'revenue lưu vs kgara_gross_profit.doanh_thu',
      pair: (c) =>
        num(c.gp?.doanh_thu) === null
          ? null
          : [z(c.g.revenue), z(c.gp?.doanh_thu)],
    },
    {
      label: 'revenue lưu vs tổng phải thu',
      pair: (c) => [z(c.g.revenue), total(c)],
    },
    {
      label: 'revenue lưu vs raw.TienChuaThue',
      pair: (c) => withRaw(c, z(c.g.revenue), 'TienChuaThue'),
    },
    {
      label: 'revenue lưu vs tổng phải thu − VAT',
      pair: (c) => [
        z(c.g.revenue),
        total(c) - z(c.raw.TienThueKH ?? c.raw.TienThue),
      ],
    },
    {
      label: 'profit lưu vs revenue − cost',
      pair: (c) => [z(c.g.profit), z(c.g.revenue) - z(c.g.cost)],
    },
    {
      label: 'gross_profit: loi_nhuan vs doanh_thu − chi_phi',
      pair: (c) =>
        c.gp ? [z(c.gp.loi_nhuan), z(c.gp.doanh_thu) - z(c.gp.chi_phi)] : null,
    },
  ],
};

/** Tổng bút toán của dòng lãi gộp; TK 521 là giảm trừ doanh thu. */
function journal(c: Case): { all: number; discount: number } | null {
  const items: Row[] = c.gp?.journal_items ?? [];
  if (!items.length) return null;
  let all = 0;
  let discount = 0;
  for (const item of items) {
    const amount = Math.max(0, z(item.ChiPhi ?? item.GiaTriTien));
    all += amount;
    if (String(item.TaiKhoanNoCode ?? '').trim() === '521') discount += amount;
  }
  return { all, discount };
}

const hasDetail = (c: Case) => rawNum(c, 'TongTienThanhToan') !== null;

const SOURCE_CHECKS: Check[] = [
  {
    label: 'raw.TongTienThanhToan vs TongTienHang + TienThue',
    pair: (c) =>
      hasDetail(c)
        ? [
            z(c.raw.TongTienThanhToan),
            z(c.raw.TongTienHang) + z(c.raw.TienThue),
          ]
        : null,
  },
  {
    label: 'raw.TienChuaThue vs tổng TienChuaThue các dòng trong raw',
    pair: (c) => {
      const b = rawLineSum(c, 'TienChuaThue');
      return hasDetail(c) && b !== null ? [z(c.raw.TienChuaThue), b] : null;
    },
  },
  {
    label: 'lãi gộp: chi_phi vs tổng MỌI bút toán (gồm TK 521)',
    pair: (c) => {
      const j = journal(c);
      return j ? [z(c.gp?.chi_phi), j.all] : null;
    },
  },
  {
    label: 'lãi gộp: doanh_thu vs raw.TongTienHang (sau chiết khấu)',
    pair: (c) =>
      c.gp && hasDetail(c) ? [z(c.gp.doanh_thu), z(c.raw.TongTienHang)] : null,
  },
  {
    label: 'lãi gộp: doanh_thu − TK 521 vs raw.TongTienHang',
    pair: (c) => {
      const j = journal(c);
      return j && hasDetail(c)
        ? [z(c.gp?.doanh_thu) - j.discount, z(c.raw.TongTienHang)]
        : null;
    },
  },
  {
    label: 'TK 521 đang nằm trong chi phí (phiếu có TK 521)',
    pair: (c) => {
      const j = journal(c);
      return j?.discount ? [j.discount, 0] : null;
    },
  },
];

/** Cùng một khoản thu có thể bị ghi hai lần: nhập tay và cấn trừ ngân hàng cùng số tiền. */
async function reportDoubleReceipts(
  client: Client,
  cases: Case[],
): Promise<void> {
  const rows = (
    await client.query(
      `SELECT DISTINCT a.case_id, a.amount FROM kgara_case_settlements a
         JOIN kgara_case_settlements b ON b.case_id = a.case_id AND b.amount = a.amount
          AND b.settlement_type = 'RECEIPT' AND b.bank_transaction_id IS NOT NULL
        WHERE a.settlement_type = 'RECEIPT' AND a.source_channel = 'OFF_SYSTEM_MANUAL'`,
    )
  ).rows as Row[];
  const byId = new Map(cases.map((c) => [c.g.id as string, c]));
  const hit = rows.filter((r) => byId.has(r.case_id));
  const ids = [...new Set(hit.map((r) => r.case_id as string))];
  const over = ids.filter((id) => {
    const c = byId.get(id) as Case;
    return paidDerived(c) > total(c) + TOLERANCE;
  });
  section('Nghi thu trùng (nhập tay + cấn trừ ngân hàng cùng số tiền)');
  console.log(
    `• ${ids.length} phiếu, ${fmt(hit.reduce((s, r) => s + z(r.amount), 0))}; trong đó ${over.length} phiếu thu dư`,
  );
  console.log(
    `    ${ids
      .slice(0, SAMPLE_SIZE)
      .map((id) => byId.get(id)?.code)
      .join(', ')}`,
  );
}

function reportRawKeys(cases: Case[]): void {
  section('Khóa tiền trong raw_data (số phiếu có khóa / khác 0)');
  const stats = new Map<string, [number, number]>();
  for (const c of cases) {
    for (const [key, value] of Object.entries(c.raw)) {
      if (
        !/tien|tongvon|doanhthu|chiphi|loinhuan|thue|cost|financial/i.test(key)
      )
        continue;
      const s = stats.get(key) ?? [0, 0];
      s[0]++;
      if (typeof value === 'object' ? value !== null : z(value) !== 0) s[1]++;
      stats.set(key, s);
    }
  }
  for (const [key, [has, nonZero]] of [...stats].sort()) {
    console.log(`  ${key}: ${has} / ${nonZero}`);
  }
}

function reportCoverage(cases: Case[]): void {
  section('Độ phủ nguồn');
  const count = (label: string, f: (c: Case) => boolean) => {
    const hit = cases.filter(f);
    console.log(
      `• ${label}: ${hit.length} ${hit
        .slice(0, SAMPLE_SIZE)
        .map((c) => c.code)
        .join(', ')}`,
    );
  };
  count('không có raw_data', (c) => Object.keys(c.raw).length === 0);
  count('raw không có TongTienThanhToan (chưa tải chi tiết)', (c) => {
    return rawNum(c, 'TongTienThanhToan') === null;
  });
  count('không có dòng hạng mục còn hiệu lực', (c) => c.lines.length === 0);
  count('không có dòng lãi gộp', (c) => !c.gp);
  count('khớp nhiều hơn 1 dòng lãi gộp', (c) => c.gpRows > 1);
  count('raw do ERP chèn financialSummary', (c) => !!c.raw.financialSummary);
  count('raw do ERP chèn costBreakdown', (c) => !!c.raw.costBreakdown);
  count(
    'hoàn thành, tổng > 0 nhưng chi phí 0',
    (c) => c.status === 'COMPLETED' && total(c) > 0 && !z(c.g.cost),
  );
  count('có khoản tiền âm', (c) =>
    ['total_amount_with_tax', 'paid_amount', 'cost', 'revenue'].some(
      (k) => z(c.g[k]) < 0,
    ),
  );
  count(
    'tổng > 0 nhưng mọi dòng bằng 0',
    (c) => total(c) > 0 && c.lines.length > 0 && !lineSum(c, 'tien_co_thue'),
  );
  count(
    'có RECEIPT/PAYMENT',
    (c) => c.receipts !== null || c.payments !== null,
  );
  const overridden = new Map<string, number>();
  for (const c of cases) {
    for (const key of Object.keys(c.g.overrides ?? {})) {
      overridden.set(key, (overridden.get(key) ?? 0) + 1);
    }
  }
  console.log(`• override ở V2: ${JSON.stringify([...overridden])}`);
}

/** Tab Tổng quan cộng cột đang lưu; tab Phiếu dịch vụ tính đã thu từ cấn trừ. */
function reportDashboardGap(cases: Case[]): void {
  section('Lệch hai tab (bỏ phiếu loại khỏi báo cáo và phiếu hủy)');
  const scoped = cases.filter((c) => !c.excluded && c.status !== 'CANCELLED');
  for (const [label, filtered] of [
    ['mọi trạng thái', scoped],
    ['chỉ hoàn thành', scoped.filter((c) => c.status === 'COMPLETED')],
  ] as const) {
    let storedPaid = 0;
    let derivedPaid = 0;
    let storedOut = 0;
    let derivedOut = 0;
    for (const c of filtered) {
      storedPaid += z(c.g.paid_amount);
      derivedPaid += paidDerived(c);
      storedOut += z(c.g.outstanding_amount);
      derivedOut += Math.max(0, total(c) - paidDerived(c));
    }
    console.log(
      `• ${label} (${filtered.length} phiếu): đã thu tổng quan ${fmt(storedPaid)} / danh sách ${fmt(derivedPaid)}; còn thu tổng quan ${fmt(storedOut)} / danh sách ${fmt(derivedOut)}`,
    );
  }
}

async function load(client: Client): Promise<Case[]> {
  const q = async (sql: string) => (await client.query(sql)).rows as Row[];
  const heads = await q(
    `SELECT g.*, k.raw_data, k.tien_co_thue AS v1_total, k.tien_da_thanh_toan AS v1_paid,
            k.hd_phieu_dich_vu_id, k.so_chung_tu, k.account_key AS v1_account_key
       FROM cases_garage g JOIN kgara_cases k ON k.id = g.id
      WHERE g.origin = 'KGARA_SYNC' AND g.is_deleted = false ORDER BY g.case_code`,
  );
  const lines = await q(
    `SELECT s.* FROM kgara_case_services s WHERE s.deleted_at IS NULL`,
  );
  const settlements = await q(
    `SELECT case_id, settlement_type, SUM(COALESCE(amount, 0)) AS amount
       FROM kgara_case_settlements WHERE case_id IS NOT NULL GROUP BY 1, 2`,
  );
  const gps = await q(
    `SELECT hd_phieu_dich_vu_id, vu_viec_code, branch_external_id, doanh_thu, chi_phi, loi_nhuan, raw_data->'journal_items' AS journal_items
       FROM kgara_gross_profit ORDER BY updated_at DESC`,
  );
  const lineKey = (r: Row) => `${r.hd_phieu_dich_vu_id}|${r.account_key}`;
  const linesBy = new Map<string, Row[]>();
  for (const l of lines) {
    linesBy.set(lineKey(l), [...(linesBy.get(lineKey(l)) ?? []), l]);
  }
  const settled = new Map(
    settlements.map((s) => [`${s.case_id}|${s.settlement_type}`, z(s.amount)]),
  );
  return heads.map((h) => {
    const matched = gps.filter(
      (p) =>
        p.hd_phieu_dich_vu_id === h.hd_phieu_dich_vu_id ||
        (h.so_chung_tu &&
          p.vu_viec_code === h.so_chung_tu &&
          p.branch_external_id === h.branch_external_id),
    );
    return {
      code: h.case_code,
      status: h.status,
      excluded: h.exclude_from_reports === true || !!h.external_deleted_at,
      g: h,
      raw: (h.raw_data ?? {}) as Row,
      v1: h,
      gp: matched[0] ?? null,
      gpRows: matched.length,
      lines: linesBy.get(`${h.hd_phieu_dich_vu_id}|${h.v1_account_key}`) ?? [],
      receipts: settled.get(`${h.id}|RECEIPT`) ?? null,
      payments: settled.get(`${h.id}|PAYMENT`) ?? null,
    };
  });
}

async function main() {
  const argv = process.argv.slice(2);
  const scriptEnv = resolveScriptEnv({ argv });
  if (!scriptEnv.explicit) {
    throw new ScriptEnvError('Phải chỉ định file env tường minh.');
  }
  if (argv.includes('--apply')) {
    throw new ScriptEnvError('Script chỉ đọc, không nhận --apply.');
  }
  console.log(describeScriptEnv(scriptEnv, getWriteGuard(scriptEnv, argv)));

  const client = new Client({
    connectionString: scriptEnv.databaseUrl,
    ssl: scriptEnv.ssl,
    options: '-c default_transaction_read_only=on',
  });
  await client.connect();
  try {
    const info = (
      await client.query(
        `SELECT current_database() AS db, current_setting('default_transaction_read_only') AS ro`,
      )
    ).rows[0];
    console.log(`📌 current_database() = ${info.db}, read_only = ${info.ro}`);
    await client.query('BEGIN TRANSACTION READ ONLY');
    const cases = await load(client);
    console.log(`Số phiếu KGARA_SYNC còn hiệu lực: ${cases.length}`);
    const origins = await client.query(
      `SELECT origin, count(*)::int AS n FROM cases_garage WHERE is_deleted = false GROUP BY 1`,
    );
    console.log(`Theo nguồn: ${JSON.stringify(origins.rows)}`);
    reportCoverage(cases);
    reportRawKeys(cases);
    for (const [title, checks] of Object.entries(CHECKS)) {
      section(`${title} (A ≠ B)`);
      for (const check of checks) runCheck(cases, check);
    }
    section('Bất biến nguồn và chiết khấu (A ≠ B)');
    for (const check of SOURCE_CHECKS) runCheck(cases, check);
    await reportDoubleReceipts(client, cases);
    reportDashboardGap(cases);
    await client.query('ROLLBACK');
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
