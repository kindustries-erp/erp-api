/** Gợi ý cách sửa cho từng lỗi hoặc cảnh báo của file đối chiếu PDV, hiện trong drawer xem trước. */
export const RECONCILIATION_GARAGE_HINTS = {
  managementDuplicate:
    'Mỗi phiếu chỉ gắn một Mã dòng tiền; giữ một dòng, xóa mã ở dòng còn lại',
  management:
    'Kiểm tra mã trên Sổ dòng tiền, hoặc để trống ô Mã dòng tiền rồi gắn sao kê sau',
  invoiceNotFound:
    'Nhập hoặc đồng bộ hóa đơn vào Hóa đơn V2 rồi tải file lên lại',
  invoiceAmbiguous: 'Điền MST người bán để chọn đúng hóa đơn',
  invoiceDirection: 'Chiều chỉ nhận "Ra" (bán) hoặc "Vào" (mua)',
  invoiceMissingKey: 'Điền đủ Ký hiệu và Số HĐ như trên hóa đơn',
  invoiceSellerTax: 'Hóa đơn vào cần MST người bán',
  lockedColumn:
    'Thêm phiếu bằng dòng trống dưới PDV, đừng chép hoặc sửa ô khóa của dòng phiếu cũ',
  caseCode: 'Điền đúng Mã PDV có trong file',
  caseCancelled: 'PDV đã hủy hoặc xóa, bỏ dòng này',
  caseRow: 'Ghi phiếu vào dòng ngay dưới dòng PDV, dòng PDV chỉ để xem',
  voucherCode: 'Để trống ô Mã phiếu ở dòng mới; mã do hệ thống cấp',
  rule: 'Sửa Loại, Phương thức hoặc Nội dung theo danh sách chọn trong file',
  mismatch:
    'Phiếu có sẵn sửa trên màn hình phiếu; file đối chiếu chỉ thêm phiếu mới và gắn chứng từ',
  conflict:
    'PDV đã có thay đổi thu chi sau khi tải file: tải file mới để tránh tạo trùng',
} as const;

/** Phiếu mới của PDV đã có thay đổi thu chi sau khi tải file: dễ tạo trùng. */
export const RECONCILIATION_GARAGE_CONFLICT_WARNING =
  'PDV đã có thay đổi thu chi sau khi tải file';

/** Câu cảnh báo khi phiếu mới vẫn tạo được nhưng không gắn dòng tiền. */
export const reconciliationGarageUnlinkedWarning = (reason: string) =>
  `${reason}. Phiếu sẽ tạo mà không gắn sao kê`;
