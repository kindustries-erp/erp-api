import { PartialType } from '@nestjs/swagger';

import { CreateOperatingExpenseGarageDto } from './create-operating-expense-garage.dto';

export class UpdateOperatingExpenseGarageDto extends PartialType(
  CreateOperatingExpenseGarageDto,
) {}
