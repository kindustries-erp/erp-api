/**
 * Plan B (KINDU-3940), rà soát HĐ khấu trừ 1.080.000 ngày 10/12/2026: ghi chú trên 10 HĐ garage chưa có sao kê
 * và 1 dòng sao kê 1.080.000 còn trống (FT26156398635517 đã cấn trừ HĐ 1078 ở đợt 2, FT26311807893092 cấn trừ HĐ 2156 ở đợt 3). Chỉ ghi `notes` / `note`, không đổi cấn trừ.
 * Dòng ghi chú bắt đầu bằng `[Cấn trừ đợt 2 - 1080]` nên chạy lại chỉ thay dòng của mình, giữ ghi chú khác.
 */
export const DEDUCTIBLE_1080_MARKER = '[Cấn trừ đợt 2 - 1080]';

export interface DeductibleInvoiceNote {
  invoiceNo: string;
  serialNo: string;
  note: string;
}

export interface DeductibleBankNote {
  bankRef: string;
  note: string;
}

const S = 'C26TGA';
const NO_BANK =
  'Chưa tìm thấy sao kê 1.080.000 theo biển số, tên khách, số HĐ (rà soát 10/12/2026); cần hỏi khách đã trả chưa và trả bằng cách nào.';

const inv = (invoiceNo: string, note: string): DeductibleInvoiceNote => ({
  invoiceNo,
  serialNo: S,
  note,
});

export const DEDUCTIBLE_INVOICE_NOTES: readonly DeductibleInvoiceNote[] = [
  inv(
    '926',
    `Phần khách khấu trừ của phiếu GR-PDV2604-0019 (T.E.C, xe 51L97161; cùng phiếu có HĐ 927). Còn dự thu 1.080.000. ${NO_BANK}`,
  ),
  inv(
    '940',
    `Phần khách khấu trừ của phiếu GR-PDV2605-0005 (T.E.C, xe 51D61547; cùng phiếu có HĐ 939). Còn dự thu 1.080.000. ${NO_BANK}`,
  ),
  inv(
    '1092',
    `Phần khách khấu trừ của phiếu GR-PDV2606-0027 (Nguyễn Minh Thới, xe 72F00506; cùng phiếu có HĐ 1091). Còn dự thu 1.080.000. ${NO_BANK}`,
  ),
  inv(
    '1207',
    `Phần khách khấu trừ của phiếu GR-PDV2607-0022 (T.E.C, xe 51H87517; cùng phiếu có HĐ 1209). Phiếu thu tay 1.000.000 + 80.000 không sao kê đã hủy ở Plan A. ${NO_BANK}`,
  ),
  inv(
    '1214',
    `Phần khách khấu trừ của phiếu GR-PDV2607-0014 (xe 51K68448; cùng phiếu có HĐ 1215). Phiếu thu tay 1.080.000 không sao kê đã hủy ở Plan A. ${NO_BANK}`,
  ),
  inv(
    '1750',
    `Phần khách khấu trừ của phiếu GR-PDV2609-0057 (xe 51M94390; cùng phiếu có HĐ 1744). Phiếu thu tay 1.080.000 không sao kê đã hủy ở Plan A. ${NO_BANK}`,
  ),
  inv(
    '1962',
    `Phần khách khấu trừ của phiếu GR-PDV2610-0010 (Phạm Hùng, xe 49A43968; cùng phiếu có HĐ 1963). Còn dự thu 1.080.000. ${NO_BANK}`,
  ),
  inv(
    '2137',
    `Phần khách khấu trừ của phiếu GR-PDV2610-0015 (Lê Thị Đông, xe 51M62377; cùng phiếu có HĐ 2136). Còn dự thu 1.080.000. ${NO_BANK}`,
  ),
  inv(
    '2185',
    `Phần khách khấu trừ của phiếu GR-PDV2609-0029 (Nguyễn Thị Mai Hoan, xe 51L63944; cùng phiếu có HĐ 2186). Còn dự thu 1.080.000. ${NO_BANK}`,
  ),
  inv(
    '2183',
    `Phần khách khấu trừ của phiếu GR-PDV2610-0040 (Cơ Hội và Thách Thức, xe 50LD16608; cùng phiếu có HĐ 2184). Còn dự thu 1.080.000. ${NO_BANK}`,
  ),
];

export const DEDUCTIBLE_BANK_NOTES: readonly DeductibleBankNote[] = [
  {
    bankRef: 'FT26271544361091',
    note: 'Chưa cấn trừ. Nội dung "ck xe 50E13382"; biển này chỉ có HĐ 1896 (WO S52801-WO-260908-0017, bảo hiểm MIC, có dòng giảm phần khách thanh toán). Chưa có HĐ khấu trừ 1.080.000 cho xe này, chờ kế toán xác nhận (rà soát 10/12/2026).',
  },
];
