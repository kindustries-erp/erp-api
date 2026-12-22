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
  @ApiProperty({ description: 'Đã bật tách theo chi nhánh và hóa đơn' })
  isSplit: boolean;
  @ApiProperty({
    description: 'false: không hạch toán thẳng vào tài khoản này',
  })
  isPostable: boolean;
  @ApiProperty({
    nullable: true,
    description: 'Tài khoản gốc của tài khoản con',
  })
  baseAccountId: string | null;
  @ApiProperty({ nullable: true, description: 'Chi nhánh của tài khoản con' })
  branchId: string | null;
  @ApiProperty({
    nullable: true,
    enum: [0, 1],
    description: '1 có hóa đơn, 0 không hóa đơn; null với tài khoản thường',
  })
  invoiceFlag: number | null;
  @ApiProperty({ type: 'object', additionalProperties: true })
  extraData: Record<string, unknown>;
  @ApiProperty() createdAt: Date;
  @ApiProperty() updatedAt: Date;
}
