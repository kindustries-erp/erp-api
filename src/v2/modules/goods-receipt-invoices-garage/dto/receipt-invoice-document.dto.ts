import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const MAX_LINES = 100;

export class QueryReceiptInvoicesDto {
  @ApiPropertyOptional({ description: 'Tìm theo số hóa đơn' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class MatchReceiptInvoiceItemDto {
  @ApiProperty({ description: 'Dòng phiếu nhập' })
  @IsUUID()
  receiptLineId: string;

  @ApiProperty({ description: 'Dòng hóa đơn (`finance_invoice_items.id`)' })
  @IsUUID()
  invoiceItemId: string;

  @ApiProperty({
    description: 'Số lượng khớp thêm, cộng vào số hai dòng đã khớp trước đó',
  })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  qty: number;
}

export class MatchReceiptInvoiceDto {
  @ApiProperty({ type: [MatchReceiptInvoiceItemDto], maxItems: MAX_LINES })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => MatchReceiptInvoiceItemDto)
  items: MatchReceiptInvoiceItemDto[];
}

export class ReceiptInvoiceOptionDto {
  @ApiProperty() invoiceId: string;
  @ApiProperty() invoiceNo: string;
  @ApiProperty({ example: '2026-12-25' }) invoiceDate: string;
  @ApiPropertyOptional({ nullable: true, type: String }) supplierName:
    | string
    | null;
  @ApiProperty({ description: 'Tiền hàng trước thuế' }) amount: number;
  @ApiProperty({ description: 'Số món của phiếu xếp được với hóa đơn' })
  matchedLines: number;
  @ApiProperty({ description: 'Hóa đơn đã gắn vào đơn mua của phiếu' })
  linkedToOrder: boolean;
  @ApiProperty({ description: 'Hóa đơn hợp nhất, đứng đầu danh sách' })
  recommended: boolean;
}

export class ReceiptInvoiceOptionsDto {
  @ApiProperty({ description: 'Số món của phiếu còn chờ hóa đơn' })
  openLines: number;
  @ApiProperty({ description: 'Giá trị phần còn chờ hóa đơn' })
  openAmount: number;
  @ApiPropertyOptional({ nullable: true, type: String }) supplierName:
    | string
    | null;
  @ApiProperty({ type: [ReceiptInvoiceOptionDto] })
  items: ReceiptInvoiceOptionDto[];
}

export class ProposalLineDto {
  @ApiProperty() receiptLineId: string;
  @ApiProperty() itemCode: string;
  @ApiProperty() itemName: string;
  @ApiPropertyOptional({ nullable: true, type: String }) unit: string | null;
  @ApiProperty({ description: 'Số còn chờ hóa đơn' }) openQty: number;
  @ApiProperty() unitCost: number;
  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Dòng hóa đơn xếp sẵn; null là kế toán tự chọn',
  })
  invoiceItemId: string | null;
  @ApiProperty({ description: 'Số lượng khớp xếp sẵn' }) qty: number;
  @ApiPropertyOptional({
    nullable: true,
    enum: ['CODE', 'LEARNED', 'NAME', 'QTY_PRICE'],
    description: 'Vì sao xếp: cùng mã, tên đã học, trùng tên, trùng số và giá',
  })
  reason: string | null;
}

export class ProposalInvoiceLineDto {
  @ApiProperty() invoiceItemId: string;
  @ApiPropertyOptional({ nullable: true, type: String }) name: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) unit: string | null;
  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Mã hàng đã gắn; null là khớp xong sẽ gắn mã và nhớ tên',
  })
  itemCode: string | null;
  @ApiProperty({ description: 'Số còn khớp được' }) openQty: number;
  @ApiProperty({ description: 'Đơn giá trước thuế' }) unitPrice: number;
}

export class ReceiptInvoiceProposalDto {
  @ApiProperty() invoiceId: string;
  @ApiProperty() invoiceNo: string;
  @ApiProperty({ example: '2026-12-25' }) invoiceDate: string;
  @ApiPropertyOptional({ nullable: true, type: String }) supplierName:
    | string
    | null;
  @ApiProperty({ type: [ProposalLineDto] }) lines: ProposalLineDto[];
  @ApiProperty({ type: [ProposalInvoiceLineDto] })
  invoiceLines: ProposalInvoiceLineDto[];
}
