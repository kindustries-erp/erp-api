import { BadRequestException } from '@nestjs/common';
import type { CompanyProfileManagementService } from '@/v2/modules/company-profile-management';
import { FinancialStatementsFinanceFacade } from './financial-statements-finance.facade';
import type { FinancialStatementsService } from './services/financial-statements.service';

describe('FinancialStatementsFinanceFacade', () => {
  const statements = {
    trialBalance: jest.fn(),
    b01: jest.fn(),
    b02: jest.fn(),
  };
  const journals = { createManual: jest.fn().mockResolvedValue('m1') };
  const company = { getAccountingRegime: jest.fn().mockResolvedValue('TT133') };
  const facade = new FinancialStatementsFinanceFacade(
    statements as unknown as FinancialStatementsService,
    company as unknown as CompanyProfileManagementService,
    journals as never,
  );
  beforeEach(() => jest.clearAllMocks());

  it('mặc định sổ tài chính, chỉ đã ghi sổ, chi nhánh theo header; chế độ theo hồ sơ công ty', async () => {
    await facade.b02({ year: 2026 }, 'br-1');
    expect(statements.b02).toHaveBeenCalledWith(
      { branchId: 'br-1', book: 'FINANCIAL', includePending: false },
      2026,
      'TT133',
    );
  });

  it('tham số truyền vào thắng mặc định', async () => {
    await facade.b01(
      {
        year: 2026,
        regime: 'TT200',
        book: 'ALL',
        includePending: true,
        branchId: 'br-2',
      },
      'br-1',
    );
    expect(company.getAccountingRegime).not.toHaveBeenCalled();
    expect(statements.b01).toHaveBeenCalledWith(
      { branchId: 'br-2', book: 'ALL', includePending: true },
      2026,
      'TT200',
    );
  });

  it('cân đối phát sinh: chặn khoảng ngày ngược', () => {
    expect(() =>
      facade.trialBalance({ dateFrom: '2026-12-31', dateTo: '2026-12-01' }),
    ).toThrow(BadRequestException);
  });

  it('số dư đầu kỳ: tạo bút toán tay có nhãn OPENING_BALANCE, mô tả mặc định', async () => {
    const lines = [
      { accountId: 'a', debit: 1, credit: 0 },
      { accountId: 'b', debit: 0, credit: 1, invoiceFlag: 0 },
    ];
    await expect(
      facade.createOpeningBalance({ entryDate: '2025-12-31', lines }, 'u1'),
    ).resolves.toEqual({ id: 'm1' });
    expect(journals.createManual).toHaveBeenCalledWith(
      {
        entryDate: '2025-12-31',
        description: 'Số dư đầu kỳ',
        lines: [
          { ...lines[0], invoiceFlag: 1 },
          { ...lines[1], invoiceFlag: 0 },
        ],
        extraData: { kind: 'OPENING_BALANCE' },
      },
      'u1',
    );
  });
});
