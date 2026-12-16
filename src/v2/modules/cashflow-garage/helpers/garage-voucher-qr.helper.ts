import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import type { GarageCashflowQrFieldsDto } from '../dto/cashflow-qr-fields.dto';
import { FinanceBankAccount } from '../../cashflow-vouchers-management/entities/finance-bank-account.entity';

export const GARAGE_CASHFLOW_QR_KEYS = [
  'qrCompanyAccountId',
  'qrBankBin',
  'qrBankCode',
  'qrAccountNumber',
  'qrAccountName',
  'qrTransferContent',
] as const satisfies ReadonlyArray<keyof GarageCashflowQrFieldsDto>;

export type GarageCashflowQrFields = {
  [K in (typeof GARAGE_CASHFLOW_QR_KEYS)[number]]?: string | null;
};

/**
 * Lấy thông tin thanh toán QR từ DTO để ghi phiếu: chỉ khóa có gửi lên, cắt khoảng trắng,
 * chuỗi rỗng thành `null`. Khóa không gửi thì bỏ qua (giữ giá trị cũ khi cập nhật).
 */
export function pickVoucherQrFields(
  dto: GarageCashflowQrFieldsDto,
): GarageCashflowQrFields {
  const out: GarageCashflowQrFields = {};
  for (const key of GARAGE_CASHFLOW_QR_KEYS) {
    const raw = dto[key];
    if (raw === undefined) continue;
    const value = typeof raw === 'string' ? raw.trim() : raw;
    out[key] = value ? value : null;
  }
  return out;
}

export type CompanyAccountQrSource = Pick<
  FinanceBankAccount,
  'bankCode' | 'accountNumber' | 'accountName'
>;

/**
 * Ghi đè mã ngân hàng, số tài khoản, tên tài khoản bằng dữ liệu của tài khoản công ty trên server.
 * Giữ `qrBankBin` (server chưa có bảng map BIN) và nội dung chuyển khoản do client gửi.
 */
export function applyCompanyAccountToQrFields(
  fields: GarageCashflowQrFields,
  account: CompanyAccountQrSource,
): GarageCashflowQrFields {
  return {
    ...fields,
    qrBankCode: account.bankCode,
    qrAccountNumber: account.accountNumber,
    qrAccountName: account.accountName,
  };
}

/**
 * Chuẩn hóa thông tin QR khi ghi phiếu. Có `qrCompanyAccountId` thì tài khoản V2
 * (`finance_bank_accounts`) phải tồn tại, đang hoạt động và chưa xóa; không thì từ chối (400).
 */
export async function resolveVoucherQrFields(
  manager: EntityManager,
  dto: GarageCashflowQrFieldsDto,
): Promise<GarageCashflowQrFields> {
  const fields = pickVoucherQrFields(dto);
  const accountId = fields.qrCompanyAccountId;
  if (!accountId) return fields;

  const account = await manager.findOne(FinanceBankAccount, {
    where: { id: accountId, isDeleted: false, isActive: true },
  });
  if (!account) {
    throw new BadRequestException(
      'Tài khoản công ty không tồn tại hoặc đã ngừng sử dụng',
    );
  }
  return applyCompanyAccountToQrFields(fields, account);
}
