import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  ACCOUNT_SOURCES,
  AMOUNT_BASES,
  POSTING_DIRECTIONS,
  POSTING_RULE_SCOPES,
  RULE_SIDES,
  type AccountSource,
  type AmountBase,
  type PostingDirection,
  type PostingScope,
  type RuleSide,
} from '@/v2/core/flows/posting';

export class PostingRuleLineDto {
  @ApiProperty({ enum: RULE_SIDES })
  @IsIn(RULE_SIDES)
  side: RuleSide;

  @ApiProperty({ enum: ACCOUNT_SOURCES })
  @IsIn(ACCOUNT_SOURCES)
  accountSource: AccountSource;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  accountId?: string | null;

  @ApiProperty({ enum: AMOUNT_BASES })
  @IsIn(AMOUNT_BASES)
  amountBase: AmountBase;
}

export class CreatePostingRuleDto {
  @ApiProperty({ enum: POSTING_RULE_SCOPES })
  @IsIn(POSTING_RULE_SCOPES)
  scope: PostingScope;

  @ApiProperty({ enum: POSTING_DIRECTIONS })
  @IsIn(POSTING_DIRECTIONS)
  direction: PostingDirection;

  @ApiProperty({ description: 'Mã phân loại; `*` là quy tắc mặc định' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  classificationCode: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiProperty({ type: [PostingRuleLineDto] })
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => PostingRuleLineDto)
  lines: PostingRuleLineDto[];
}

export class UpdatePostingRuleDto extends PartialType(CreatePostingRuleDto) {}
