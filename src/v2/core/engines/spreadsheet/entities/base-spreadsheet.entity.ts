import { Column } from 'typeorm';
import { CoreSoftDeletableEntity } from '@/v2/core/platform/base';
import type { SpreadsheetSheetData } from '../types/spreadsheet-sheet.types';

/**
 * Lớp nền workbook bảng tính (abstract, không `@Entity`). Module cụ thể kế thừa,
 * khai báo `@Entity`, chủ sở hữu và index riêng (ví dụ `spreadsheet-personal`).
 */
export abstract class BaseSpreadsheetEntity extends CoreSoftDeletableEntity {
  @Column({ type: 'varchar', length: 255, name: 'title' })
  title: string;

  @Column({ type: 'text', name: 'description', nullable: true })
  description: string | null;

  @Column({
    type: 'varchar',
    length: 64,
    name: 'active_sheet_id',
    nullable: true,
  })
  activeSheetId: string | null;

  @Column({ type: 'jsonb', name: 'sheets', default: () => "'[]'::jsonb" })
  sheets: SpreadsheetSheetData[];
}
