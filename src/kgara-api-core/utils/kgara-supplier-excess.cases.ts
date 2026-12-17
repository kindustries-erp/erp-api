/**
 * Bộ ca "chi vượt phần NCC", dùng chung để kiểm SQL V1 và V2 cho cùng kết quả.
 * `payable`: số phải trả của phiếu. `payments`: tổng từng khoản chi thường. `lines`: dòng nợ trên sổ.
 */
export interface SupplierExcessCase {
  name: string;
  payable: number;
  payments: number[];
  lines: {
    partyType: string;
    amount: number;
    status?: string;
    isDeleted?: boolean;
  }[];
  settlements: {
    commissionType: string;
    method: string;
    amount: number;
    isDeleted?: boolean;
  }[];
  expected: number;
}

const broker = (amount: number) => ({ partyType: 'COMMISSION_BROKER', amount });
const assessor = (amount: number) => ({
  partyType: 'COMMISSION_ASSESSOR',
  amount,
});
const within = (commissionType: string, amount: number) => ({
  commissionType,
  method: 'WITHIN_PAID',
  amount,
});

export const KGARA_SUPPLIER_EXCESS_CASES: SupplierExcessCase[] = [
  {
    name: 'chưa tách dòng hoa hồng: chi dư không thành chi vượt phần NCC',
    payable: 100,
    payments: [150],
    lines: [{ partyType: 'SUPPLIER', amount: 100 }],
    settlements: [],
    expected: 0,
  },
  {
    name: 'ví dụ đã duyệt: phải trả 100, môi giới 50, chi thường 60',
    payable: 100,
    payments: [60],
    lines: [broker(50)],
    settlements: [],
    expected: 10,
  },
  {
    name: 'chi thường chưa quá phần NCC',
    payable: 100,
    payments: [20, 30],
    lines: [broker(50)],
    settlements: [],
    expected: 0,
  },
  {
    name: 'khoản WITHIN_PAID đã chuyển sang hoa hồng thì không tính vượt',
    payable: 100,
    payments: [80],
    lines: [broker(50)],
    settlements: [within('BROKER', 30)],
    expected: 0,
  },
  {
    name: 'WITHIN_PAID chặn trên bằng dòng hoa hồng; nhiều khoản cùng loại cộng dồn',
    payable: 100,
    payments: [120],
    lines: [broker(20)],
    settlements: [within('BROKER', 15), within('BROKER', 35)],
    expected: 20,
  },
  {
    name: 'WITHIN_PAID của loại không có dòng riêng thì bỏ qua',
    payable: 100,
    payments: [90],
    lines: [broker(30)],
    settlements: [within('ASSESSOR', 20)],
    expected: 20,
  },
  {
    name: 'hai dòng hoa hồng',
    payable: 100,
    payments: [30, 40],
    lines: [broker(30), assessor(20)],
    settlements: [],
    expected: 20,
  },
  {
    name: 'dòng đã VOID hoặc đã xóa không tính là đã tách',
    payable: 100,
    payments: [150],
    lines: [
      { ...broker(30), status: 'VOID' },
      { ...assessor(20), isDeleted: true },
    ],
    settlements: [],
    expected: 0,
  },
  {
    name: 'khoản đã xóa và OUTSIDE không giảm phần vượt',
    payable: 100,
    payments: [80],
    lines: [broker(50)],
    settlements: [
      { ...within('BROKER', 30), isDeleted: true },
      { commissionType: 'BROKER', method: 'OUTSIDE', amount: 50 },
    ],
    expected: 30,
  },
  {
    name: 'phần NCC bằng 0 hoặc âm do làm tròn: mọi khoản chi thường là chi vượt',
    payable: 49.5,
    payments: [10],
    lines: [broker(50)],
    settlements: [],
    expected: 10,
  },
  {
    name: 'chưa chi thường',
    payable: 100,
    payments: [],
    lines: [broker(50)],
    settlements: [],
    expected: 0,
  },
];
