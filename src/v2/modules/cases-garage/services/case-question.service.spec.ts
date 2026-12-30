import { CaseQuestionService } from './case-question.service';

const match = (id: string) => ({
  id,
  code: `GR-${id}`,
  status: 'QUOTED',
  plate: '51K12345',
  customer: 'Khách A',
  day: '2026-12-18',
  matchedBy: ['TOTAL'],
  voucherCodes: [],
});

describe('CaseQuestionService', () => {
  const matcher = { match: jest.fn() };
  const cases = { findPage: jest.fn() };
  const service = new CaseQuestionService(matcher as never, cases as never);

  beforeEach(() => {
    jest.resetAllMocks();
    cases.findPage.mockResolvedValue({
      items: [
        {
          id: '1',
          caseCode: 'GR-1',
          status: 'QUOTED',
          vehicleBrandName: 'KIA',
          vehicleModelName: null,
          payerName: 'Bảo hiểm A',
          insurerReceivableAmount: null,
          receivedAt: null,
          issuedAt: '2026-12-17T18:00:00.000Z',
          totalAmountWithTax: 12_500_000,
          paidAmount: null,
          outstandingAmount: null,
        },
      ],
    });
  });

  it('một phiếu khớp: trả số liệu theo danh sách, đúng chi nhánh', async () => {
    matcher.match.mockResolvedValue([match('1')]);
    expect(await service.ask({ question: 'GR-1' }, 'b-1')).toMatchObject({
      type: 'CASE',
      case: {
        caseId: '1',
        statusName: 'Báo giá',
        vehicleName: 'KIA',
        insurerName: null,
        receivedAt: '2026-12-18',
        totalAmount: 12_500_000,
        paidAmount: 0,
        outstandingAmount: null,
      },
    });
    expect(matcher.match).toHaveBeenCalledWith('GR-1', 'b-1', { byName: true });
    expect(cases.findPage).toHaveBeenCalledWith({
      branchId: 'b-1',
      customerScope: { caseId: '1' },
      pageSize: 1,
    });
  });

  it('nhiều phiếu khớp: tối đa 10 lựa chọn, kèm tổng số và khoản khớp', async () => {
    matcher.match.mockResolvedValue(
      Array.from({ length: 12 }, (_, i) => match(`${i}`)),
    );
    const answer = await service.ask({ question: '12.500.000' });
    expect(answer).toMatchObject({
      type: 'CHOICES',
      total: 12,
      choices: expect.arrayContaining([
        expect.objectContaining({ caseCode: 'GR-0', matchedBy: ['TOTAL'] }),
      ]),
    });
    expect(answer.type === 'CHOICES' && answer.choices).toHaveLength(10);
    expect(cases.findPage).not.toHaveBeenCalled();
  });

  it('chọn theo id: bỏ qua câu hỏi; phiếu ngoài chi nhánh là NOT_FOUND', async () => {
    cases.findPage.mockResolvedValue({ items: [] });
    const answer = await service.ask({ question: 'GR-1', caseId: '1' }, 'b-2');
    expect(answer).toEqual({ type: 'NOT_FOUND' });
    expect(matcher.match).not.toHaveBeenCalled();
  });

  it('không khớp phiếu nào', async () => {
    matcher.match.mockResolvedValue([]);
    expect(await service.ask({ question: 'xin chào' })).toEqual({
      type: 'NOT_FOUND',
    });
  });
});
