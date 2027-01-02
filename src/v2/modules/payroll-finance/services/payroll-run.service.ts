import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { shiftMonth, vnMonth } from '@/v2/core/engines/payroll';
import { FlowEventBus } from '@/v2/core/platform/flow-events';
import { JournalEntryCommandService } from '@/v2/modules/journal-entries-finance/services/journal-entry-command.service';
import { PayrollRun, PayrollRunLine } from '../entities/payroll-run.entity';
import {
  assertMonth,
  firstDay,
  latestLocked,
  lockBranches,
  viMonth,
} from '../helpers/payroll-period.helper';
import { loadBranches } from '../helpers/payroll.sql';
import { PayrollSheetService } from './payroll-sheet.service';

/** Chốt và bỏ chốt kỳ lương của từng chi nhánh. */
@Injectable()
export class PayrollRunService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly sheets: PayrollSheetService,
    private readonly journal: JournalEntryCommandService,
    private readonly bus: FlowEventBus,
  ) {}

  /** Chốt: tính lại lần cuối khi đã khóa công và hồ sơ, lưu nguyên kết quả, rồi sinh bút toán chờ duyệt. */
  async lock(
    month: string,
    branchId: string,
    actorId: string | null,
  ): Promise<{ id: string }> {
    assertMonth(month);
    if (month > vnMonth()) {
      throw new BadRequestException('Chưa tới tháng này, không chốt được');
    }
    const saved = await this.dataSource.transaction(async (m) => {
      const branches = await loadBranches(m);
      const branch = branches.find((b) => b.id === branchId);
      if (!branch) throw new NotFoundException('Không tìm thấy chi nhánh');
      await lockBranches(m, 'payroll', [branchId]);
      // Công của một người có thể nằm ở chi nhánh khác nên giữ khóa mọi bảng công
      await lockBranches(
        m,
        'attendance',
        branches.map((b) => b.id),
      );
      await this.assertNextMonth(m, branchId, month);
      const sheet = await this.sheets.draft(m, month, branch);
      if (sheet.blockers.length) {
        throw new ConflictException(sheet.blockers.join('. '));
      }
      const period = firstDay(month);
      const run = await m.save(
        m.create(PayrollRun, {
          branchId,
          period,
          standardDays: sheet.standardDays,
          rules: sheet.rules,
          totals: sheet.totals,
          isDeleted: false,
          lockedBy: actorId,
          lockedAt: new Date(),
          extraData: {},
        }),
      );
      await m.save(
        PayrollRunLine,
        sheet.lines.map((line) =>
          m.create(PayrollRunLine, {
            runId: run.id,
            employeeId: line.employeeId,
            period,
            gross: line.result.gross,
            net: line.result.net,
            employerCost: line.result.employerCost,
            detail: line,
            extraData: {},
          }),
        ),
        { chunk: 200 },
      );
      return { id: run.id };
    });
    await this.publish(saved.id, actorId);
    return saved;
  }

  /** Bỏ chốt: chỉ tháng mới nhất của chi nhánh, bút toán chưa duyệt, bắt buộc lý do. */
  async reopen(
    id: string,
    reason: string,
    actorId: string | null,
  ): Promise<{ id: string }> {
    await this.dataSource.transaction(async (m) => {
      const found = await this.findLive(m, id);
      await lockBranches(m, 'payroll', [found.branchId]);
      const run = await this.findLive(m, id);
      const latest = await latestLocked(m, [run.branchId]);
      if (latest !== run.period.slice(0, 7)) {
        throw new ConflictException('Chỉ bỏ chốt được tháng mới nhất');
      }
      const [{ paid }] = (await m.query(
        `SELECT count(*)::int AS paid FROM payroll_payments_finance p
           JOIN payroll_run_lines_finance l ON l.id = p.line_id WHERE l.run_id = $1`,
        [id],
      )) as { paid: number }[];
      if (paid) {
        throw new ConflictException(
          'Đã khớp tiền chi cho tháng này, hãy bỏ khớp trước',
        );
      }
      const entry = await this.journal.liveStatus(m, 'PAYROLL_RUN', id);
      if (entry === 'POSTED') {
        throw new ConflictException(
          'Bút toán lương đã duyệt, hãy hủy bút toán trên nhật ký chung trước',
        );
      }
      await m.delete(PayrollRunLine, { runId: id });
      Object.assign(run, {
        isDeleted: true,
        reopenedBy: actorId,
        reopenedAt: new Date(),
        reopenReason: reason.trim(),
      });
      await m.save(run);
    });
    await this.publish(id, actorId);
    return { id };
  }

  /** Hạch toán nghe sự kiện sau commit: chốt thì sinh bút toán chờ duyệt, bỏ chốt thì gỡ. */
  private async publish(id: string, actorId: string | null): Promise<void> {
    await this.bus.publish([
      { type: 'DOCUMENT_CHANGED', scope: 'STOCK', ids: [id], actorId },
    ]);
  }

  private async assertNextMonth(
    m: EntityManager,
    branchId: string,
    month: string,
  ): Promise<void> {
    const latest = await latestLocked(m, [branchId]);
    if (!latest) return;
    if (latest >= month) {
      throw new ConflictException(`Lương tháng ${viMonth(month)} đã chốt`);
    }
    const next = shiftMonth(latest, 1);
    if (next !== month) {
      throw new ConflictException(
        `Hãy chốt lương tháng ${viMonth(next)} trước`,
      );
    }
  }

  private async findLive(m: EntityManager, id: string): Promise<PayrollRun> {
    const run = await m.findOne(PayrollRun, {
      where: { id, isDeleted: false },
    });
    if (!run) throw new NotFoundException('Không tìm thấy kỳ lương đã chốt');
    return run;
  }
}
