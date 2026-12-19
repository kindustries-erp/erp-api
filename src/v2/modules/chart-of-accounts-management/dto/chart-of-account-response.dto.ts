import { ApiProperty } from '@nestjs/swagger';
import type { AccountRef } from '@/v2/core/data/chart-of-accounts';

/** Hình dạng dữ liệu trả ra API. Không trả entity trực tiếp. */
export class ChartOfAccountResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() accountCode: string;
  @ApiProperty() accountName: string;
  @ApiProperty() accountType: string;
  @ApiProperty({ nullable: true }) parentId: string | null;
  @ApiProperty({ nullable: true }) parent: AccountRef | null;
  @ApiProperty({ nullable: true }) description: string | null;
  @ApiProperty() isActive: boolean;
  @ApiProperty({ type: 'object', additionalProperties: true })
  extraData: Record<string, unknown>;
  @ApiProperty() createdAt: Date;
  @ApiProperty() updatedAt: Date;
}
