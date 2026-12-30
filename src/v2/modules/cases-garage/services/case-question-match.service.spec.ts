import {
  CASES_BY_AMOUNT_SQL,
  CASES_BY_CODE_SQL,
  CASES_BY_NAME_SQL,
  CASES_BY_PLATE_SQL,
} from '../helpers/case-question.sql';
import { CaseQuestionMatchService } from './case-question-match.service';

const row = (id: string, code = `GR-PDV2612-000${id}`) => ({ id, code });

describe('CaseQuestionMatchService', () => {
  const query = jest.fn();
  const service = new CaseQuestionMatchService({ query } as never);
  const answer = (rows: Partial<Record<string, unknown[]>>) =>
    query.mockImplementation((sql: string) => Promise.resolve(rows[sql] ?? []));
  const ran = () => query.mock.calls.map(([sql]: [string]) => sql);

  beforeEach(() => query.mockReset());

  it('biển số đứng trước mã và số tiền; mọi truy vấn nhận chi nhánh', async () => {
    answer({ [CASES_BY_PLATE_SQL]: [row('1')] });
    const out = await service.match('51K-123.45 khoản 500.000', 'b-1');
    expect(out).toMatchObject([{ id: '1', matchedBy: ['PLATE'] }]);
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][1]).toEqual(['b-1', '51k12345khoan500000']);
  });

  it('có mã khớp thì không tìm theo số tiền', async () => {
    answer({ [CASES_BY_CODE_SQL]: [row('1')] });
    const out = await service.match('2612-0001');
    expect(out).toMatchObject([{ id: '1', matchedBy: ['CODE'] }]);
    expect(ran()).not.toContain(CASES_BY_AMOUNT_SQL);
  });

  it('dãy số trần thử mã rồi tới số tiền, giữ khoản khớp', async () => {
    const hit = { ...row('1'), matchedBy: ['TOTAL'], voucherCodes: [] };
    answer({ [CASES_BY_AMOUNT_SQL]: [hit] });
    expect(await service.match('12500000')).toEqual([hit]);
    expect(ran()).toEqual([
      CASES_BY_PLATE_SQL,
      CASES_BY_CODE_SQL,
      CASES_BY_AMOUNT_SQL,
    ]);
    expect(query.mock.calls[2][1]).toEqual([null, [12_500_000]]);
  });

  it('chỉ tìm theo tên khi được yêu cầu', async () => {
    answer({ [CASES_BY_NAME_SQL]: [row('1')] });
    expect(await service.match('khách Trần Văn Thu')).toEqual([]);
    expect(
      await service.match('khách Trần Văn Thu', undefined, { byName: true }),
    ).toMatchObject([{ matchedBy: ['NAME'] }]);
    expect(query).toHaveBeenLastCalledWith(CASES_BY_NAME_SQL, [
      null,
      ['%tran van thu%'],
    ]);
  });

  it('câu không có gì để tìm thì không truy vấn', async () => {
    expect(await service.match('???')).toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });
});
