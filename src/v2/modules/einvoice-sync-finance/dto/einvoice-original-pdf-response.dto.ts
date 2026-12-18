import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class EinvoiceOriginalPdfDownloadResponseDto {
  @ApiProperty()
  invoiceId: string;

  @ApiProperty()
  invoiceNo: string;

  @ApiProperty()
  success: boolean;

  @ApiPropertyOptional({ nullable: true })
  pdfSource: string | null;

  @ApiPropertyOptional({ nullable: true })
  pdfFileKey: string | null;

  @ApiPropertyOptional({ nullable: true })
  pdfError: string | null;
}

export class EinvoiceOriginalPdfLookupHintDto {
  @ApiProperty()
  label: string;

  @ApiProperty()
  value: string;
}

export class EinvoiceOriginalPdfLookupInfoResponseDto {
  @ApiProperty()
  invoiceId: string;

  @ApiProperty()
  invoiceNo: string;

  @ApiProperty()
  providerCode: string;

  @ApiProperty()
  providerName: string;

  @ApiPropertyOptional({ nullable: true })
  msttcgp: string | null;

  @ApiPropertyOptional({ nullable: true })
  lookupCode: string | null;

  @ApiPropertyOptional({ nullable: true })
  lookupUrl: string | null;

  @ApiPropertyOptional({ nullable: true })
  pdfSource: string | null;

  @ApiPropertyOptional({ nullable: true })
  pdfFileKey: string | null;

  @ApiPropertyOptional({ nullable: true })
  pdfError: string | null;

  @ApiProperty()
  hasXml: boolean;

  @ApiProperty({ type: [EinvoiceOriginalPdfLookupHintDto] })
  hints: EinvoiceOriginalPdfLookupHintDto[];
}

export class EinvoiceOriginalPdfManualUploadResponseDto {
  @ApiProperty()
  invoiceId: string;

  @ApiProperty()
  pdfFileKey: string;

  @ApiProperty({ description: 'Luôn là manual_upload' })
  pdfSource: string;
}
