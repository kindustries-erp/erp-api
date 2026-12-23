import type { AccountingRegime } from '@/v2/modules/company-profile-management';
import type { StatementLineDefinition } from './financial-statement.types';

/**
 * Cách lấy số của chỉ tiêu dòng B02 từ phát sinh của các TK (theo tiền tố mã TK gốc):
 * `CREDIT` = phát sinh Có, `DEBIT` = phát sinh Nợ, `NET_CREDIT` = Có − Nợ, `NET_DEBIT` = Nợ − Có.
 */
export type B02Measure = 'CREDIT' | 'DEBIT' | 'NET_CREDIT' | 'NET_DEBIT';
export type B02Source = readonly (readonly [
  prefix: string,
  measure: B02Measure,
])[];

export interface B02LineDefinition extends StatementLineDefinition {
  source?: B02Source;
}

/** B02-DN (Thông tư 200). Chưa có bút toán kết chuyển 911 nên số lấy thẳng từ TK loại 5–8. */
export const B02_TT200: readonly B02LineDefinition[] = [
  {
    code: '01',
    kind: 'line',
    label: 'Doanh thu bán hàng và cung cấp dịch vụ',
    source: [['511', 'CREDIT']],
  },
  {
    code: '02',
    kind: 'line',
    label: 'Các khoản giảm trừ doanh thu',
    source: [
      ['511', 'DEBIT'],
      ['521', 'NET_DEBIT'],
    ],
  },
  {
    code: '10',
    kind: 'total',
    label: 'Doanh thu thuần về bán hàng và cung cấp dịch vụ',
    formula: [
      ['01', 1],
      ['02', -1],
    ],
  },
  {
    code: '11',
    kind: 'line',
    label: 'Giá vốn hàng bán',
    source: [['632', 'NET_DEBIT']],
  },
  {
    code: '20',
    kind: 'total',
    label: 'Lợi nhuận gộp về bán hàng và cung cấp dịch vụ',
    formula: [
      ['10', 1],
      ['11', -1],
    ],
  },
  {
    code: '21',
    kind: 'line',
    label: 'Doanh thu hoạt động tài chính',
    source: [['515', 'NET_CREDIT']],
  },
  {
    code: '22',
    kind: 'line',
    label: 'Chi phí tài chính',
    source: [['635', 'NET_DEBIT']],
  },
  {
    code: '25',
    kind: 'line',
    label: 'Chi phí bán hàng',
    source: [['641', 'NET_DEBIT']],
  },
  {
    code: '26',
    kind: 'line',
    label: 'Chi phí quản lý doanh nghiệp',
    source: [['642', 'NET_DEBIT']],
  },
  {
    code: '30',
    kind: 'total',
    label: 'Lợi nhuận thuần từ hoạt động kinh doanh',
    formula: [
      ['20', 1],
      ['21', 1],
      ['22', -1],
      ['25', -1],
      ['26', -1],
    ],
  },
  {
    code: '31',
    kind: 'line',
    label: 'Thu nhập khác',
    source: [['711', 'NET_CREDIT']],
  },
  {
    code: '32',
    kind: 'line',
    label: 'Chi phí khác',
    source: [['811', 'NET_DEBIT']],
  },
  {
    code: '40',
    kind: 'total',
    label: 'Lợi nhuận khác',
    formula: [
      ['31', 1],
      ['32', -1],
    ],
  },
  {
    code: '50',
    kind: 'total',
    label: 'Tổng lợi nhuận kế toán trước thuế',
    formula: [
      ['30', 1],
      ['40', 1],
    ],
  },
  {
    code: '51',
    kind: 'line',
    label: 'Chi phí thuế TNDN hiện hành',
    source: [['8211', 'NET_DEBIT']],
  },
  {
    code: '52',
    kind: 'line',
    label: 'Chi phí thuế TNDN hoãn lại',
    source: [['8212', 'NET_DEBIT']],
  },
  {
    code: '60',
    kind: 'total',
    label: 'Lợi nhuận sau thuế thu nhập doanh nghiệp',
    formula: [
      ['50', 1],
      ['51', -1],
      ['52', -1],
    ],
  },
];

/** B02-DNN (Thông tư 133): chi phí bán hàng và quản lý gộp vào 24 "Chi phí quản lý kinh doanh". */
export const B02_TT133: readonly B02LineDefinition[] = [
  {
    code: '01',
    kind: 'line',
    label: 'Doanh thu bán hàng và cung cấp dịch vụ',
    source: [['511', 'CREDIT']],
  },
  {
    code: '02',
    kind: 'line',
    label: 'Các khoản giảm trừ doanh thu',
    source: [
      ['511', 'DEBIT'],
      ['521', 'NET_DEBIT'],
    ],
  },
  {
    code: '10',
    kind: 'total',
    label: 'Doanh thu thuần về bán hàng và cung cấp dịch vụ',
    formula: [
      ['01', 1],
      ['02', -1],
    ],
  },
  {
    code: '11',
    kind: 'line',
    label: 'Giá vốn hàng bán',
    source: [['632', 'NET_DEBIT']],
  },
  {
    code: '20',
    kind: 'total',
    label: 'Lợi nhuận gộp về bán hàng và cung cấp dịch vụ',
    formula: [
      ['10', 1],
      ['11', -1],
    ],
  },
  {
    code: '21',
    kind: 'line',
    label: 'Doanh thu hoạt động tài chính',
    source: [['515', 'NET_CREDIT']],
  },
  {
    code: '22',
    kind: 'line',
    label: 'Chi phí tài chính',
    source: [['635', 'NET_DEBIT']],
  },
  {
    code: '24',
    kind: 'line',
    label: 'Chi phí quản lý kinh doanh',
    source: [
      ['641', 'NET_DEBIT'],
      ['642', 'NET_DEBIT'],
    ],
  },
  {
    code: '30',
    kind: 'total',
    label: 'Lợi nhuận thuần từ hoạt động kinh doanh',
    formula: [
      ['20', 1],
      ['21', 1],
      ['22', -1],
      ['24', -1],
    ],
  },
  {
    code: '31',
    kind: 'line',
    label: 'Thu nhập khác',
    source: [['711', 'NET_CREDIT']],
  },
  {
    code: '32',
    kind: 'line',
    label: 'Chi phí khác',
    source: [['811', 'NET_DEBIT']],
  },
  {
    code: '40',
    kind: 'total',
    label: 'Lợi nhuận khác',
    formula: [
      ['31', 1],
      ['32', -1],
    ],
  },
  {
    code: '50',
    kind: 'total',
    label: 'Tổng lợi nhuận kế toán trước thuế',
    formula: [
      ['30', 1],
      ['40', 1],
    ],
  },
  {
    code: '51',
    kind: 'line',
    label: 'Chi phí thuế thu nhập doanh nghiệp',
    source: [['821', 'NET_DEBIT']],
  },
  {
    code: '60',
    kind: 'total',
    label: 'Lợi nhuận sau thuế thu nhập doanh nghiệp',
    formula: [
      ['50', 1],
      ['51', -1],
    ],
  },
];

export const B02_CATALOG: Record<
  AccountingRegime,
  { form: string; lines: readonly B02LineDefinition[] }
> = {
  TT200: { form: 'B02-DN', lines: B02_TT200 },
  TT133: { form: 'B02-DNN', lines: B02_TT133 },
};
