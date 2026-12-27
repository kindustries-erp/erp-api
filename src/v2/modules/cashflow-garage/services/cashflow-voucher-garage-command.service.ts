import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AbstractCashflowVoucherCommandService } from '@/v2/core/data/cashflow-vouchers';
import type {
  CreateGarageCashflowVoucherInput,
  UpdateGarageCashflowVoucherInput,
} from '../dto/cashflow-voucher-garage.types';
import { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import { lockGarageVoucherSeries } from '../helpers/garage-voucher-code.helper';
import { GarageVoucherCodeService } from './garage-voucher-code.service';

/**
 * Lệnh ghi dòng phiếu thu chi garage. Chỉ chạy trong transaction của orchestrator `debts-flow-garage`
 * (cùng phân bổ công nợ); không có route ghi trực tiếp ở module này.
 */
@Injectable()
export class CashflowVoucherGarageCommandService extends AbstractCashflowVoucherCommandService<
  CashflowVoucherGarage,
  CreateGarageCashflowVoucherInput,
  UpdateGarageCashflowVoucherInput
> {
  protected readonly voucherTarget = CashflowVoucherGarage;

  constructor(protected readonly codes: GarageVoucherCodeService) {
    super();
  }

  protected override lockSeries(
    manager: EntityManager,
    input: CreateGarageCashflowVoucherInput,
  ): Promise<void> {
    return lockGarageVoucherSeries(manager, [input.voucherType]);
  }

  /** Phiếu garage mặc định bên trả là khách hàng (KH), như V1. */
  protected defaults(): Partial<CashflowVoucherGarage> {
    return { payerType: 'KH' };
  }
}
