import { Injectable, Logger } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { DataSource, EntityManager } from 'typeorm';
import { ErpEntityAttributeValue } from '@/module-config/entities/erp_entity_attribute_value.entity';
import { StrictCustomFieldsHelper } from '@/module-config/helpers/strict-custom-fields.helper';
import type { CaseCustomAttributes } from '../dto/case-config.types';
import { CaseGarage } from '../entities/case-garage.entity';
import { CaseOrigin } from '../entities/case-garage.enums';
import {
  CaseClassificationInput,
  resolveClassification,
} from '../helpers/case-classification.helper';
import {
  buildErpFieldWrite,
  CASE_ERP_FIELD_KEYS,
  CASE_V2_ONLY_FIELD_KEYS,
  normalizeCompletionNote,
  pickV2Only,
} from '../helpers/case-erp-field.helper';
import {
  assertOjClassificationEdit,
  findOjCategoryId,
  isOjAccount,
  ojClassificationFields,
} from '../helpers/case-oj-classification.helper';
import { sameValue } from '../helpers/case-override.helper';
import { refreshCaseDebts } from '../ports/case-debts-refresher.port';
import { syncNativeCaseDebt } from '../helpers/native-case-debt.notify';
import {
  isOjClassification,
  resolveOjExcludeFromDebt,
} from '../rules/case-oj-debt.rules';
import { CaseCommandService } from './case-command.service';

const MODULE_KEY = 'GARAGE_CASE';
/** Đổi một trong các field này thì công nợ của vụ việc có thể đổi. */
const DEBT_KEYS = [
  'classification',
  'excludeFromDebt',
  'excludeFromReports',
] as const;

export interface CaseConfigInput extends CaseClassificationInput {
  excludeFromReports?: boolean;
  excludeFromDebt?: boolean;
  internalNotes?: string | null;
  completionNote?: string | null;
  separateInvoiceLines?: boolean;
  /** Khóa là id hoặc mã định nghĩa; giá trị rỗng là xóa; khóa không gửi giữ nguyên. */
  customAttributes?: Record<string, unknown>;
}

/** Ảnh chụp field ERP cho nhật ký kiểm toán. */
export type CaseConfigSnapshot = Record<string, unknown> & {
  customAttributes: CaseCustomAttributes;
};

export interface CaseConfigChange {
  before: CaseConfigSnapshot;
  after: CaseConfigSnapshot;
  /** Phiếu đồng bộ có thay đổi ảnh hưởng công nợ: gọi sổ nợ sau khi commit. */
  debtsStale: boolean;
}

/**
 * Ghi cấu hình ERP của vụ việc (phân loại, cờ loại trừ, ghi chú, thuộc tính tùy chỉnh) trong một
 * transaction có khóa dòng. Field ERP do V2 sở hữu: không sinh sửa đè, sync KGara không ghi đè.
 */
@Injectable()
export class CaseConfigCommandService {
  private readonly logger = new Logger(CaseConfigCommandService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly cases: CaseCommandService,
    private readonly moduleRef: ModuleRef,
  ) {}

  async updateConfig(
    branchId: string | undefined,
    id: string,
    input: CaseConfigInput,
  ): Promise<CaseConfigChange> {
    const change = await this.dataSource.transaction(async (m) => {
      const current = await this.cases.findOwned(m, branchId, id, true);
      return this.applyInTransaction(m, current, input);
    });
    await this.afterCommit(id, change);
    return change;
  }

  /** Gọi sau khi transaction đã commit. */
  async afterCommit(id: string, change: CaseConfigChange): Promise<void> {
    if (change.debtsStale) {
      await refreshCaseDebts(this.moduleRef, this.logger, id);
    }
  }

