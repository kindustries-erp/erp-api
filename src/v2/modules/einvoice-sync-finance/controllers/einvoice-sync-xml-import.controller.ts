import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
  Request,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { RequireAnyPermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import { EinvoiceXmlImportService } from '../services/einvoice-xml-import.service';
import {
  EINVOICE_SYNC_ROUTE,
  type EinvoiceSyncRequest,
} from './einvoice-sync.route';

export const XML_IMPORT_MAX_FILES = 200;
export const XML_IMPORT_MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_EXT = ['.xml', '.pdf', '.zip'];
const ALLOWED_MIME = [
  'application/xml',
  'text/xml',
  'application/pdf',
  'application/zip',
  'application/x-zip-compressed',
];
const DIRECTIONS = { IN: 'IN', OUT: 'OUT' } as const;

/** Chỉ nhận XML, PDF, ZIP. Giới hạn giải nén ZIP nằm ở `xml-import-files.helper`. */
export function xmlImportFileFilter(
  _req: unknown,
  file: { originalname: string; mimetype: string },
  cb: (err: Error | null, accept: boolean) => void,
): void {
  const name = file.originalname.toLowerCase();
  if (
    ALLOWED_EXT.some((ext) => name.endsWith(ext)) ||
    ALLOWED_MIME.includes(file.mimetype)
  ) {
    cb(null, true);
    return;
  }
  cb(
    new BadRequestException(
      `File "${file.originalname}" không được hỗ trợ (chỉ nhận .xml, .pdf, .zip)`,
    ),
    false,
  );
}

/** Nhập hóa đơn từ tệp XML, PDF, ZIP cho một chiều; tiến trình theo `runId` qua runs/stream. */
@ApiTags('einvoice-sync-finance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller(EINVOICE_SYNC_ROUTE)
export class EinvoiceSyncXmlImportController {
  constructor(private readonly xmlImport: EinvoiceXmlImportService) {}

  @RequireAnyPermissions(
    { resource: ErpResource.INVOICES, action: ErpAction.UPDATE },
    { resource: ErpResource.INVOICES, action: ErpAction.CREATE },
  )
  @ApiOperation({
    summary: 'Nhập hàng loạt XML/PDF/ZIP (IN: mua vào, OUT: bán ra)',
  })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FilesInterceptor('files', XML_IMPORT_MAX_FILES, {
      limits: { fileSize: XML_IMPORT_MAX_FILE_BYTES },
      fileFilter: xmlImportFileFilter,
    }),
  )
  @HttpCode(200)
  @Post('xml-import/:direction')
  importFiles(
    @Param('direction', new ParseEnumPipe(DIRECTIONS)) direction: 'IN' | 'OUT',
    @UploadedFiles() files: Express.Multer.File[],
    @Request() req: EinvoiceSyncRequest,
    @Body('runId', new ParseUUIDPipe({ optional: true })) runId?: string,
  ) {
    if (!files?.length) throw new BadRequestException('Chưa chọn file nào');
    return this.xmlImport.importFiles(
      files.map((f) => ({
        filename: f.originalname,
        buffer: f.buffer,
        mimetype: f.mimetype,
      })),
      direction,
      { runId, userId: req.user?.sub ?? null },
    );
  }
}
