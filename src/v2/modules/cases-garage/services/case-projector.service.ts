import {
  ConflictException,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { DataSource, EntityManager, FindOptionsWhere, In } from 'typeorm';
import { KgaraCase } from '@/kgara-api-core/entities/kgara_case.entity';
import { KgaraCaseService } from '@/kgara-api-core/entities/kgara_case_service.entity';
import type { GarageCaseProjectorPort } from '@/kgara-api-core/hub/case-projector.port';
import { BranchManagementExternalLink } from '@/v2/modules/branches-management/entities/branch-management-external-link.entity';
import { CaseGarage } from '../entities/case-garage.entity';
import { CaseOrigin, type CaseStatus } from '../entities/case-garage.enums';
import { CaseLineGarage } from '../entities/case-line-garage.entity';
import {
  findOjCategoryId,
  isOjAccount,
  ojClassificationFields,
  withoutOjOverrides,
} from '../helpers/case-oj-classification.helper';
import {
  applyProjection,
  isLineDeleted,
  type OverrideMap,
} from '../helpers/case-override.helper';
import { indexKgaraRawLines } from '../helpers/kgara-case-line-quote.mapper';
import { syncStageOnStatusChange } from '../helpers/case-progress-stage.closer';
import {
  kgaraCaseToCaseGarage,
  kgaraServiceToCaseService,
} from '../helpers/kgara-case.mapper';
import { CASE_ERP_FIELD_KEYS } from '../helpers/case-erp-field.helper';
import { refreshCaseDebts } from '../ports/case-debts-refresher.port';
import { resolveStoredAmounts } from '../rules/case-amounts.rules';
import {
  internalPaidOf,
  isInternalPaymentApplied,
} from '../rules/internal-payment.rules';
import { CASE_RECEIVED_SQL } from '../helpers/case-voucher-lines.sql';
import {
  findLegacyGrossProfit,
  toGrossProfitSource,
} from '../legacy-source/legacy-case-cost';

const KGARA_SOURCE = 'KGARA';

export type ProjectResult = 'created' | 'updated' | 'skipped';

/**
 * Chiếu vụ việc V1 (`kgara_cases` + `kgara_case_services`) sang `cases_garage` + `case_lines_garage`.
 * Chỉ gọi mapper (không map tay). Cùng UUID, `origin=KGARA_SYNC`, idempotent theo `id` và
 * `(accountKey, externalId)` của dòng; chép nguyên chi nhánh KGara và `accountKey` từ V1.
 * Luôn ghi `sourceSnapshot`; chỉ ghi cột hiệu lực cho field chưa bị override ở v2. Field ERP
 * (`CASE_ERP_FIELD_KEYS`) chỉ chép khi tạo mới.
 */
@Injectable()
export class CaseProjectorService implements GarageCaseProjectorPort {
  private readonly logger = new Logger(CaseProjectorService.name);

  constructor(
    private readonly dataSource: DataSource,
    @Optional()
    private readonly moduleRef?: ModuleRef,
  ) {}

  /** Cổng sync KGara: chiếu vụ việc rồi dựng lại sổ nợ v2 sau khi commit. */
  async projectCase(caseId: string): Promise<void> {
    await this.project(caseId);
    await refreshCaseDebts(this.moduleRef, this.logger, caseId);
  }

  async project(caseId: string): Promise<ProjectResult> {
    return this.dataSource.transaction(async (m) => {
      const v1 = await m.findOne(KgaraCase, { where: { id: caseId } });
      if (!v1) return 'skipped';
      if (!v1.branchExternalId) {
        this.logger.warn(`Bỏ qua ${caseId}: V1 chưa có chi nhánh KGara.`);
        return 'skipped';
      }
      const existing = await m.findOne(CaseGarage, { where: { id: caseId } });
      if (existing && existing.origin !== CaseOrigin.KGARA_SYNC)
        return 'skipped';

      const mapped = kgaraCaseToCaseGarage(v1);
      mapped.branchId = await this.resolveBranchId(m, v1);
      const lines = await this.mapLines(m, v1);
      const { amounts, dataWarnings } = await this.resolveAmounts(
        m,
        v1,
        (existing?.overrides?.status ? existing.status : mapped.status)!,
        existing,
        lines,
        existing?.overrides?.completedAt
          ? existing.completedAt
          : (mapped.completedAt ?? null),
      );
      Object.assign(mapped, amounts);
      // Xe tài khoản OJ luôn là phân loại OJ: ghi đè giá trị nguồn và bỏ override phân loại ở v2.
      const isOj = isOjAccount(v1.accountKey);
      let overrides = existing?.overrides ?? {};
      if (isOj) {
        Object.assign(
          mapped,
          ojClassificationFields(await findOjCategoryId(m)),
        );
        overrides = withoutOjOverrides(overrides);
      }
      const { snapshot, patch } = applyProjection(
        mapped as Record<string, unknown>,
        overrides,
      );
      if (existing) {
        const { id: _id, createdAt: _c, updatedAt: _u, ...fields } = patch;
        // Field ERP do v2 sở hữu sau lần tạo (xe OJ vẫn luôn mang phân loại OJ).
        const ojKeys = isOj ? Object.keys(ojClassificationFields(null)) : [];
        for (const key of CASE_ERP_FIELD_KEYS) {
          if (!ojKeys.includes(key)) delete fields[key];
        }
        await m.update(CaseGarage, { id: caseId }, {
          ...fields,
          dataWarnings,
          ...(isOj ? { overrides } : {}),
          sourceSnapshot: snapshot,
        } as never);
        // Status KGara đổi (không bị override ở v2): đồng bộ công đoạn như đổi tay.
        const nextStatus = fields.status as CaseStatus | undefined;
        if (nextStatus && nextStatus !== existing.status) {
          await syncStageOnStatusChange(m, existing, nextStatus, '');
        }
      } else {
        await m.insert(CaseGarage, {
          ...mapped,
          dataWarnings,
          sourceSnapshot: snapshot,
          overrides: {},
        } as never);
      }
      await this.projectLines(m, v1.id, lines);
      return existing ? 'updated' : 'created';
    });
  }

  /**
   * Tính lại tiền và cảnh báo của phiếu đồng bộ theo status đang hiệu lực, trong transaction của lệnh
   * ghi v2. Không đụng field khác và dòng hạng mục; field đã sửa đè giữ nguyên. Phiếu nhập tay bỏ qua.
   */
  async recomputeAmounts(m: EntityManager, caseId: string): Promise<void> {
    const existing = await m.findOne(CaseGarage, { where: { id: caseId } });
    if (!existing || existing.origin !== CaseOrigin.KGARA_SYNC) return;
    const v1 = await m.findOne(KgaraCase, { where: { id: caseId } });
    if (!v1) {
      throw new ConflictException(
        'Không còn dữ liệu KGara của phiếu nên không tính lại được tiền.',
      );
    }
    const { amounts, dataWarnings } = await this.resolveAmounts(
      m,
      v1,
      existing.status,
      existing,
      await this.mapLines(m, v1),
      existing.completedAt,
    );
    const { snapshot, patch } = applyProjection(
      { ...amounts } as Record<string, unknown>,
      existing.overrides ?? {},
    );
    await m.update(CaseGarage, { id: caseId }, {
      ...patch,
      dataWarnings,
      sourceSnapshot: { ...existing.sourceSnapshot, ...snapshot },
    } as never);
  }

  /** Số tiền và mã cảnh báo theo quy tắc v2; dùng chung cho chiếu phiếu và tính lại. */
  private async resolveAmounts(
    m: EntityManager,
    v1: KgaraCase,
    status: CaseStatus,
    existing: CaseGarage | null,
    lines: Partial<CaseLineGarage>[],
    completedAt: Date | null,
  ) {
    const overrides: OverrideMap = existing?.overrides ?? {};
    const grossProfit = await findLegacyGrossProfit(m, v1);
    const [received]: Array<{ amount: string }> = await m.query(
      CASE_RECEIVED_SQL,
      [v1.id],
    );
    return resolveStoredAmounts({
      status,
      raw: v1.rawData as Record<string, unknown> | undefined,
      grossProfit: toGrossProfitSource(grossProfit),
      lines: lines
        .filter((l) => !l.externalDeletedAt)
        .map((l) => ({
          productTypeCode: l.productTypeCode ?? null,
          amountBeforeTax: l.amountBeforeTax,
          costAllocationType: l.costAllocationType ?? null,
        })),
      receipts: Number(received?.amount) || 0,
      overriddenTotal: overrides.totalAmountWithTax
        ? existing?.totalAmountWithTax
        : undefined,
      completedAt,
      internalPaid: isInternalPaymentApplied(existing?.quoteDetail)
        ? internalPaidOf(existing?.quoteDetail)
        : null,
    });
  }

  /** Liên kết chi nhánh KGara → chi nhánh ERP; chưa có liên kết thì để null, không đoán. */
  private async resolveBranchId(
    m: EntityManager,
    v1: KgaraCase,
  ): Promise<string | null> {
    const links = await m.find(BranchManagementExternalLink, {
      where: {
        source: KGARA_SOURCE,
        externalId: v1.branchExternalId as string,
        accountKey: In([v1.accountKey, '']),
        isDeleted: false,
      },
    });
    const exact = links.find((l) => l.accountKey === v1.accountKey);
    return (exact ?? links[0])?.branchId ?? null;
  }

  /** Dòng V1 đã map sang v2, đánh số theo thứ tự tạo; bỏ dòng thiếu khóa. */
  private async mapLines(
    m: EntityManager,
    v1: KgaraCase,
  ): Promise<Partial<CaseLineGarage>[]> {
    const lines = await m.find(KgaraCaseService, {
      where: { hdPhieuDichVuId: v1.hdPhieuDichVuId, accountKey: v1.accountKey },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    const rawLines = indexKgaraRawLines(v1.rawData);
    return lines.flatMap((line, i) => {
      if (!line.hdPhieuDichVuChiTietId) {
        this.logger.warn(
          `Bỏ qua dòng ${line.id} của ${v1.id}: thiếu hd_phieu_dich_vu_chi_tiet_id.`,
        );
        return [];
      }
      return [kgaraServiceToCaseService(line, v1.id, i + 1, rawLines)];
    });
  }

  private async projectLines(
    m: EntityManager,
    caseId: string,
    lines: Partial<CaseLineGarage>[],
  ): Promise<void> {
    if (!lines.length) return;
    const current = await m.find(CaseLineGarage, {
      where: { caseId },
    });
    const byExternal = new Map(
      current.filter((l) => l.externalId).map((l) => [l.externalId, l]),
    );
    for (const mapped of lines) {
      const found = byExternal.get(mapped.externalId as string);
      const overrides: OverrideMap = found?.overrides ?? {};
      const { snapshot, patch } = applyProjection(
        mapped as Record<string, unknown>,
        overrides,
      );
      if (found) {
        const { createdAt: _c, updatedAt: _u, ...fields } = patch;
        // Dòng đã xóa ở v2 (`_deleted`): chỉ cập nhật snapshot, không hồi sinh.
        const values = isLineDeleted(overrides) ? {} : fields;
        await m.update(CaseLineGarage, { id: found.id }, {
          ...values,
          sourceSnapshot: snapshot,
        } as never);
      } else {
        await m.insert(CaseLineGarage, {
          ...mapped,
          sourceSnapshot: snapshot,
          overrides: {},
        } as never);
      }
    }
  }
}