  /** `current` phải đã được khóa trong `m`. Người gọi phải gọi `afterCommit` sau khi commit. */
  async applyInTransaction(
    m: EntityManager,
    current: CaseGarage,
    input: CaseConfigInput,
  ): Promise<CaseConfigChange> {
    const values = await this.resolveValues(m, current, input);
    const attributesBefore = await this.readAttributes(m, current.id);
    const synced = current.origin === CaseOrigin.KGARA_SYNC;
    const write = synced ? buildErpFieldWrite(values, current) : null;
    // Trường chỉ V2 có (không có trong bảng ánh xạ KGara) ghi thẳng, không qua snapshot và sửa đè.
    const columns = write ? { ...write.values, ...pickV2Only(values) } : values;

    if (Object.keys(columns).length > 0) {
      await m.update(CaseGarage, { id: current.id }, {
        ...columns,
        ...(write
          ? {
              sourceSnapshot: write.sourceSnapshot,
              overrides: write.overrides,
            }
          : {}),
      } as never);
    }
    // Khóa lạ hoặc giá trị sai kiểu ném 400 ở đây và hủy cả phần đã ghi phía trên.
    await StrictCustomFieldsHelper.saveInTx(
      m,
      MODULE_KEY,
      current.id,
      input.customAttributes,
    );

    const row = current as unknown as Record<string, unknown>;
    const before: Record<string, unknown> = {};
    for (const key of [...CASE_ERP_FIELD_KEYS, ...CASE_V2_ONLY_FIELD_KEYS])
      before[key] = row[key] ?? null;
    const after = { ...before, ...columns };
    const debtChanged = DEBT_KEYS.some((k) => !sameValue(before[k], after[k]));
    // Phiếu V2: làm lại sổ nợ trong cùng transaction; phiếu đồng bộ gọi sổ nợ sau commit.
    if (!synced && debtChanged)
      await syncNativeCaseDebt(this.moduleRef, m, current);
    return {
      before: { ...before, customAttributes: attributesBefore },
      after: {
        ...after,
        customAttributes: await this.readAttributes(m, current.id),
      },
      debtsStale: synced && debtChanged,
    };
  }

  private async resolveValues(
    m: EntityManager,
    current: CaseGarage,
    input: CaseConfigInput,
  ): Promise<Record<string, unknown>> {
    const ojAccount = isOjAccount(current.accountKey);
    const ojCategoryId = ojAccount ? await findOjCategoryId(m) : null;
    assertOjClassificationEdit(current.accountKey, { ...input }, ojCategoryId);

    const asked = await resolveClassification(m, input, current.categoryId);
    const classification =
      asked && ojAccount ? ojClassificationFields(ojCategoryId) : asked;
    const values: Record<string, unknown> = { ...classification };
    // `!= null`: `PATCH :id` còn cho lọt null, cờ không được thành null.
    if (input.excludeFromReports != null) {
      values.excludeFromReports = input.excludeFromReports;
    }
    if (input.internalNotes !== undefined) {
      values.internalNotes = input.internalNotes?.trim() || null;
    }
    if (input.completionNote !== undefined) {
      values.completionNote = normalizeCompletionNote(input.completionNote);
    }
    if (input.separateInvoiceLines != null) {
      values.separateInvoiceLines = input.separateInvoiceLines;
    }
    const effective = classification
      ? classification.classification
      : current.classification;
    if (isOjClassification(effective)) {
      // Xe ngoài: cờ công nợ luôn theo hóa đơn đầu ra, không theo giá trị client gửi.
      values.excludeFromDebt = await resolveOjExcludeFromDebt(m, current.id);
    } else if (input.excludeFromDebt != null) {
      values.excludeFromDebt = input.excludeFromDebt;
    }
    return values;
  }

  private async readAttributes(
    m: EntityManager,
    caseId: string,
  ): Promise<CaseCustomAttributes> {
    const rows = await m.find(ErpEntityAttributeValue, {
      where: { entityType: MODULE_KEY, entityId: caseId },
    });
    return Object.fromEntries(
      rows
        .filter((r) => r.valueText !== null)
        .map((r) => [r.attrDefId, r.valueText as string]),
    );
  }
}
