import { IntersectionType } from '@nestjs/swagger';

import { FlowCommandDto } from '@/v2/core/flows/base';

import { CreateGarageGoodsReceiptDto } from './create-garage-goods-receipt.dto';
import { UpdateGarageGoodsReceiptDto } from './update-garage-goods-receipt.dto';

/** Tạo phiếu rồi ghi sổ: nội dung phiếu kèm `dryRun`, `note` của lệnh. */
export class CreateAndPostGarageGoodsReceiptDto extends IntersectionType(
  CreateGarageGoodsReceiptDto,
  FlowCommandDto,
) {}

/** Sửa phiếu nháp rồi ghi sổ: phần sửa kèm `dryRun`, `note` của lệnh. */
export class UpdateAndPostGarageGoodsReceiptDto extends IntersectionType(
  UpdateGarageGoodsReceiptDto,
  FlowCommandDto,
) {}
