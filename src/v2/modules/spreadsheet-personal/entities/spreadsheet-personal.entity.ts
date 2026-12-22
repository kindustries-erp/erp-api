import { Column, Entity, Index } from 'typeorm';

import { BaseSpreadsheetEntity } from '@/v2/core/engines/spreadsheet';

@Entity({ name: 'spreadsheet_personal' })
export class SpreadsheetPersonalEntity extends BaseSpreadsheetEntity {
  @Index('IDX_spreadsheet_personal_created_by')
  @Column({ type: 'uuid', name: 'created_by' })
  createdBy: string;
}
