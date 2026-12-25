import { FlowEventBus } from '@/v2/core/platform/flow-events';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { DataSource, EntityManager, In, Not } from 'typeorm';

import { isLineDeleted } from '@/v2/core/engines/link-override';
import type { StockVoucherActor } from '@/v2/core/flows/inventory-movements';
import { resolveGarageBranchId } from '@/v2/modules/branches-management/helpers/garage-branch.helper';
import { INVENTORY_MOVEMENTS_GARAGE_LEDGER } from '@/v2/modules/inventory-movements-garage-ledger/config/inventory-movements-garage-ledger.config';
import {
  GARAGE_ITEM_CATALOG,
  type GarageItemCatalog,
} from '@/v2/modules/items-garage/items-garage.tokens';
import {
  GARAGE_ISSUE_SOURCE_CASE,
  type GarageIssuePendingDto,
} from '../dto/inventory-movements-garage-issue-response.dto';
import { InventoryMovementsGarageIssue } from '../entities/inventory-movements-garage-issue.entity';
import { InventoryMovementsGarageIssueLine } from '../entities/inventory-movements-garage-issue-line.entity';
import {
  aggregateCaseStockLines,
  type CaseStockIssueAction,
  type CaseStockLineInput,
  parseCaseStockIssueFrom,
  planCaseStockIssue,
  type PlannedIssueLine,
} from '../helpers/case-stock-issue.planner';
import { readIssuePending } from '../helpers/garage-issue-source.mapper';
import { InventoryMovementsGarageIssueCommandService } from './inventory-movements-garage-issue-command.service';
import { InventoryMovementsGarageIssueQueryService } from './inventory-movements-garage-issue-query.service';

/** Phiếu xuất kho liên kết của một phiếu dịch vụ, trả ở chi tiết phiếu. */
export interface CaseStockIssueRef {
  id: string;
  voucherNo: string;
  status: string;
  pendingReason: GarageIssuePendingDto['reason'] | null;
  pendingItemCodes: string[];
}

export interface CaseStockIssueSyncResult {
  action: CaseStockIssueAction;
  issue: CaseStockIssueRef | null;
}

interface CaseRow {
  id: string;
  case_code: string;
  status: string;
  is_deleted: boolean;
  external_deleted_at: Date | null;
  created_at: Date;
  customer_name: string | null;
  created_by: string | null;
  branch_id: string | null;
}

interface CaseLineRow {
  product_code: string | null;
  product_name: string | null;
  description: string | null;
  unit_name: string | null;
  quantity: string | null;
  product_type_code: string | null;
  external_deleted_at: Date | null;
  overrides: Record<string, true> | null;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VOUCHER_NO_ATTEMPTS = 3;

/** Lỗi unique của số phiếu (`ux_garage_stock_issues_voucher_no`), không phải unique một phiếu sống mỗi nguồn. */
function isVoucherNoConflict(error: unknown): boolean {
  const driver = (
    error as { driverError?: { code?: string; constraint?: string } }
  )?.driverError;
  return (
    driver?.code === '23505' &&
    String(driver.constraint ?? '').includes('voucher_no')
  );
}

/**
 * Giữ phiếu xuất kho của một phiếu dịch vụ khớp với trạng thái và dòng phụ tùng của phiếu.
 * Chạy trong transaction của lệnh phiếu dịch vụ. Phiếu xuất lấy hàng ở kho của chi nhánh ghi trên phiếu
 * dịch vụ, trống thì chi nhánh mặc định của garage, cùng quy ước với phiếu nhận hàng mua.
 * Tắt khi chưa đặt `GARAGE_CASE_STOCK_ISSUE_FROM`.
 */
@Injectable()
export class GarageCaseStockIssueService {
  private readonly logger = new Logger(GarageCaseStockIssueService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly command: InventoryMovementsGarageIssueCommandService,
    private readonly query: InventoryMovementsGarageIssueQueryService,
    @Inject(GARAGE_ITEM_CATALOG) private readonly catalog: GarageItemCatalog,
    private readonly bus: FlowEventBus,
  ) {}

