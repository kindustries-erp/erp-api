import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  type StatutorySettings,
  statutoryError,
} from '@/v2/core/engines/payroll';
import { PayrollSetting } from '../entities/payroll-setting.entity';
import { assertMonth, firstDay } from '../helpers/payroll-period.helper';

/** Mức pháp định theo tháng hiệu lực, dùng chung toàn công ty. */
@Injectable()
export class PayrollSettingService {
  constructor(private readonly dataSource: DataSource) {}

  async list() {
    const rows = await this.dataSource.manager.find(PayrollSetting, {
      order: { effectiveFrom: 'DESC' },
    });
    return rows.map((r) => ({
      id: r.id,
      effectiveFrom: r.effectiveFrom.slice(0, 7),
      rules: r.rules,
      note: r.note,
      approvedAt: r.approvedAt,
      updatedAt: r.updatedAt,
    }));
  }

  /** Trùng tháng thì sửa bộ mức đó. Sửa xong phải duyệt lại; kỳ đã chốt giữ mức cũ. */
  async save(
    month: string,
    rules: StatutorySettings,
    note: string | null,
    actorId: string | null,
  ): Promise<{ id: string }> {
    assertMonth(month);
    const error = statutoryError(rules);
    if (error) throw new BadRequestException(error);
    const m = this.dataSource.manager;
    const effectiveFrom = firstDay(month);
    const found = await m.findOne(PayrollSetting, { where: { effectiveFrom } });
    const saved = await m.save(
      Object.assign(
        found ?? m.create(PayrollSetting, { effectiveFrom, extraData: {} }),
        {
          rules,
          note: note?.trim() || null,
          updatedBy: actorId,
          approvedBy: null,
          approvedAt: null,
        },
      ),
    );
    return { id: saved.id };
  }

  /** Duyệt đúng bản đang xem; `updatedAt` lệch nghĩa là có người vừa sửa. */
  approve(
    id: string,
    updatedAt: string,
    actorId: string | null,
  ): Promise<{ id: string }> {
    return this.dataSource.transaction(async (m) => {
      const row = await m.findOne(PayrollSetting, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!row) throw new NotFoundException('Không tìm thấy bộ mức này');
      if (row.updatedAt.getTime() !== new Date(updatedAt).getTime()) {
        throw new ConflictException(
          'Bộ mức vừa được sửa, hãy tải lại rồi duyệt',
        );
      }
      row.approvedBy = actorId;
      row.approvedAt = new Date();
      await m.save(row);
      return { id };
    });
  }
}
