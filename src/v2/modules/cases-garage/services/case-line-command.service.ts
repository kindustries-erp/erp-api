import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { DataSource, type EntityManager } from 'typeorm';
import type { CaseServiceLineDto } from '../dto/case-service-line.dto';
import { CaseLineGarage } from '../entities/case-line-garage.entity';
import type { CaseGarage } from '../entities/case-garage.entity';
import { CaseOrigin, CaseStatus } from '../entities/case-garage.enums';
import {
  markOverrides,
  OVERRIDE_DELETED,
  type OverrideMap,
} from '../helpers/case-override.helper';
import { LINE_OVERRIDABLE_KEYS } from '../helpers/case-override.keys';
import {
  assertNativeQuoteEditable,
  syncNativeCaseDebt,
} from '../helpers/native-case-debt.notify';
import { syncCaseStockIssue } from '../helpers/case-stock-issue.notify';
import { recomputeSyncedCaseTotals } from '../helpers/synced-case-totals.helper';
import { CaseCommandService } from './case-command.service';
import { CaseLineWriter } from './case-line-writer.service';

/** Dòng nối với KGara (có `externalId`): sửa đè ở v2, không xóa cứng. Dòng nhập tay: ghi trực tiếp. */
const isSyncLine = (l: CaseLineGarage) => l.externalId != null;

/**
 * Lệnh trên từng dòng hạng mục. Xe NATIVE và dòng nhập tay ghi trực tiếp (tổng header tính lại).
 * Dòng sync từ KGara: sửa ghi cột hiệu lực + `overrides`, xóa là đặt `_deleted`; không ghi ngược `kgara_*`.
 * Xe sync: sau mỗi lệnh dòng, tổng header tính theo dòng hiệu lực và ghi thành sửa đè (KGara đã ngừng).
 */
@Injectable()
export class CaseLineCommandService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly cases: CaseCommandService,
    private readonly lines: CaseLineWriter,
    private readonly moduleRef?: ModuleRef,
  ) {}

  /**
   * Khung chung của lệnh sửa dòng: khóa header, chặn sửa phiếu V2 đã Hoàn thành có phiếu thu trừ nợ (Q6),
   * chạy lệnh, làm lại sổ nợ nếu phiếu đang Hoàn thành (số tiền có thể đã đổi), rồi khớp phiếu xuất kho.
   */
  private async edit(
    branchId: string | undefined,
    caseId: string,
    run: (m: EntityManager, header: CaseGarage) => Promise<unknown>,
  ) {
    const saved = await this.dataSource.transaction(async (m) => {
      const header = await this.cases.findOwned(m, branchId, caseId, true);
      await assertNativeQuoteEditable(this.moduleRef, m, header);
      await run(m, header);
      if (header.origin === CaseOrigin.KGARA_SYNC) {
        // KGara đã ngừng: tổng, thuế, phần BH/khách trả theo dòng hiệu lực (sửa đè), rồi đã thu/còn thu theo tổng mới.
        await recomputeSyncedCaseTotals(m, caseId);
        await this.cases.refreshAmounts(m, header);
      }
      if (header.status === CaseStatus.COMPLETED)
        await syncNativeCaseDebt(this.moduleRef, m, header);
      // Phụ tùng đổi khi phiếu Đang sửa thì phiếu xuất kho khớp lại (cổng tự bỏ qua khi tắt).
      await syncCaseStockIssue(this.moduleRef, m, caseId);
      return this.cases.reload(m, caseId);
    });
    await this.cases.refreshSyncedDebts(saved);
    return saved;
  }

  add(branchId: string | undefined, caseId: string, dto: CaseServiceLineDto) {
    return this.edit(branchId, caseId, (m, header) =>
      this.lines.add(m, header, dto, header.origin !== CaseOrigin.KGARA_SYNC),
    );
  }

  replace(
    branchId: string | undefined,
    caseId: string,
    lineId: string,
    dto: CaseServiceLineDto,
  ) {
    return this.edit(branchId, caseId, async (m, header) => {
      const line = await this.lines.findLine(m, caseId, lineId);
      if (isSyncLine(line)) {
        const fields: Record<string, unknown> = { ...this.lines.toFields(dto) };
        if (dto.lineNumber == null) delete fields.lineNumber;
        await this.writeOverride(m, line, fields);
      } else {
        await this.lines.replaceOne(m, header, lineId, dto);
      }
    });
  }

  remove(branchId: string | undefined, caseId: string, lineId: string) {
    return this.edit(branchId, caseId, async (m) => {
      const line = await this.lines.findLine(m, caseId, lineId);
      if (isSyncLine(line)) {
        const overrides: OverrideMap = {
          ...line.overrides,
          [OVERRIDE_DELETED]: true,
        };
        await m.update(CaseLineGarage, { id: line.id }, { overrides });
      } else {
        await this.lines.remove(m, caseId, lineId);
      }
    });
  }

  /** Sửa giá vốn phụ tùng. Dòng sync: ghi đè ở v2; dòng nhập tay: ghi thẳng và tính lại tổng. */
  updatePartsCost(
    branchId: string | undefined,
    caseId: string,
    lineId: string,
    partsCost: number,
  ) {
    return this.edit(branchId, caseId, async (m) => {
      const line = await this.lines.findLine(m, caseId, lineId);
      const patch = { partsCost: partsCost.toFixed(2) };
      if (isSyncLine(line)) {
        await this.writeOverride(m, line, patch);
      } else {
        await m.update(CaseLineGarage, { id: line.id }, patch);
        await this.lines.recompute(m, caseId);
      }
    });
  }

  private async writeOverride(
    m: EntityManager,
    line: CaseLineGarage,
    fields: Record<string, unknown>,
  ): Promise<void> {
    const overrides = markOverrides(
      fields,
      line.sourceSnapshot,
      line.overrides,
      LINE_OVERRIDABLE_KEYS,
    );
    await m.update(CaseLineGarage, { id: line.id }, {
      ...fields,
      overrides,
    } as never);
  }
}
