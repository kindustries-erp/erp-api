/**
 * Bộ ca của quy tắc hoa hồng, dùng cho spec bản TS và spec đối chiếu bản SQL. Số lấy từ phiếu thật
 * trên staging (`GR-PDV2610-0004`, `-0001`, `GR-PDV2608-0006`) và ca biên.
 */
import type {
  CommissionPaid,
  CommissionSettlementLike,
  CommissionVoucherLike,
  KgaraCommissions,
  ReceivableSplit,
} from './kgara-commission.util';

export interface KgaraCommissionCase {
  name: string;
  tinhTrangDichVu: number;
  rawData: Record<string, unknown>;
  recordedCost: number | null;
  recordedProfit: number | null;
  vouchers: CommissionVoucherLike[];
  settlements: CommissionSettlementLike[];
  expected: {
    commissions: KgaraCommissions;
    cost: number | null;
    profit: number | null;
    paid: CommissionPaid;
  };
}

const voucher = (
  paymentContent: string,
  amount: number,
  paymentStatus = 'PAID',
): CommissionVoucherLike => ({
  voucherType: 'PAYMENT',
  paymentStatus,
  paymentContent,
  amount,
});

const settlement = (
  commissionType: string,
  method: string,
  amount: number,
  isDeleted = false,
): CommissionSettlementLike => ({ commissionType, method, amount, isDeleted });

const money = (
  general: number,
  assessor: number,
  broker: number,
): KgaraCommissions => ({ general, assessor, broker });

const paid = (
  general: number,
  assessor: number,
  broker: number,
  addedToPaid = general + assessor + broker,
): CommissionPaid => ({
  ...money(general, assessor, broker),
  total: general + assessor + broker,
  addedToPaid,
});

