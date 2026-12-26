import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type {
  RunBranchResponseDto,
  RunLineResponseDto,
  RunPreviewResponseDto,
  RunState,
} from '../dto/asset-run.dto';
import type { CostSplit } from '../engines/cost-split.engine';
import { FixedAsset } from '../entities/fixed-asset.entity';
import { FixedAssetRun } from '../entities/fixed-asset-run.entity';
import { computeCharges, loadShares } from '../helpers/run-charges.helper';

type RawLine = Omit<RunLineResponseDto, 'splits' | 'remainingAfter'> & {
  splits: CostSplit[];
};

const byAmount = (rows: { amount: number }[]) =>
  rows.reduce((s, r) => s + Math.round(r.amount * 100), 0) / 100;

/** Bảng tính một tháng: chi nhánh đã chốt đọc số đã ghi, chi nhánh chưa chốt tính trực tiếp, không lưu nháp. */
@Injectable()
export class AssetRunQueryService {
  constructor(private readonly dataSource: DataSource) {}

  async preview(
    month: string,
    branchId?: string,
  ): Promise<RunPreviewResponseDto> {
    const m = this.dataSource.manager;
    const period = `${month}-01`;
    const [branches, runs, assets, posted, drafts] = await Promise.all([
      m.query(
        'SELECT id, name FROM branches_management WHERE is_deleted = false ORDER BY code',
      ) as Promise<{ id: string; name: string }[]>,
      m.find(FixedAssetRun, {
        where: { period, isDeleted: false, ...(branchId && { branchId }) },
      }),
      m.find(FixedAsset, {
        where: {
          status: 'IN_USE',
          isDeleted: false,
          ...(branchId && { branchId }),
        },
        order: { assetCode: 'ASC' },
      }),
      this.postedLines(period, branchId),
      m.query(
        `SELECT branch_id AS id, count(*)::int AS count FROM fixed_assets_finance
          WHERE status = 'DRAFT' AND is_deleted = false GROUP BY branch_id`,
      ) as Promise<{ id: string; count: number }[]>,
    ]);
    const names = new Map(branches.map((b) => [b.id, b.name]));
    const runOf = new Map(runs.map((r) => [r.branchId, r]));
    const open = assets.filter((a) => !runOf.has(a.branchId));
    const shares = await loadShares(
      m,
      open.map((a) => a.id),
    );

    const lines: RawLine[] = [...posted];
    const rows: RunBranchResponseDto[] = [];
    for (const branch of branches) {
      if (branchId && branch.id !== branchId) continue;
      const run = runOf.get(branch.id);
      let blocked: string[] = [];
      let own = posted.filter((l) => l.branchId === branch.id);
      if (!run) {
        const result = computeCharges(
          open.filter((a) => a.branchId === branch.id),
          shares,
          period,
        );
        blocked = result.blocked;
        own = result.charges.map(({ asset, ...c }) => ({
          assetId: asset.id,
          assetCode: asset.assetCode,
          name: asset.name,
          assetClass: asset.assetClass,
          branchId: asset.branchId,
          invoiceFlag: asset.invoiceFlag,
          originalCost: asset.originalCost,
          ...c,
        }));
        lines.push(...own);
      }
      rows.push({
        branchId: branch.id,
        branchName: branch.name,
        state: stateOf(!!run, blocked.length, own.length),
        runId: run?.id ?? null,
        postedAt: run?.postedAt ?? null,
        totalAmount: byAmount(own),
        assetCount: own.length,
        draftCount: drafts.find((d) => d.id === branch.id)?.count ?? 0,
        blockedBy: blocked,
      });
    }
    return {
      period,
      totalAmount: byAmount(lines),
      branches: rows,
      lines: lines.map((l) => ({
        ...l,
        remainingAfter:
          Math.round((l.originalCost - l.accumulatedAfter) * 100) / 100,
        splits: l.splits.map((s) => ({
          ...s,
          branchName: names.get(s.branchId) ?? null,
        })),
      })),
    };
  }

  private postedLines(period: string, branchId?: string): Promise<RawLine[]> {
    return this.dataSource.query(
      `SELECT l.asset_id AS "assetId", a.asset_code AS "assetCode", a.name, a.asset_class AS "assetClass",
              r.branch_id AS "branchId", l.invoice_flag AS "invoiceFlag", a.original_cost::float8 AS "originalCost",
              l.amount::float8 AS amount, l.accumulated_after::float8 AS "accumulatedAfter", l.splits
         FROM fixed_asset_run_lines_finance l
         JOIN fixed_asset_runs_finance r ON r.id = l.run_id AND r.is_deleted = false
         JOIN fixed_assets_finance a ON a.id = l.asset_id
        WHERE l.period = $1 AND ($2::uuid IS NULL OR r.branch_id = $2::uuid)
        ORDER BY a.asset_code`,
      [period, branchId ?? null],
    );
  }
}

function stateOf(posted: boolean, blocked: number, count: number): RunState {
  if (posted) return 'POSTED';
  if (blocked) return 'BLOCKED';
  return count ? 'READY' : 'EMPTY';
}