  /** Ngày bật tính năng; null là tắt. */
  enabledFrom(): Date | null {
    return parseCaseStockIssueFrom(process.env.GARAGE_CASE_STOCK_ISSUE_FROM);
  }

  /** Idempotent: gọi lại khi phiếu không đổi thì không sinh thêm phiếu xuất hay bút toán kho. */
  async syncCase(
    m: EntityManager,
    caseId: string,
    actorId: string | null,
  ): Promise<CaseStockIssueSyncResult> {
    const enabledFrom = this.enabledFrom();
    if (!enabledFrom) return { action: 'NONE', issue: null };
    const kase = await this.loadCase(m, caseId);
    if (!kase) return { action: 'NONE', issue: null };

    const existing = await this.findLive(m, caseId);
    const existingLines = existing
      ? await m.find(InventoryMovementsGarageIssueLine, {
          where: { voucherId: existing.id },
        })
      : [];
    const { lines, unknownCodes } = await this.wantedLines(m, caseId);
    const plan = planCaseStockIssue({
      caseStatus: kase.status,
      caseDeleted: kase.is_deleted || kase.external_deleted_at !== null,
      caseCreatedAt: new Date(kase.created_at),
      enabledFrom,
      lines,
      existing: existing && { status: existing.status, lines: existingLines },
    });
    if (plan.action === 'NONE') {
      return { action: 'NONE', issue: existing && toRef(existing) };
    }

    const actor = this.actorOf(actorId, existing, kase);
    const reason = `Theo phiếu dịch vụ ${kase.case_code}`;
    let issueId: string | null = null;
    if (plan.action === 'CANCEL') {
      await this.retire(m, existing!, actor, reason);
    } else {
      const unknown = unknownCodes.filter((code) =>
        plan.lines.some((line) => line.itemCode === code),
      );
      // Phiếu đã ghi sổ phải hoàn kho trước khi kiểm tồn cho bộ dòng mới: hàng nó đang giữ là hàng của chính phiếu này.
      const draft = existing?.status === 'DRAFT' ? existing : null;
      if (existing && !draft) await this.retire(m, existing, actor, reason);
      const branchId = await resolveGarageBranchId(m, kase.branch_id);
      const pending = await this.findBlocker(m, branchId, plan.lines, unknown);
      if (draft) {
        await this.command.updateDraft(
          draft.id,
          {
            branchId,
            lines: plan.lines,
            extraData: { pending: pending ?? null },
          },
          m,
        );
        issueId = draft.id;
      } else {
        issueId = await this.createDraft(
          m,
          kase,
          branchId,
          plan.lines,
          pending,
          actor?.id ?? null,
        );
      }
      if (!pending) await this.tryPost(m, issueId, actor);
    }
    const issue = issueId
      ? await m.findOne(InventoryMovementsGarageIssue, {
          where: { id: issueId },
        })
      : null;
    return { action: plan.action, issue: issue && toRef(issue) };
  }

  /** Phiếu xuất còn hiệu lực của phiếu dịch vụ, cho màn chi tiết. */
  async findByCase(
    caseId: string,
    manager?: EntityManager,
  ): Promise<CaseStockIssueRef | null> {
    const issue = await this.findLive(
      manager ?? this.dataSource.manager,
      caseId,
    );
    return issue && toRef(issue);
  }

  /**
   * Sau commit của lệnh phiếu dịch vụ: báo hạch toán chính phiếu (doanh thu không hóa đơn) và mọi phiếu xuất
   * của phiếu, kể cả đã hủy (giá vốn).
   */
  async publishChanged(
    caseId: string,
    actorId: string | null,
    invoiceIds: string[] = [],
  ): Promise<void> {
    const rows = (await this.dataSource.query(
      `SELECT "id" FROM "garage_stock_issues"
        WHERE "source_type" = $1 AND "source_id" = $2 AND "is_deleted" = false`,
      [GARAGE_ISSUE_SOURCE_CASE, caseId],
    )) as { id: string }[];
    await this.bus.publish([
      {
        type: 'DOCUMENT_CHANGED',
        scope: 'STOCK',
        ids: [caseId, ...rows.map((row) => row.id)],
        actorId: validUuid(actorId),
      },
      ...(invoiceIds.length
        ? [
            {
              type: 'DOCUMENT_CHANGED' as const,
              scope: 'INVOICE' as const,
              ids: invoiceIds,
              actorId: validUuid(actorId),
            },
          ]
        : []),
    ]);
  }