export const KGARA_COMMISSION_CASES: KgaraCommissionCase[] = [
  {
    name: 'chỉ có HH chung (GR-PDV2610-0004)',
    tinhTrangDichVu: 3,
    rawData: {
      TienFeedback: 9302000,
      TienHoaHongBaoHiem: 0,
      TienHoaHongMoiGioi: 0,
    },
    recordedCost: 50000000,
    recordedProfit: 32300000,
    vouchers: [],
    settlements: [],
    expected: {
      commissions: money(9302000, 0, 0),
      cost: 59302000,
      profit: 22998000,
      paid: paid(0, 0, 0),
    },
  },
  {
    name: 'phiếu 6.1 trả đủ HH môi giới, không đổi chi phí (GR-PDV2610-0001)',
    tinhTrangDichVu: 3,
    rawData: { TienHoaHongMoiGioi: 21875000 },
    recordedCost: 100000000,
    recordedProfit: 40000000,
    vouchers: [voucher('6.1. HH môi giới', 21875000)],
    settlements: [],
    expected: {
      commissions: money(0, 0, 21875000),
      cost: 100000000,
      profit: 40000000,
      paid: paid(0, 0, 21875000),
    },
  },
  {
    name: 'mỗi phiếu chi chỉ trừ đúng loại, vượt mức thì chặn; 6.3 đứng ngoài công nợ',
    tinhTrangDichVu: 3,
    rawData: {
      TienFeedback: '1000',
      TienHoaHongBaoHiem: 600,
      TienHoaHongMoiGioi: 300,
    },
    recordedCost: 5000,
    recordedProfit: 2000,
    vouchers: [
      voucher('6.2. HH giám định viên', 5000),
      voucher('6.3. HH chung', 400),
    ],
    settlements: [],
    expected: {
      commissions: money(1000, 600, 300),
      cost: 6000,
      profit: 1000,
      paid: paid(0, 600, 0),
    },
  },
  {
    name: '4. HHBH, 5, 6, phiếu chưa chi và phiếu thu không trừ hoa hồng',
    tinhTrangDichVu: 3,
    rawData: {
      TienFeedback: 500,
      TienHoaHongBaoHiem: 500,
      TienHoaHongMoiGioi: 500,
    },
    recordedCost: 5000,
    recordedProfit: 2000,
    vouchers: [
      voucher('4. HHBH', 100),
      voucher('5. HH Bán hàng', 100),
      voucher('6. HH Xưởng', 100),
      voucher('6.1. HH môi giới', 100, 'APPROVED'),
      voucher('6.3. HH chung', 100, 'PENDING'),
      { ...voucher('6.1. HH môi giới', 100), voucherType: 'RECEIPT' },
    ],
    settlements: [],
    expected: {
      commissions: money(500, 500, 500),
      cost: 5500,
      profit: 1500,
      paid: paid(0, 0, 0),
    },
  },
  {
    name: 'khoản tách trong tiền đã chi không cộng thêm vào đã chi',
    tinhTrangDichVu: 3,
    rawData: { TienHoaHongMoiGioi: 1000 },
    recordedCost: 5000,
    recordedProfit: 2000,
    vouchers: [voucher('6.1. HH môi giới', 200)],
    settlements: [settlement('BROKER', 'WITHIN_PAID', 800)],
    expected: {
      commissions: money(0, 0, 1000),
      cost: 5000,
      profit: 2000,
      paid: paid(0, 0, 1000, 200),
    },
  },
  {
    name: 'khoản trả ngoài cộng thêm; phiếu chi và khoản ghi nhận không vượt hoa hồng',
    tinhTrangDichVu: 3,
    rawData: { TienFeedback: 1000, TienHoaHongMoiGioi: 1000 },
    recordedCost: 5000,
    recordedProfit: 2000,
    vouchers: [voucher('6.1. HH môi giới', 900)],
    settlements: [
      settlement('GENERAL', 'OUTSIDE', 700),
      settlement('GENERAL', 'OUTSIDE', 999, true),
      settlement('BROKER', 'WITHIN_PAID', 600),
      settlement('BROKER', 'OUTSIDE', 500),
    ],
    expected: {
      commissions: money(1000, 0, 1000),
      cost: 6000,
      profit: 1000,
      paid: paid(0, 0, 1000, 400),
    },
  },
  {
    name: 'HH chung không tính đã trả dù có phiếu 6.3, môi giới giữ nguyên',
    tinhTrangDichVu: 3,
    rawData: { TienFeedback: 1000, TienHoaHongMoiGioi: 300 },
    recordedCost: 5000,
    recordedProfit: 2000,
    vouchers: [voucher('6.3. HH chung', 100)],
    settlements: [],
    expected: {
      commissions: money(1000, 0, 300),
      cost: 6000,
      profit: 1000,
      paid: paid(0, 0, 0),
    },
  },
  {
    name: 'phiếu chưa hoàn thành không có hoa hồng',
    tinhTrangDichVu: 2,
    rawData: { TienFeedback: 1000, TienHoaHongBaoHiem: 500 },
    recordedCost: 5000,
    recordedProfit: 2000,
    vouchers: [voucher('6.2. HH giám định viên', 500)],
    settlements: [],
    expected: {
      commissions: money(0, 0, 0),
      cost: 5000,
      profit: 2000,
      paid: paid(0, 0, 0),
    },
  },
  {
    name: 'chưa ghi nhận chi phí và lãi thì vẫn trống',
    tinhTrangDichVu: 3,
    rawData: { TienFeedback: 1000 },
    recordedCost: null,
    recordedProfit: null,
    vouchers: [],
    settlements: [],
    expected: {
      commissions: money(1000, 0, 0),
      cost: null,
      profit: null,
      paid: paid(0, 0, 0),
    },
  },
  {
    name: 'giá trị không phải số hoặc âm tính là 0',
    tinhTrangDichVu: 3,
    rawData: {
      TienFeedback: 'abc',
      TienHoaHongBaoHiem: -5,
      TienHoaHongMoiGioi: true,
    },
    recordedCost: 5000,
    recordedProfit: 2000,
    vouchers: [],
    settlements: [],
    expected: {
      commissions: money(0, 0, 0),
      cost: 5000,
      profit: 2000,
      paid: paid(0, 0, 0),
    },
  },
];

export interface KgaraCommissionSplitCase {
  name: string;
  split: ReceivableSplit;
  total: number;
  general: number;
  unassigned: number;
}

export const KGARA_COMMISSION_SPLIT_CASES: KgaraCommissionSplitCase[] = [
  {
    name: 'chỉ có phần bảo hiểm: HH chung chưa phân bên (GR-PDV2610-0004)',
    split: { dueKH: 0, dueBH: 79582000 },
    total: 88884000,
    general: 9302000,
    unassigned: 9302000,
  },
  {
    name: 'có cả khách và bảo hiểm (GR-PDV2608-0006)',
    split: { dueKH: 2198640, dueBH: 9284760 },
    total: 13316400,
    general: 1833000,
    unassigned: 1833000,
  },
  {
    name: 'không có bảo hiểm',
    split: { dueKH: 9000, dueBH: 0 },
    total: 10000,
    general: 1000,
    unassigned: 1000,
  },
  {
    name: 'phần chia đã khớp tổng: không có phần chưa phân bên',
    split: { dueKH: 4000, dueBH: 6000 },
    total: 10000,
    general: 1000,
    unassigned: 0,
  },
  {
    name: 'lệch số khác HH chung: không có phần chưa phân bên',
    split: { dueKH: 4000, dueBH: 4000 },
    total: 10000,
    general: 1000,
    unassigned: 0,
  },
  {
    name: 'không có HH chung',
    split: { dueKH: 4000, dueBH: 4000 },
    total: 8000,
    general: 0,
    unassigned: 0,
  },
];
