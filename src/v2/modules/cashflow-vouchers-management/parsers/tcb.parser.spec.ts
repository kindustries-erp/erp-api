import type { StatementIssue } from '../import/statement.types';
import { parseTcbCsv } from './tcb.parser';

const HEADER =
  'Ngay KH thuc hien,Ngay giao dich,So but toan,Ngan hang doi tac,Tai khoan dich,Ten tai khoan doi ung,Dien giai,No,Co,Phi - Lai,Thue,So du';

const parse = (...lines: string[]) => {
  const issues: StatementIssue[] = [];
  const rows = parseTcbCsv(
    Buffer.from([HEADER, ...lines].join('\n')),
    undefined,
    'acc',
    undefined,
    undefined,
    (i) => issues.push(i),
  );
  return { rows, issues };
};

describe('parseTcbCsv', () => {
  it('đọc dòng kèm số dòng, ngày theo giờ VN', () => {
    const { rows, issues } = parse(
      '01/12/2026 09:00:00,02/12/2026,FT1,VCB,001,CTY A,Thu,,1000,,,5000',
    );
    expect(issues).toEqual([]);
    expect(rows).toEqual([
      expect.objectContaining({
        rowNumber: 2,
        referenceNumber: 'FT1',
        creditAmount: 1000,
        transDate: '2026-12-01T02:00:00.000Z',
      }),
    ]);
  });

  it('ô số dư trống là không có số dư, khác với số dư bằng 0', () => {
    const { rows } = parse(
      '01/12/2026,01/12/2026,FT1,VCB,001,CTY A,Thu,,1000,,,',
      '01/12/2026,01/12/2026,FT2,VCB,001,CTY A,Chi,1000,,,,0',
    );
    expect(rows.map((r) => r.balance)).toEqual([undefined, 0]);
  });

  it('ngày không đọc được: cảnh báo và không gán ngày hiện tại', () => {
    const { rows, issues } = parse(
      'xx,yy,FT1,VCB,001,CTY A,Thu,,1000,,,5000',
      '01/12/2026,01/12/2026,FT2,VCB,001,CTY A,Thu,,2000,,,7000',
    );
    expect(rows.map((r) => r.referenceNumber)).toEqual(['FT2']);
    expect(issues).toEqual([
      {
        row: 2,
        message: 'Ngày giao dịch không đọc được',
        severity: 'warning',
      },
    ]);
  });
});
