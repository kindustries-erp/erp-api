import { splitCasePayable, SUPPLIER_UNKNOWN_KEY } from './payable-split.rule';

const item = (
  account: string,
  amount: number,
  code = '',
  name = '',
): Record<string, unknown> => ({
  TaiKhoanNoCode: '1541',
  TaiKhoanCoCode: account,
  ChiPhi: amount,
  DoiTacCoCode: code,
  DoiTacCoName: name,
});

describe('splitCasePayable', () => {
  it('tách mỗi NCC 331 một dòng, phần còn lại là vật tư kho', () => {
    const r = splitCasePayable(
      [
        item('152', 700),
        item('331', 200, 'NCC01', 'Gara A'),
        item('331', 50, 'NCC01', 'Gara A'),
        item('331', 50, 'NCC02', 'Sơn B'),
      ],
      1000,
    );
    expect(r.stock).toBe(700);
    expect(r.stockFromJournal).toBe(true);
    expect(r.suppliers).toEqual([
      {
        partyKey: 'NCC01',
        partyCode: 'NCC01',
        partyName: 'Gara A',
        amount: 250,
      },
      { partyKey: 'NCC02', partyCode: 'NCC02', partyName: 'Sơn B', amount: 50 },
    ]);
  });

  it('chỉ có 331: dòng kho bằng 0 vẫn trả về', () => {
    const r = splitCasePayable([item('331', 300, 'NCC01')], 300);
    expect(r.stock).toBe(0);
    expect(r.suppliers).toHaveLength(1);
    expect(r.stockFromJournal).toBe(true);
  });

  it('không mã đối tác thì khóa theo tên; không cả tên thì NCC chưa xác định', () => {
    const r = splitCasePayable(
      [item('331', 100, '', 'Thợ C'), item('331', 40)],
      200,
    );
    expect(r.suppliers.map((s) => [s.partyKey, s.partyCode])).toEqual([
      ['NCC_CHUA_XAC_DINH', SUPPLIER_UNKNOWN_KEY],
      ['name:Thợ C', SUPPLIER_UNKNOWN_KEY],
    ]);
    expect(r.stock).toBe(60);
    expect(r.stockFromJournal).toBe(false);
  });

  it('tổng 331 vượt phần NCC thì không tách', () => {
    const r = splitCasePayable([item('331', 500, 'NCC01')], 300);
    expect(r).toMatchObject({
      stock: 300,
      suppliers: [],
      stockFromJournal: false,
    });
  });

  it('không có bút toán hoặc không có 331 thì cả số ở dòng gốc', () => {
    expect(splitCasePayable(null, 100)).toMatchObject({
      stock: 100,
      suppliers: [],
    });
    expect(splitCasePayable([item('152', 100)], 100)).toMatchObject({
      stock: 100,
      suppliers: [],
      stockFromJournal: true,
    });
    expect(splitCasePayable([item('152', 60)], 100)).toMatchObject({
      stock: 100,
      stockFromJournal: false,
    });
    expect(splitCasePayable([], 0).stockFromJournal).toBe(false);
  });

  it('người nhận hoa hồng 335 chỉ trả khi có đúng một người', () => {
    const one = splitCasePayable(
      [item('335', 30, 'MG01', 'Anh D'), item('335', 20, 'MG01', 'Anh D')],
      0,
    );
    expect(one.commissionRecipient).toEqual({
      partyCode: 'MG01',
      partyName: 'Anh D',
    });
    const two = splitCasePayable(
      [item('335', 30, 'MG01'), item('335', 20, 'GDV02')],
      0,
    );
    expect(two.commissionRecipient).toBeNull();
  });

  it('bỏ qua dòng số tiền âm hoặc 0 và tổng các dòng bằng phần NCC', () => {
    const r = splitCasePayable(
      [
        item('331', -10, 'NCC01'),
        item('331', 0, 'NCC02'),
        item('331', 33.335, 'NCC03'),
      ],
      100,
    );
    expect(r.suppliers.map((s) => s.partyKey)).toEqual(['NCC03']);
    expect(r.stock + r.suppliers.reduce((s, p) => s + p.amount, 0)).toBeCloseTo(
      100,
      2,
    );
  });
});
