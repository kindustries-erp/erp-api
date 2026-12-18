import { IsIn, IsOptional, IsString, IsUUID } from 'class-validator';

/** Body tải lại XML hàng loạt (`POST portal/bulk-download-xml`). */
export class BulkDownloadXmlDto {
  @IsOptional() @IsString() token?: string;
  @IsOptional() @IsString() cookies?: string;
  @IsIn(['IN', 'OUT']) direction: 'IN' | 'OUT';
  /** Id lượt do client tạo (uuid) để lọc SSE. */
  @IsOptional() @IsUUID() runId?: string;
}