  private findLive(
    m: EntityManager,
    caseId: string,
  ): Promise<InventoryMovementsGarageIssue | null> {
    return m.findOne(InventoryMovementsGarageIssue, {
      where: {
        sourceType: GARAGE_ISSUE_SOURCE_CASE,
        sourceId: caseId,
        isDeleted: false,
        status: Not('CANCELLED'),
      },
    });
  }

  private async loadCase(
    m: EntityManager,
    caseId: string,
  ): Promise<CaseRow | null> {
    const rows = (await m.query(
      `SELECT "id", "case_code", "status", "is_deleted", "external_deleted_at",
              "created_at", "customer_name", "created_by", "branch_id"
         FROM "cases_garage" WHERE "id" = $1`,
      [caseId],
    )) as CaseRow[];
    return rows[0] ?? null;
  }

  /** Dòng phụ tùng của phiếu, đã gộp và đổi sang mã chuẩn của danh mục. Mã không có trong danh mục giữ nguyên. */
  private async wantedLines(
    m: EntityManager,
    caseId: string,
  ): Promise<{ lines: CaseStockLineInput[]; unknownCodes: string[] }> {
    const rows = (await m.query(
      `SELECT "product_code", "product_name", "description", "unit_name", "quantity",
              "product_type_code", "external_deleted_at", "overrides"
         FROM "case_lines_garage" WHERE "case_id" = $1 ORDER BY "line_number"`,
      [caseId],
    )) as CaseLineRow[];
    const raw = aggregateCaseStockLines(
      rows.map((row) => ({
        productCode: row.product_code,
        productName: row.product_name,
        description: row.description,
        unitName: row.unit_name,
        quantity: row.quantity,
        productTypeCode: row.product_type_code,
        deleted:
          row.external_deleted_at !== null ||
          isLineDeleted(row.overrides ?? {}),
      })),
    );
    if (raw.length === 0) return { lines: [], unknownCodes: [] };

    const matches = await this.catalog.match(raw, m, {
      nameFallback: 'whenNoCode',
    });
    const unknownCodes: string[] = [];
    const lines = raw.map((line, index): CaseStockLineInput => {
      const item = matches[index]?.item;
      if (!item) unknownCodes.push(line.itemCode);
      return {
        productCode: item?.itemCode ?? line.itemCode,
        productName: item?.itemName ?? line.itemName,
        unitName: item?.unit ?? line.unit,
        quantity: line.qty,
        productTypeCode: null,
      };
    });
    return { lines, unknownCodes };
  }

  /** Lý do chưa ghi sổ được: mã chưa có trong danh mục, hoặc kho của chi nhánh không đủ (cộng cả hàng có và không có hóa đơn). */
  private async findBlocker(
    m: EntityManager,
    branchId: string,
    lines: PlannedIssueLine[],
    unknownCodes: string[],
  ): Promise<GarageIssuePendingDto | null> {
    if (unknownCodes.length > 0) {
      return { reason: 'ITEM_NOT_IN_CATALOG', itemCodes: unknownCodes };
    }
    const ledger = INVENTORY_MOVEMENTS_GARAGE_LEDGER;
    const balances = await m.find(ledger.tables.balance, {
      where: {
        ledgerScope: ledger.ledgerScope,
        branchId,
        itemCode: In(lines.map((line) => line.itemCode)),
      } as never,
    });
    const onHand = new Map<string, number>();
    for (const row of balances) {
      onHand.set(
        row.itemCode,
        (onHand.get(row.itemCode) ?? 0) + Number(row.qtyOnHand ?? 0),
      );
    }
    const short = lines
      .filter((line) => (onHand.get(line.itemCode) ?? 0) < line.qty)
      .map((line) => line.itemCode);
    return short.length > 0
      ? { reason: 'INSUFFICIENT_STOCK', itemCodes: short }
      : null;
  }

