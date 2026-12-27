import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type {
  CashflowVoucherCodePort,
  CashflowVoucherType,
} from '@/v2/core/data/cashflow-vouchers';
import { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import {
  formatVoucherCode,
  voucherCodePrefix,
} from '../helpers/garage-voucher-code.helper';

/**
 * Sinh mã `PT/PC-GARA-yymmdd-NNN`: lấy số thứ tự tiếp theo trong ngày, bỏ qua mã đã bị chiếm.
 * Phải đếm bằng `manager` của transaction: xin thêm kết nối khi đang giữ một kết nối làm cạn pool, treo cả API.
 */
@Injectable()
export class GarageVoucherCodeService implements CashflowVoucherCodePort {
  async next(
    manager: EntityManager,
    voucherType: CashflowVoucherType,
    transDate: string,
    isTaken: (code: string) => Promise<boolean>,
  ): Promise<string> {
    const prefix = voucherCodePrefix(voucherType, transDate);
    const used = await manager
      .getRepository(CashflowVoucherGarage)
      .createQueryBuilder('v')
      .where('v.voucher_code LIKE :like', { like: `${prefix}-%` })
      .getCount();
    for (let seq = used + 1; ; seq += 1) {
      const code = formatVoucherCode(prefix, seq);
      if (!(await isTaken(code))) return code;
    }
  }
}
