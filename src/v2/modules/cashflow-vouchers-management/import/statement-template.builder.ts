import { buildImportTemplate } from '@/v2/core/engines/xlsx';

import {
  STATEMENT_TEMPLATE_SCHEMA,
  TEMPLATE_SHEET,
} from './statement-template.schema';

const EXAMPLE_SHEET = 'Ví dụ';
const GUIDE_SHEET = 'Hướng dẫn';
const TEXT_KEYS = ['referenceNumber', 'correspondentAccount'];
const MONEY_KEYS = ['creditAmount', 'debitAmount', 'balance'];

/** Dòng ví dụ, cùng thứ tự cột với schema. Nằm ở sheet riêng để không bị import thành giao dịch thật. */
const EXAMPLES: (string | number)[][] = [
  [
    '01/12/2026 09:15:30',
    5000000,
    '',
    15000000,
    'FT26335000123',
    'CONG TY A thanh toan hoa don 00012',
    'CONG TY TNHH A',
    '0071000123456',
    'VCB',
    '01/12/2026',
  ],
  [
    '01/12/2026 14:02:10',
    '',
    1200000,
    13800000,
    'FT26335000456',
    'Thanh toan tien hang thang 11',
    'CUA HANG B',
    '19012345678901',
    'TCB',
    '01/12/2026',
  ],
  [
    '02/12/2026',
    '',
    11000,
    13789000,
    'FT26336000007',
    'Phi quan ly tai khoan',
    '',
    '',
    '',
    '',
  ],
];

const guideRows = (accountLabel: string): string[][] => [
  ['Tài khoản', accountLabel],
  [
    'Bước 1',
    `Điền giao dịch vào sheet "${TEMPLATE_SHEET}", từ dòng 2. Giữ nguyên dòng tiêu đề. Cột có (*) là bắt buộc.`,
  ],
  [
    'Bước 2',
    'Mỗi dòng chỉ điền một trong hai cột: Tiền vào hoặc Tiền ra. Số tiền là số dương.',
  ],
  [
    'Bước 3',
    'Lưu file dạng .xlsx, chọn file ở màn hình Import rồi bấm Kiểm tra. Chưa có gì được ghi ở bước này.',
  ],
  [
    'Tránh trùng',
    'Luôn điền Số tham chiếu nếu ngân hàng có cung cấp. Thiếu số này, hệ thống chỉ có thể đánh dấu "Nghi trùng" theo ngày và số tiền.',
  ],
  [
    'Đối soát',
    'Nên điền Số dư sau từng giao dịch để hệ thống báo khi thiếu dòng. Giữ đúng thứ tự như trên sao kê.',
  ],
  [
    'TCB, BIDV',
    'Nên import file gốc tải từ ngân hàng thay vì file mẫu này, để không phải nhập lại và tránh trùng dòng.',
  ],
  ['Giới hạn', 'Tối đa 5.000 dòng mỗi file, 5 file mỗi lần, 10 MB mỗi file.'],
];

/** File mẫu import: sheet nhập liệu (trống), sheet ví dụ và sheet hướng dẫn. */
export function buildStatementTemplate(accountLabel: string): Promise<Buffer> {
  const { columns } = STATEMENT_TEMPLATE_SCHEMA;
  return buildImportTemplate(STATEMENT_TEMPLATE_SCHEMA, {
    sheetName: TEMPLATE_SHEET,
    exampleRows: [],
    referenceSheets: [
      {
        name: EXAMPLE_SHEET,
        columns: columns.map((c) => ({ header: c.header, width: c.width })),
        rows: EXAMPLES,
      },
      {
        name: GUIDE_SHEET,
        columns: [
          { header: 'Mục', width: 16 },
          { header: 'Nội dung', width: 110 },
        ],
        rows: guideRows(accountLabel),
      },
    ],
    decorate: (wb, sheet) => {
      for (const ws of [sheet, wb.getWorksheet(EXAMPLE_SHEET)]) {
        if (!ws) continue;
        columns.forEach((c, i) => {
          const col = ws.getColumn(i + 1);
          if (TEXT_KEYS.includes(c.key)) col.numFmt = '@';
          if (MONEY_KEYS.includes(c.key)) col.numFmt = '#,##0';
          if (c.key === 'transactedAt') col.numFmt = 'dd/mm/yyyy hh:mm:ss';
          if (c.key === 'efdDate') col.numFmt = 'dd/mm/yyyy';
        });
      }
      wb.getWorksheet(GUIDE_SHEET)
        ?.getColumn(2)
        .eachCell((cell) => {
          cell.alignment = { wrapText: true, vertical: 'top' };
        });
    },
  });
}
