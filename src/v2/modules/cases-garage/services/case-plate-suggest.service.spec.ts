import type { Repository } from 'typeorm';
import type { CaseGarage } from '../entities/case-garage.entity';
import {
  CasePlateSuggestService,
  latestPerKey,
  normalizePlate,
} from './case-plate-suggest.service';

const row = (id: string, plate: string, name = 'An') => ({
  id,
  case_code: `GR-${id}`,
  license_plate: plate,
  customer_name: name,
  customer_phone: null,
  customer_code: null,
  vehicle_brand_name: null,
  vehicle_model_name: null,
  issued_at: null,
});

function makeRepo(rows: unknown[] = [], noteRows: unknown[] = []) {
  const qb: Record<string, jest.Mock> = {};
  for (const m of [
    'select',
    'distinctOn',
    'where',
    'andWhere',
    'orderBy',
    'addOrderBy',
    'limit',
  ])
    qb[m] = jest.fn(() => qb);
  qb.getRawMany = jest
    .fn()
    .mockResolvedValueOnce(rows)
    .mockResolvedValueOnce(noteRows);
  const raw = { createQueryBuilder: jest.fn(() => qb) };
  return { repo: raw as unknown as Repository<CaseGarage>, raw, qb };
}

describe('CasePlateSuggestService', () => {
  it('normalizePlate bỏ dấu, khoảng trắng và viết hoa', () => {
    expect(normalizePlate(' 51l-906.83 ')).toBe('51L90683');
    expect(normalizePlate(null)).toBe('');
  });

  it('so khớp theo biển chuẩn hóa và áp chi nhánh', async () => {
    const { repo, qb } = makeRepo();
    await new CasePlateSuggestService(repo).suggest('br1', '51l-906', 8);
    expect(qb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('regexp_replace'),
      { plate: '%51L906%' },
    );
    expect(qb.andWhere).toHaveBeenCalledWith('c.branch_id = :scopeBranchId', {
      scopeBranchId: 'br1',
    });
    expect(qb.limit).toHaveBeenCalledWith(80);
  });

  it('dưới 2 ký tự thì trả rỗng, không query', async () => {
    const { repo, raw } = makeRepo();
    await expect(
      new CasePlateSuggestService(repo).suggest(undefined, ' - 5'),
    ).resolves.toEqual([]);
    expect(raw.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('gộp phiếu cùng biển (khác cách viết), giữ phiếu mới nhất, tối đa limit', () => {
    const out = latestPerKey(
      [
        row('3', '51L-906.83', 'Mới'),
        row('2', '51L90683', 'Cũ'),
        row('1', '51H20870'),
        row('0', '81S64901'),
      ],
      (r) => normalizePlate(r.license_plate),
      2,
    );
    expect(out.map((s) => [s.caseId, s.customerName])).toEqual([
      ['3', 'Mới'],
      ['1', 'An'],
    ]);
  });

  it('kèm ghi chú sửa chữa gần nhất có nội dung của từng biển', async () => {
    const { repo, qb } = makeRepo(
      [row('3', '51L-906.83'), row('1', '51H20870')],
      [
        {
          plate: '51L90683',
          id: '2',
          case_code: 'GR-2',
          completion_note: '  Thay má phanh lần sau  ',
          completed_at: null,
        },
      ],
    );
    const out = await new CasePlateSuggestService(repo).suggest(
      undefined,
      '51',
    );
    expect(out.map((s) => s.lastCompletionNote)).toEqual([
      {
        note: 'Thay má phanh lần sau',
        caseId: '2',
        caseCode: 'GR-2',
        completedAt: null,
      },
      null,
    ]);
    expect(qb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('IN (:...plates)'),
      { plates: ['51L90683', '51H20870'] },
    );
  });

  it('theo tên khách: bỏ dấu, thoát ký tự LIKE, áp chi nhánh', async () => {
    const { repo, qb } = makeRepo();
    await new CasePlateSuggestService(repo).suggestByCustomer(
      'br1',
      ' Nguyễn 10% ',
    );
    expect(qb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('customer_name'),
      { name: '%nguyen 10\\%%' },
    );
    expect(qb.andWhere).toHaveBeenCalledWith('c.branch_id = :scopeBranchId', {
      scopeBranchId: 'br1',
    });
    expect(qb.orderBy).toHaveBeenCalledWith(
      '"c"."issued_at"',
      'DESC',
      'NULLS LAST',
    );
  });

  it('theo tên khách: gộp phiếu cùng khách cùng xe, giữ phiếu mới nhất của từng xe', async () => {
    const { repo } = makeRepo([
      row('5', '51L-906.83', 'Nguyễn An'),
      row('4', '51L90683', 'NGUYEN AN'),
      row('3', '51H20870', 'Nguyễn An'),
      { ...row('2', '', 'Nguyễn An'), license_plate: null },
      row('1', '51L-906.83', 'Nguyễn Ánh'),
    ]);
    const out = await new CasePlateSuggestService(repo).suggestByCustomer(
      undefined,
      'nguyen',
    );
    expect(out.map((s) => s.caseId)).toEqual(['5', '3', '2', '1']);
    expect(out[2].licensePlate).toBe('');
  });

  it('theo tên khách: dưới 2 ký tự thì trả rỗng, không query', async () => {
    const { repo, raw } = makeRepo();
    await expect(
      new CasePlateSuggestService(repo).suggestByCustomer(undefined, ' a '),
    ).resolves.toEqual([]);
    expect(raw.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('không có biển nào thì không query ghi chú', async () => {
    const { repo, qb } = makeRepo([]);
    await new CasePlateSuggestService(repo).suggest(undefined, '51');
    expect(qb.getRawMany).toHaveBeenCalledTimes(1);
  });
});
