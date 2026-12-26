import { ApiProperty } from '@nestjs/swagger';
import type { AssetClass } from '../fixed-assets.constants';

export class AssetFlowDto {
  @ApiProperty() cost: number;
  @ApiProperty() accumulated: number;
}

export class AssetReportRowDto {
  @ApiProperty() branchId: string;
  @ApiProperty({ nullable: true }) branchName: string | null;
  @ApiProperty() assetClass: AssetClass;
  @ApiProperty() invoiceFlag: 0 | 1;
  @ApiProperty() opening: AssetFlowDto;
  @ApiProperty() increase: AssetFlowDto;
  @ApiProperty() transferIn: AssetFlowDto;
  @ApiProperty() transferOut: AssetFlowDto;
  @ApiProperty() adjust: AssetFlowDto;
  @ApiProperty() decrease: AssetFlowDto;
  @ApiProperty() charge: number;
  @ApiProperty() closing: AssetFlowDto;
}

export class LedgerCheckRowDto {
  @ApiProperty({ enum: ['211', '214', '242'] }) account: string;
  @ApiProperty() branchId: string;
  @ApiProperty({ nullable: true }) branchName: string | null;
  @ApiProperty() invoiceFlag: 0 | 1;
  @ApiProperty({ description: 'Theo sổ tài sản' }) register: number;
  @ApiProperty({ description: 'Bút toán đã ghi sổ' }) posted: number;
  @ApiProperty({ description: 'Bút toán chờ duyệt' }) pending: number;
  @ApiProperty({ description: 'Sổ tài sản trừ đã ghi sổ' })
  difference: number;
}

export class AssetExpenseRowDto {
  @ApiProperty() period: string;
  @ApiProperty() branchId: string;
  @ApiProperty({ nullable: true }) branchName: string | null;
  @ApiProperty() assetClass: AssetClass;
  @ApiProperty() amount: number;
}

export class AssetReportResponseDto {
  @ApiProperty() from: string;
  @ApiProperty() to: string;
  @ApiProperty({ type: [AssetReportRowDto] }) rows: AssetReportRowDto[];
  @ApiProperty({ type: [AssetExpenseRowDto] }) expenses: AssetExpenseRowDto[];
  @ApiProperty({ type: [LedgerCheckRowDto] }) ledger: LedgerCheckRowDto[];
}
