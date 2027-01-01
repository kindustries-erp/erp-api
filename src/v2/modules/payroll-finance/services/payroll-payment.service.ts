import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PayrollPayment } from '../entities/payroll-payment.entity';
import { suggestMatch, withPayments } from '../helpers/payment-match.engine';
import {
  loadMatches,
  loadRunLines,
  loadVouchers,
  lockVoucher,
} from '../helpers/payment.sql';
import { assertMonth, lockBranches } from '../helpers/payroll-period.helper';

export interface MatchInput {
  month: string;
  branchId: string;
  voucherId: string;
  items: { lineId: string; amount: number }[];
}

const money = (n: number) => n.toLocaleString('vi-VN');

/** Đối soát lương đã chốt với tiền đã chi trên sao kê và sổ quỹ kế toán. */
@Injectable()
export class PayrollPaymentService {
  constructor(private readonly dataSource: DataSource) {}

  async list(month: string, branchId: string, all: boolean) {
    assertMonth(month);
    const m = this.dataSource.manager;
    const source = await loadRunLines(m, month, branchId);
    const ids = source.map((l) => l.lineId);
    const [matches, vouchers] = await Promise.all([
      loadMatches(m, ids),
      loadVouchers(m, month, branchId, all),
    ]);
    const lines = withPayments(source, matches);
    const total = (pick: (l: (typeof lines)[number]) => number) =>
      lines.reduce((t, l) => t + pick(l), 0);
    return {
      period: month,
      /** Chưa chốt lương thì chưa có gì để đối soát. */
      locked: lines.length > 0,
      lines,
      vouchers: vouchers.map((v) => ({
        ...v,
        suggestion: suggestMatch(v, lines),
      })),
      totals: {
        net: total((l) => l.net),
        paid: total((l) => l.paid),
        remaining: total((l) => l.remaining),
      },
    };
  }

  /** Khớp một phiếu chi cho một hoặc nhiều người; không vượt phiếu chi, không vượt thực lĩnh. */
  match(input: MatchInput, actorId: string | null): Promise<{ saved: number }> {
    const { month, branchId, voucherId, items } = input;
    if (new Set(items.map((i) => i.lineId)).size !== items.length) {
      throw new BadRequestException('Mỗi người chỉ chọn một lần');
    }
    return this.dataSource.transaction(async (m) => {
      await lockBranches(m, 'payroll', [branchId]);
      const voucher = await lockVoucher(m, voucherId, branchId);
      if (!voucher) {
        throw new NotFoundException('Không tìm thấy phiếu chi của chi nhánh');
      }
      const source = await loadRunLines(m, month, branchId);
      const matches = await loadMatches(
        m,
        source.map((l) => l.lineId),
      );
      const lines = new Map(
        withPayments(source, matches).map((l) => [l.lineId, l]),
      );
      const left = voucher.amount - voucher.matched;
      const sum = items.reduce((t, i) => t + i.amount, 0);
      if (sum > left) {
        throw new ConflictException(
          `Phiếu chi ${voucher.code} chỉ còn ${money(left)} chưa khớp`,
        );
      }
      for (const { lineId, amount } of items) {
        const line = lines.get(lineId);
        if (!line) {
          throw new NotFoundException(
            'Có người không nằm trong bảng lương này',
          );
        }
        if (amount > line.remaining) {
          throw new ConflictException(
            `${line.fullName} chỉ còn thiếu ${money(line.remaining)}`,
          );
        }
        const old = line.matches.find((x) => x.voucherId === voucherId);
        await m.save(
          m.create(PayrollPayment, {
            ...(old && { id: old.id }),
            lineId,
            branchId,
            voucherId,
            amount: amount + (old?.amount ?? 0),
            matchedBy: actorId,
          }),
        );
      }
      return { saved: items.length };
    });
  }

  async unmatch(id: string): Promise<{ id: string }> {
    const { affected } = await this.dataSource.manager.delete(PayrollPayment, {
      id,
    });
    if (!affected) throw new NotFoundException('Không tìm thấy khoản đã khớp');
    return { id };
  }
}
