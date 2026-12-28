import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { TableQueryDto } from '@/common/dto/table-query.dto';
import {
  DEBT_GROUP_BY,
  DEBT_PARTIES,
  type DebtGroupBy,
  type DebtParty,
} from '../helpers/debt-group.sql';

/** Tham số list công nợ garage. `page`, `pageSize`, `search`, bộ lọc cột kế thừa từ `TableQueryDto`. */
export class QueryGarageDebtDto extends TableQueryDto {
  @ApiPropertyOptional({
    description: 'Chỉ lấy khoản còn nợ (số dư > 0) hay tất cả',
    enum: ['outstanding', 'all'],
  })
  @IsOptional()
  @IsString()
  @IsIn(['outstanding', 'all'])
  scope?: 'outstanding' | 'all';

  @ApiPropertyOptional({
    description:
      'Cách gộp: vehicle (mặc định, theo biển số), customer (tài khoản KGara + mã khách), party (đối tượng: khách, bảo hiểm, NCC, hoa hồng), month (tháng của ngày tính nợ, chỉ phải thu)',
    enum: DEBT_GROUP_BY,
  })
  @IsOptional()
  @IsIn(DEBT_GROUP_BY)
  groupBy?: DebtGroupBy;
}

/** Tham số chi tiết một nhóm công nợ: `groupKey` lấy từ dòng của danh sách cùng `groupBy`. */
export class QueryDebtGroupCasesDto extends QueryGarageDebtDto {
  @ApiProperty({ description: 'Khóa nhóm (groupKey) của dòng danh sách' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  groupKey!: string;
}

/** Tham số phiếu thu/chi của một nhóm và một bên (popup ô tiền theo bên). */
export class QueryDebtGroupAllocationsDto extends QueryDebtGroupCasesDto {
  @ApiProperty({
    description:
      'Bên: customer, insurer (phải thu); supplier, commission (phải trả)',
    enum: DEBT_PARTIES,
  })
  @IsIn(DEBT_PARTIES)
  party!: DebtParty;
}
