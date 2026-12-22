import type { ImportSchema } from '@/v2/core/engines/xlsx';

/** Một dòng của file mẫu chuẩn, dùng chung cho mọi ngân hàng và sổ quỹ. */
export interface StatementTemplateRow {
  transactedAt: Date;
  creditAmount: number | null;
  debitAmount: number | null;
  balance: number | null;
  referenceNumber: string | null;
  description: string;
  correspondentName: string | null;
  correspondentAccount: string | null;
  correspondentBank: string | null;
  efdDate: Date | null;
}

export const TEMPLATE_SHEET = 'Sao kê';
export const CREDIT_HEADER = 'Tiền vào';
export const DEBIT_HEADER = 'Tiền ra';

export const STATEMENT_TEMPLATE_SCHEMA: ImportSchema<StatementTemplateRow> = {
  columns: [
    {
      key: 'transactedAt',
      header: 'Ngày giao dịch',
      type: 'date',
      required: true,
      width: 20,
      note: 'Bắt buộc. Nhập dd/MM/yyyy hoặc dd/MM/yyyy HH:mm:ss, giờ Việt Nam. Có giờ thì nhận dòng trùng chính xác hơn.',
    },
    {
      key: 'creditAmount',
      header: CREDIT_HEADER,
      type: 'number',
      min: 0,
      width: 18,
      note: 'Số tiền nhận (thu, ghi có). Mỗi dòng chỉ điền một trong hai cột Tiền vào hoặc Tiền ra, không ghi dấu âm.',
    },
    {
      key: 'debitAmount',
      header: DEBIT_HEADER,
      type: 'number',
      min: 0,
      width: 18,
      note: 'Số tiền chi (ghi nợ), gồm cả phí nếu ngân hàng trừ chung. Không ghi dấu âm.',
    },
    {
      key: 'balance',
      header: 'Số dư',
      type: 'number',
      width: 18,
      note: 'Số dư sau giao dịch. Không bắt buộc, nhưng nên điền để hệ thống phát hiện thiếu hoặc trùng dòng.',
    },
    {
      key: 'referenceNumber',
      header: 'Số tham chiếu',
      type: 'string',
      maxLength: 255,
      width: 24,
      note: 'Mã giao dịch của ngân hàng. Nên luôn điền: đây là căn cứ chính để nhận ra giao dịch đã import.',
    },
    {
      key: 'description',
      header: 'Diễn giải',
      type: 'string',
      required: true,
      width: 44,
      note: 'Bắt buộc. Nội dung giao dịch trên sao kê.',
    },
    {
      key: 'correspondentName',
      header: 'Tên đối ứng',
      type: 'string',
      maxLength: 255,
      width: 30,
      note: 'Người chuyển hoặc người nhận.',
    },
    {
      key: 'correspondentAccount',
      header: 'TK đối ứng',
      type: 'string',
      maxLength: 255,
      width: 20,
      note: 'Số tài khoản của bên kia. Cột này đã định dạng Text để giữ số 0 ở đầu.',
    },
    {
      key: 'correspondentBank',
      header: 'NH đối ứng',
      type: 'string',
      maxLength: 255,
      width: 18,
      note: 'Ngân hàng của bên kia.',
    },
    {
      key: 'efdDate',
      header: 'Ngày hiệu lực',
      type: 'date',
      width: 16,
      note: 'Không bắt buộc. Nhập dd/MM/yyyy.',
    },
  ],
};
