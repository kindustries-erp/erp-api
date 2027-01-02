import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

/** Hai lần ghi cần so sánh; máy chủ tự xếp lần cũ trước. */
export class CompareReconciliationDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Bỏ trống: lần ghi liền trước của `toId` trong cùng phạm vi',
  })
  @IsOptional()
  @IsUUID('all')
  fromId?: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('all')
  toId: string;
}
