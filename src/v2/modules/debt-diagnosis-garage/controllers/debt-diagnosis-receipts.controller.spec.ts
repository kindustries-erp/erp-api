import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CreateReceiptFromLineDto } from '../dto/create-receipt-from-line.dto';
import { DebtDiagnosisReceiptsController } from './debt-diagnosis-receipts.controller';

const ID = '11111111-1111-4111-8111-111111111111';
const body = {
  managementId: ID,
  party: 'CUSTOMER',
  partnerName: 'Khách A',
  caseSplits: [{ caseId: ID, amount: 100 }],
};
const errorsOf = (over: object) =>
  validateSync(
    plainToInstance(CreateReceiptFromLineDto, { ...body, ...over }),
  ).map((e) => e.property);

describe('DebtDiagnosisReceiptsController', () => {
  it('bắt buộc quyền tạo phiếu thu chi garage', () => {
    const handler = Object.getOwnPropertyDescriptor(
      DebtDiagnosisReceiptsController.prototype,
      'create',
    )!.value as object;
    const metadata = Reflect.getMetadataKeys(handler).map(
      (key) => Reflect.getMetadata(key, handler) as unknown,
    );
    expect(JSON.stringify(metadata)).toContain(
      JSON.stringify({
        resource: ErpResource.GARAGE_CASHFLOW,
        action: ErpAction.CREATE,
      }),
    );
  });

  it('kiểm đầu vào: phải có phiếu dịch vụ, không trùng, có đối tượng', () => {
    expect(errorsOf({})).toEqual([]);
    expect(errorsOf({ caseSplits: [] })).toEqual(['caseSplits']);
    expect(
      errorsOf({ caseSplits: [...body.caseSplits, ...body.caseSplits] }),
    ).toEqual(['caseSplits']);
    expect(errorsOf({ partnerName: '  ' })).toEqual(['partnerName']);
    expect(errorsOf({ party: 'X' })).toEqual(['party']);
    expect(errorsOf({ note: 'a'.repeat(2000) })).toEqual([]);
    expect(errorsOf({ note: 'a'.repeat(2001) })).toEqual(['note']);
    expect(errorsOf({ qrBankBin: '12' })).toEqual(['qrBankBin']);
  });
});
