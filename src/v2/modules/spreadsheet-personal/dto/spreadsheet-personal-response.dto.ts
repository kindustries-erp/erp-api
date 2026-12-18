import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationMetaDto } from '@/common/dto/pagination-meta.dto';

import type { SpreadsheetSheetData } from '@/v2/core/engines/spreadsheet';

export class SpreadsheetPersonalSummaryDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  title: string;

  @ApiPropertyOptional({ nullable: true })
  description: string | null;

  @ApiPropertyOptional({ nullable: true })
  activeSheetId: string | null;

  @ApiProperty()
  sheetCount: number;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;

  @ApiProperty()
  isDeleted: boolean;
}

export class SpreadsheetPersonalResponseDto extends SpreadsheetPersonalSummaryDto {
  @ApiProperty({ type: Array })
  sheets: SpreadsheetSheetData[];

  @ApiProperty({ type: Object })
  extraData: Record<string, unknown>;
}

export class SpreadsheetPersonalListResponseDto {
  @ApiProperty({ type: [SpreadsheetPersonalSummaryDto] })
  items: SpreadsheetPersonalSummaryDto[];

  @ApiProperty({ type: PaginationMetaDto })
  pagination: PaginationMetaDto;
}
