import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import type {
  EinvoiceDraftCreateResponse,
  EinvoiceDraftResponse,
  EinvoiceDraftsResponse,
  SinvoicePdfFile,
} from '@/v2/core/engines/sinvoice';
import { EinvoiceBuyerRole } from '../entities/case-einvoice.enums';

export class CaseEinvoiceDraftRoleDto {
  @ApiProperty({ enum: EinvoiceBuyerRole })
  @IsEnum(EinvoiceBuyerRole)
  buyerRole: EinvoiceBuyerRole;
}

export type CaseEinvoiceDraftResponse =
  EinvoiceDraftResponse<EinvoiceBuyerRole>;
export type CaseEinvoiceDraftsResponse =
  EinvoiceDraftsResponse<EinvoiceBuyerRole>;
export type CaseEinvoiceDraftCreateResponse =
  EinvoiceDraftCreateResponse<EinvoiceBuyerRole>;
export type CaseEinvoicePdfResponse = SinvoicePdfFile;