  private async createDraft(
    m: EntityManager,
    kase: CaseRow,
    branchId: string,
    lines: PlannedIssueLine[],
    pending: GarageIssuePendingDto | null,
    actorId: string | null,
  ): Promise<string> {
    const voucherDate = new Date();
    // Số phiếu lấy theo max + 1 nên hai lệnh cùng lúc có thể trùng số. Tạo trong savepoint và lấy số lại,
    // để một lần trùng không làm hỏng transaction của lệnh phiếu dịch vụ.
    for (let attempt = 1; ; attempt++) {
      try {
        const saved = await m.transaction(async (savepoint) =>
          this.command.createDraft(
            { id: (validUuid(actorId) ?? null) as never, roles: [] },
            {
              voucherNo: await this.query.nextVoucherNo(voucherDate, savepoint),
              voucherDate,
              branchId,
              partnerName: kase.customer_name,
              remarks: `Xuất theo phiếu dịch vụ ${kase.case_code}`,
              sourceType: GARAGE_ISSUE_SOURCE_CASE,
              sourceId: kase.id,
              extraData: pending ? { pending } : {},
              lines,
            },
            savepoint,
          ),
        );
        return saved.id;
      } catch (error) {
        if (attempt >= VOUCHER_NO_ATTEMPTS || !isVoucherNoConflict(error)) {
          throw error;
        }
      }
    }
  }

  /**
   * Ghi sổ trong savepoint: sổ kho từ chối (tồn vừa bị phiếu khác lấy) thì chỉ hoàn tác phần ghi sổ,
   * phiếu xuất ở lại nháp và lệnh phiếu dịch vụ vẫn đi tiếp.
   */
  private async tryPost(
    m: EntityManager,
    issueId: string,
    actor: StockVoucherActor | null,
  ): Promise<void> {
    if (!actor) {
      this.logger.warn(
        `Phiếu xuất ${issueId} ở nháp: lệnh không có người thao tác để ghi nhật ký ghi sổ`,
      );
      return;
    }
    try {
      await m.transaction((savepoint) =>
        this.command.transition(issueId, 'post', actor, null, savepoint),
      );
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      await this.command.updateDraft(
        issueId,
        {
          extraData: {
            pending: { reason: 'INSUFFICIENT_STOCK', itemCodes: [] },
          },
        },
        m,
      );
    }
  }

  /** Bỏ phiếu xuất hiện có: nháp thì xóa mềm, đã ghi sổ thì hủy để đảo sổ kho. */
  private async retire(
    m: EntityManager,
    issue: InventoryMovementsGarageIssue,
    actor: StockVoucherActor | null,
    reason: string,
  ): Promise<void> {
    if (issue.status === 'DRAFT') {
      await this.command.softDelete(issue.id, m);
      return;
    }
    if (!actor) {
      throw new BadRequestException(
        `Không xác định được người thao tác để hủy phiếu xuất kho ${issue.voucherNo}`,
      );
    }
    await this.command.transition(issue.id, 'cancel', actor, reason, m);
  }

  /** Người ghi nhật ký: người thao tác lệnh; lệnh không mang người thao tác (sửa dòng) thì người tạo phiếu xuất, rồi người tạo phiếu dịch vụ. */
  private actorOf(
    actorId: string | null,
    existing: InventoryMovementsGarageIssue | null,
    kase: CaseRow,
  ): StockVoucherActor | null {
    const id =
      validUuid(actorId) ??
      validUuid(existing?.createdBy) ??
      validUuid(kase.created_by);
    return id ? { id, roles: [] } : null;
  }
}

function validUuid(value: string | null | undefined): string | null {
  return value && UUID_RE.test(value) ? value : null;
}

function toRef(issue: InventoryMovementsGarageIssue): CaseStockIssueRef {
  const pending = readIssuePending(issue);
  return {
    id: issue.id,
    voucherNo: issue.voucherNo,
    status: issue.status,
    pendingReason: pending?.reason ?? null,
    pendingItemCodes: pending?.itemCodes ?? [],
  };
}
