import {
  Injectable,
  Logger,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { SysFile } from './entities/sys-file.entity';
import { R2Service } from '../r2/r2.service';

function isS3ObjectNotFound(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as {
    Code?: string;
    name?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    err.Code === 'NoSuchKey' ||
    err.name === 'NoSuchKey' ||
    err.$metadata?.httpStatusCode === 404
  );
}

@Injectable()
export class FilesService {
  private readonly logger = new Logger(FilesService.name);

  constructor(
    @InjectRepository(SysFile)
    private readonly fileRepo: Repository<SysFile>,
    private readonly r2Service: R2Service,
  ) {}

  async upload(file: Express.Multer.File) {
    try {
      const fileId = randomUUID();
      const filenameDisk = `${fileId}-${file.originalname}`;

      // Upload to R2
      await this.r2Service.uploadBuffer(
        filenameDisk,
        file.buffer,
        file.mimetype,
      );

      // Save metadata to database
      const sysFile = this.fileRepo.create({
        id: fileId,
        filename_download: file.originalname,
        filename_disk: filenameDisk,
        type: file.mimetype,
        filesize: file.size,
      });

      await this.fileRepo.save(sysFile);

      return { id: sysFile.id };
    } catch (error) {
      this.logger.error('Lỗi khi upload file lên R2', error);
      throw new InternalServerErrorException('Không thể upload file');
    }
  }

  async getFileMeta(id: string): Promise<SysFile> {
    const file = await this.fileRepo.findOneBy({ id });
    if (!file) {
      throw new NotFoundException('File not found');
    }
    return file;
  }

  async getFileStream(id: string) {
    const file = await this.getFileMeta(id);

    try {
      const stream = await this.r2Service.downloadStream(file.filename_disk);

      return {
        stream,
        contentType: file.type,
        contentLength: file.filesize,
      };
    } catch (error) {
      if (isS3ObjectNotFound(error)) {
        this.logger.warn(
          `File ${id} (key=${file.filename_disk}) không tồn tại trên S3/R2`,
        );
        throw new NotFoundException('File not found');
      }
      this.logger.error(`Lỗi khi lấy file ${id} từ R2`, error);
      throw new InternalServerErrorException('Không thể tải file');
    }
  }
}
