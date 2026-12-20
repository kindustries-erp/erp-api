import { BadRequestException, Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { CaseGarage } from '../entities/case-garage.entity';
import { CaseLineGarage } from '../entities/case-line-garage.entity';
import {
  hasOverride,
  OVERRIDE_DELETED,
  revertFields,
} from '../helpers/case-override.helper';
import { CASE_DATE_KEYS, LINE_DATE_KEYS } from '../helpers/case-override.keys';
import { syncStageOnStatusChange } from '../helpers/case-progress-stage.closer';
import { syncCaseStockIssue } from '../helpers/case-stock-issue.notify';
import type { CaseStatus } from '../entities/case-garage.enums';
import { CaseCommandService } from './case-command.service';
import { CaseLineWriter } from './case-line-writer.service';

/**
 * "Về giá trị KGara": chép giá trị từ `sourceSnapshot` về cột hiệu lực và bỏ khóa khỏi `overrides`.
 * Với dòng, khóa `_deleted` khôi phục dòng đã xóa ở v2. Không ghi gì sang `kgara_*`.
 */
@Injectable()
export class CaseRevertService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly cases: CaseCommandService,
    private readonly lines: CaseLineWriter,
    private readonly moduleRef?: ModuleRef,
  ) {}

  /** `fields` rỗng hoặc bỏ trống: về hết mọi field đang override của header. */
  revertCase(
    branchId: string | undefined,
    id: string,
    fields?: string[],
    actorId?: string,
  ) {
    return this.dataSource.transaction(async (m) => {
      const current = await this.cases.findOwned(m, branchId, id, true);
      const keys = this.pickKeys(current.overrides, fields);
      const { values, overrides } = revertFields(
        keys,
        current.sourceSnapshot,
        current.overrides,
        CASE_DATE_KEYS,
      );
      await m.update(CaseGarage, { id }, { ...values, overrides } as never);
      // Về giá trị nguồn có thể đổi status hoặc số tiền: snapshot cũ có thể tính theo status khác.
      if (keys.length) await this.cases.refreshAmounts(m, current);
      // Về trạng thái KGara cũng là đổi status: đồng bộ công đoạn như đổi tay.
      const nextStatus = values.status as CaseStatus | undefined;
      if (nextStatus && nextStatus !== current.status) {
        await syncStageOnStatusChange(m, current, nextStatus, actorId ?? '');
        // Trạng thái về theo KGara cũng đổi việc trừ kho (vào hoặc rời Đang sửa).
        await syncCaseStockIssue(this.moduleRef, m, id, actorId);
      }
      return this.cases.reload(m, id);
    });
  }

  revertLine(
    branchId: string | undefined,
    caseId: string,
    lineId: string,
    fields?: string[],
  ) {
    return this.dataSource.transaction(async (m) => {
      await this.cases.findOwned(m, branchId, caseId, true);
      const line = await m.findOne(CaseLineGarage, {
        where: { id: lineId, caseId },
      });
      if (!line) {
        throw new BadRequestException('Không tìm thấy dòng hạng mục.');
      }
      const keys = this.pickKeys(line.overrides, fields);
      const { values, overrides } = revertFields(
        keys.filter((k) => k !== OVERRIDE_DELETED),
        line.sourceSnapshot,
        line.overrides,
        LINE_DATE_KEYS,
      );
      if (keys.includes(OVERRIDE_DELETED)) delete overrides[OVERRIDE_DELETED];
      await m.update(CaseLineGarage, { id: line.id }, {
        ...values,
        overrides,
      } as never);
      // Dòng về giá trị nguồn (số lượng, mã, khôi phục dòng đã xóa): phiếu xuất kho khớp lại.
      await syncCaseStockIssue(this.moduleRef, m, caseId);
      return this.cases.reload(m, caseId);
    });
  }

  private pickKeys(
    overrides: Record<string, true>,
    fields?: string[],
  ): string[] {
    if (!fields?.length) return Object.keys(overrides ?? {});
    const bad = fields.filter((f) => !hasOverride(overrides, f));
    if (bad.length) {
      throw new BadRequestException(
        `Field chưa bị sửa đè ở v2: ${bad.join(', ')}.`,
      );
    }
    return fields;
  }
}
