import type { B03Code } from './cashflow-attributes.constants';

/** Dòng ngoài danh mục B03: chưa phân loại và chuyển nội bộ, để thấy phần lệch với số dư thật. */
export type B03ExtraCode = 'UNCLASSIFIED' | 'INTERNAL';
export type B03TotalCode = '20' | '30' | '40' | '50' | '60' | '70';
export type B03RowCode = B03Code | B03TotalCode | B03ExtraCode;

export interface B03LineDefinition {
  code: B03RowCode;
  label: string;
  kind: 'line' | 'total' | 'balance' | 'extra';
}

/** Chỉ tiêu B03-DN (TT200, phương pháp trực tiếp) theo đúng thứ tự trình bày. */
export const B03_LINES: readonly B03LineDefinition[] = [
  {
    code: '01',
    kind: 'line',
    label: 'Tiền thu từ bán hàng, cung cấp dịch vụ và doanh thu khác',
  },
  {
    code: '02',
    kind: 'line',
    label: 'Tiền chi trả cho người cung cấp hàng hóa và dịch vụ',
  },
  { code: '03', kind: 'line', label: 'Tiền chi trả cho người lao động' },
  { code: '04', kind: 'line', label: 'Tiền lãi vay đã trả' },
  { code: '05', kind: 'line', label: 'Thuế thu nhập doanh nghiệp đã nộp' },
  { code: '06', kind: 'line', label: 'Tiền thu khác từ hoạt động kinh doanh' },
  { code: '07', kind: 'line', label: 'Tiền chi khác cho hoạt động kinh doanh' },
  {
    code: '20',
    kind: 'total',
    label: 'Lưu chuyển tiền thuần từ hoạt động kinh doanh',
  },
  {
    code: '21',
    kind: 'line',
    label: 'Tiền chi để mua sắm, xây dựng TSCĐ và các tài sản dài hạn khác',
  },
  {
    code: '22',
    kind: 'line',
    label: 'Tiền thu từ thanh lý, nhượng bán TSCĐ và các tài sản dài hạn khác',
  },
  {
    code: '23',
    kind: 'line',
    label: 'Tiền chi cho vay, mua các công cụ nợ của đơn vị khác',
  },
  {
    code: '24',
    kind: 'line',
    label: 'Tiền thu hồi cho vay, bán lại các công cụ nợ của đơn vị khác',
  },
  {
    code: '25',
    kind: 'line',
    label: 'Tiền chi đầu tư góp vốn vào đơn vị khác',
  },
  {
    code: '26',
    kind: 'line',
    label: 'Tiền thu hồi đầu tư góp vốn vào đơn vị khác',
  },
  {
    code: '27',
    kind: 'line',
    label: 'Tiền thu lãi cho vay, cổ tức và lợi nhuận được chia',
  },
  {
    code: '30',
    kind: 'total',
    label: 'Lưu chuyển tiền thuần từ hoạt động đầu tư',
  },
  {
    code: '31',
    kind: 'line',
    label: 'Tiền thu từ phát hành cổ phiếu, nhận vốn góp của chủ sở hữu',
  },
  {
    code: '32',
    kind: 'line',
    label: 'Tiền trả lại vốn góp cho các chủ sở hữu',
  },
  { code: '33', kind: 'line', label: 'Tiền thu từ đi vay' },
  { code: '34', kind: 'line', label: 'Tiền trả nợ gốc vay' },
  { code: '35', kind: 'line', label: 'Tiền trả nợ gốc thuê tài chính' },
  {
    code: '36',
    kind: 'line',
    label: 'Cổ tức, lợi nhuận đã trả cho chủ sở hữu',
  },
  {
    code: '40',
    kind: 'total',
    label: 'Lưu chuyển tiền thuần từ hoạt động tài chính',
  },
  {
    code: '50',
    kind: 'total',
    label: 'Lưu chuyển tiền thuần trong kỳ (50 = 20 + 30 + 40)',
  },
  {
    code: 'UNCLASSIFIED',
    kind: 'extra',
    label: 'Dòng tiền chưa phân loại mục đích',
  },
  { code: 'INTERNAL', kind: 'extra', label: 'Chuyển nội bộ (không lên B03)' },
  { code: '60', kind: 'balance', label: 'Tiền và tương đương tiền đầu kỳ' },
  {
    code: '70',
    kind: 'balance',
    label: 'Tiền và tương đương tiền cuối kỳ (70 = 50 + 60 + dòng ngoài B03)',
  },
];

/** Chỉ tiêu tổng: cộng các chỉ tiêu con. */
export const B03_TOTALS: Record<'20' | '30' | '40', readonly B03Code[]> = {
  '20': ['01', '02', '03', '04', '05', '06', '07'],
  '30': ['21', '22', '23', '24', '25', '26', '27'],
  '40': ['31', '32', '33', '34', '35', '36'],
};
