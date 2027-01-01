import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isDeepStrictEqual } from 'util';
import { DataSource, EntityManager, In } from 'typeorm';
import { PayrollSlip } from '../entities/payroll-slip.entity';
import {
  assertMonth,
  firstDay,
  lockBranches,
} from '../helpers/payroll-period.helper';
import { loadBranches } from '../helpers/payroll.sql';
import type { MyPayslip, PayrollLine, SlipRow } from '../payroll.types';
import { PayrollSheetService } from './payroll-sheet.service';

export interface SendInput {
  month: string;
  branchId: string;
  /** Trống: gửi cho người chưa gửi hoặc số đã đổi; người đang khiếu nại phải chọn đích danh. */
  employeeIds?: string[];
  reply?: string | null;
}

/** Phần nhân viên nhìn thấy; tên và chi phí chi nhánh đổi thì không coi là đổi lương. */
const visible = ({ terms, attendance, items, result }: PayrollLine): unknown =>
  JSON.parse(JSON.stringify({ terms, attendance, items, result }));
const isStale = (slip: PayrollSlip, line: PayrollLine | undefined) =>
  !line || !isDeepStrictEqual(visible(slip.detail), visible(line));

/** Gửi phiếu lương và ghi nhận xác nhận hoặc khiếu nại của nhân viên. */
@Injectable()
export class PayrollSlipService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly sheets: PayrollSheetService,
  ) {}

  async list(month: string, branchId: string): Promise<SlipRow[]> {
    const { lines } = await this.sheets.sheet(month, branchId);
    const byId = new Map(lines.map((l) => [l.employeeId, l]));
    const slips = await this.slipsOf(this.dataSource.manager, month, branchId);
    return slips.map((slip) => ({
      employeeId: slip.employeeId,
      status: slip.status,
      sentAt: slip.sentAt,
      answeredAt: slip.answeredAt,
      onPaper: slip.onPaper,
      reason: slip.reason,
      reply: slip.reply,
      stale: isStale(slip, byId.get(slip.employeeId)),
    }));
  }

  async send(
    input: SendInput,
    actorId: string | null,
  ): Promise<{ sent: number }> {
    const { month, branchId, employeeIds } = input;
    assertMonth(month);
    const chosen = employeeIds && new Set(employeeIds);
    return this.dataSource.transaction(async (m) => {
      await lockBranches(m, 'payroll', [branchId]);
      const { lines } = await this.sheets.sheet(month, branchId);
      // Tìm theo người, không theo chi nhánh: người vừa chuyển nơi trả lương vẫn chỉ có một phiếu
      const slips = await m.find(PayrollSlip, {
        where: {
          period: firstDay(month),
          employeeId: In(lines.map((l) => l.employeeId)),
        },
      });
      const old = new Map(slips.map((s) => [s.employeeId, s]));
      const targets = lines.filter((line) => {
        if (chosen) return chosen.has(line.employeeId);
        const slip = old.get(line.employeeId);
        return !slip || (slip.status !== 'DISPUTED' && isStale(slip, line));
      });
      if (chosen && targets.length !== chosen.size) {
        throw new NotFoundException('Có người không nằm trong bảng lương này');
      }
      await m.save(
        PayrollSlip,
        targets.map((line) => {
          const slip = old.get(line.employeeId);
          return m.create(PayrollSlip, {
            ...(slip && { id: slip.id }),
            employeeId: line.employeeId,
            branchId,
            period: firstDay(month),
            detail: line,
            status: 'SENT',
            sentBy: actorId,
            sentAt: new Date(),
            answeredBy: null,
            answeredAt: null,
            onPaper: false,
            reason: slip?.reason ?? null,
            reply: input.reply?.trim() || null,
          });
        }),
        { chunk: 200 },
      );
      return { sent: targets.length };
    });
  }

  /** Nhân viên không có tài khoản ký giấy, HCNS ghi nhận thay. */
  confirmOnPaper(
    month: string,
    branchId: string,
    employeeId: string,
    actorId: string | null,
  ): Promise<{ id: string }> {
    return this.dataSource.transaction(async (m) => {
      await lockBranches(m, 'payroll', [branchId]);
      const slip = (await this.slipsOf(m, month, branchId)).find(
        (s) => s.employeeId === employeeId,
      );
      if (!slip) throw new NotFoundException('Chưa gửi phiếu lương này');
      const { lines } = await this.sheets.sheet(month, branchId);
      if (
        isStale(
          slip,
          lines.find((l) => l.employeeId === employeeId),
        )
      ) {
        throw new ConflictException('Số lương đã đổi, hãy gửi lại phiếu trước');
      }
      await m.save(this.answered(slip, 'CONFIRMED', null, actorId, true));
      return { id: slip.id };
    });
  }

  /** Phiếu của chính người đang đăng nhập; tài khoản chưa nối nhân viên thì không có gì. */
  async mine(userId: string): Promise<{ linked: boolean; slips: MyPayslip[] }> {
    const m = this.dataSource.manager;
    const employeeId = await this.employeeOf(m, userId);
    if (!employeeId) return { linked: false, slips: [] };
    const slips = await m.find(PayrollSlip, {
      where: { employeeId },
      order: { period: 'DESC' },
      take: 36,
    });
    const names = new Map(
      (await loadBranches(m)).map((b) => [b.id, b.name] as const),
    );
    return {
      linked: true,
      slips: slips.map((s) => toMine(s, names.get(s.branchId) ?? '')),
    };
  }

  /** `sentAt` là lần gửi nhân viên đang xem, để không xác nhận nhầm phiếu vừa được gửi lại. */
  answer(
    id: string,
    userId: string,
    input: { agree: boolean; reason?: string | null; sentAt: string },
  ): Promise<{ id: string }> {
    const reason = input.reason?.trim() || null;
    if (!input.agree && !reason) {
      throw new BadRequestException('Hãy ghi rõ chỗ sai để HCNS kiểm tra');
    }
    return this.dataSource.transaction(async (m) => {
      const employeeId = await this.employeeOf(m, userId);
      const slip =
        employeeId &&
        (await m.findOne(PayrollSlip, {
          where: { id, employeeId },
          lock: { mode: 'pessimistic_write' },
        }));
      if (!slip) throw new NotFoundException('Không tìm thấy phiếu lương');
      if (slip.sentAt.getTime() !== new Date(input.sentAt).getTime()) {
        throw new ConflictException(
          'Phiếu lương vừa được gửi lại, hãy tải lại',
        );
      }
      if (slip.status !== 'SENT') {
        throw new ConflictException('Anh/chị đã trả lời phiếu lương này');
      }
      await m.save(
        this.answered(
          slip,
          input.agree ? 'CONFIRMED' : 'DISPUTED',
          reason,
          userId,
          false,
        ),
      );
      return { id };
    });
  }

  private answered(
    slip: PayrollSlip,
    status: 'CONFIRMED' | 'DISPUTED',
    reason: string | null,
    actorId: string | null,
    onPaper: boolean,
  ): PayrollSlip {
    return Object.assign(slip, {
      status,
      reason,
      answeredBy: actorId,
      answeredAt: new Date(),
      onPaper,
    });
  }

  private slipsOf(m: EntityManager, month: string, branchId: string) {
    return m.find(PayrollSlip, {
      where: { branchId, period: firstDay(month) },
    });
  }

  private async employeeOf(
    m: EntityManager,
    userId: string,
  ): Promise<string | null> {
    const [row] = (await m.query(
      `SELECT e.id FROM users_management u
         JOIN employees_management e ON e.id = u.employee_id AND e.is_deleted = false
        WHERE u.id = $1 AND u.is_deleted = false`,
      [userId],
    )) as { id: string }[];
    return row?.id ?? null;
  }
}

function toMine(slip: PayrollSlip, branchName: string): MyPayslip {
  const { costs: _costs, result, ...line } = slip.detail;
  const { employerCost: _cost, warnings: _warnings, ...own } = result;
  return {
    id: slip.id,
    period: slip.period.slice(0, 7),
    branchName,
    status: slip.status,
    sentAt: slip.sentAt,
    answeredAt: slip.answeredAt,
    reason: slip.reason,
    reply: slip.reply,
    line: { ...line, result: own },
  };
}
