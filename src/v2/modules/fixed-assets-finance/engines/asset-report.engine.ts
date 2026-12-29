import type {
  AssetFlowDto,
  AssetReportRowDto,
  LedgerCheckRowDto,
} from '../dto/asset-report-response.dto';
import type { AssetClass } from '../fixed-assets.constants';

export type FlowKind =
  | 'OPENING'
  | 'INCREASE'
  | 'CHARGE'
  | 'TRANSFER_IN'
  | 'TRANSFER_OUT'
  | 'ADJUST'
  | 'DECREASE';

export interface ReportFlowRow {
  branchId: string;
  assetClass: AssetClass;
  invoiceFlag: 0 | 1;
  kind: FlowKind;
  cost: number;
  accumulated: number;
}

export interface LedgerRow {
  account: string;
  branchId: string | null;
  invoiceFlag: number | null;
  posted: number;
  pending: number;
}

const FIELD = {
  OPENING: 'opening',
  INCREASE: 'increase',
  TRANSFER_IN: 'transferIn',
  TRANSFER_OUT: 'transferOut',
  ADJUST: 'adjust',
  DECREASE: 'decrease',
} as const;

const round = (v: number) => Math.round(v * 100) / 100;
const zero = (): AssetFlowDto => ({ cost: 0, accumulated: 0 });
type Names = ReadonlyMap<string, string>;

/** Gom biến động thành bảng tăng giảm: cuối kỳ bằng tổng mọi phần trước đó. */
export function toReportRows(
  flows: ReportFlowRow[],
  names: Names,
): AssetReportRowDto[] {
  const rows = new Map<string, AssetReportRowDto>();
  for (const f of flows) {
    const key = `${f.branchId}|${f.assetClass}|${f.invoiceFlag}`;
    const row = rows.get(key) ?? {
      branchId: f.branchId,
      branchName: names.get(f.branchId) ?? null,
      assetClass: f.assetClass,
      invoiceFlag: f.invoiceFlag,
      opening: zero(),
      increase: zero(),
      transferIn: zero(),
      transferOut: zero(),
      adjust: zero(),
      decrease: zero(),
      charge: 0,
      closing: zero(),
    };
    rows.set(key, row);
    if (f.kind === 'CHARGE') row.charge = round(row.charge + f.accumulated);
    else {
      const cell = row[FIELD[f.kind]];
      cell.cost = round(cell.cost + f.cost);
      cell.accumulated = round(cell.accumulated + f.accumulated);
    }
    row.closing.cost = round(row.closing.cost + f.cost);
    row.closing.accumulated = round(row.closing.accumulated + f.accumulated);
  }
  return [...rows.values()].sort((a, b) =>
    `${a.branchName}|${a.assetClass}|${1 - a.invoiceFlag}`.localeCompare(
      `${b.branchName}|${b.assetClass}|${1 - b.invoiceFlag}`,
    ),
  );
}

/** So sổ tài sản với sổ cái: 211 là giá gốc, 214 là hao mòn (dư Có), 242 là CCDC còn lại. */
export function toLedgerCheck(
  report: AssetReportRowDto[],
  ledger: LedgerRow[],
  names: Names,
): LedgerCheckRowDto[] {
  const rows = new Map<string, LedgerCheckRowDto>();
  const at = (account: string, branchId: string, flag: 0 | 1) => {
    const key = `${account}|${branchId}|${flag}`;
    const row = rows.get(key) ?? {
      account,
      branchId,
      branchName: names.get(branchId) ?? null,
      invoiceFlag: flag,
      register: 0,
      posted: 0,
      pending: 0,
      difference: 0,
    };
    rows.set(key, row);
    return row;
  };
  for (const r of report) {
    const { cost, accumulated } = r.closing;
    if (r.assetClass === 'TOOL') {
      at('242', r.branchId, r.invoiceFlag).register += cost - accumulated;
    } else {
      at('211', r.branchId, r.invoiceFlag).register += cost;
      at('214', r.branchId, r.invoiceFlag).register += accumulated;
    }
  }
  for (const l of ledger) {
    if (!l.branchId) continue;
    const sign = l.account === '214' ? -1 : 1;
    const row = at(l.account, l.branchId, l.invoiceFlag === 0 ? 0 : 1);
    row.posted += sign * l.posted;
    row.pending += sign * l.pending;
  }
  return [...rows.values()]
    .map((r) => ({
      ...r,
      register: round(r.register),
      posted: round(r.posted),
      pending: round(r.pending),
      difference: round(r.register - r.posted),
    }))
    .filter((r) => r.register || r.posted || r.pending)
    .sort((a, b) =>
      `${a.account}|${a.branchName}`.localeCompare(
        `${b.account}|${b.branchName}`,
      ),
    );
}
