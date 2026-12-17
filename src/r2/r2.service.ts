import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  GetObjectCommand,
  PutObjectCommand as PutObjectCmd,
} from '@aws-sdk/client-s3';

interface S3EndpointConfig {
  get(propertyPath: string): string | undefined;
  getOrThrow(propertyPath: string): string;
}

export function resolveS3Endpoint(
  config: S3EndpointConfig,
): string | undefined {
  const endpoint = config.get('R2_ENDPOINT');
  if (endpoint) return endpoint;

  const accountId = config.get('R2_ACCOUNT_ID');
  if (!accountId) return undefined;
  return `https://${accountId}.r2.cloudflarestorage.com`;
}

@Injectable()
export class R2Service {
  private readonly logger = new Logger(R2Service.name);
  private readonly client?: S3Client;
  private readonly bucket?: string;

  constructor(private readonly config: ConfigService) {
    const bucket = this.config.get<string>('R2_BUCKET_NAME');
    const endpoint = resolveS3Endpoint(this.config);
    const region = this.config.get<string>('R2_REGION') || 'auto';
    const accessKeyId = this.config.get<string>('R2_ACCESS_KEY_ID');
    const secretAccessKey = this.config.get<string>('R2_SECRET_ACCESS_KEY');

    if (!bucket || !endpoint || !accessKeyId || !secretAccessKey) {
      this.logger.warn(
        'R2 configuration is incomplete. R2 integration will be disabled.',
      );
      return;
    }

    this.bucket = bucket;
    this.client = new S3Client({
      region,
      endpoint,
      forcePathStyle: Boolean(this.config.get('R2_ENDPOINT')),
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    });
  }

  private ensureConfigured() {
    if (!this.client || !this.bucket) {
      throw new Error('R2 is not configured on this environment.');
    }
  }

  /**
   * Upload buffer lên R2
   */
  async uploadBuffer(
    key: string,
    buffer: Buffer,
    contentType: string,
  ): Promise<void> {
    this.ensureConfigured();
    await this.client!.send(
      new PutObjectCommand({
        Bucket: this.bucket!,
        Key: key,
        Body: buffer,
        ContentType: contentType,
      }),
    );
    this.logger.log(`R2 uploaded: ${key}`);
  }

  /**
   * Download buffer từ R2
   */
  async downloadBuffer(key: string): Promise<Buffer> {
    this.ensureConfigured();
    const s3Obj = await this.client!.send(
      new GetObjectCommand({
        Bucket: this.bucket!,
        Key: key,
      }),
    );
    if (!s3Obj.Body) throw new Error('Empty body');
    const arrayBuffer = await s3Obj.Body.transformToByteArray();
    return Buffer.from(arrayBuffer);
  }

  /**
   * Download stream từ R2
   */
  async downloadStream(key: string): Promise<NodeJS.ReadableStream> {
    this.ensureConfigured();
    const s3Obj = await this.client!.send(
      new GetObjectCommand({
        Bucket: this.bucket!,
        Key: key,
      }),
    );
    if (!s3Obj.Body) throw new Error('Empty body');
    return s3Obj.Body as NodeJS.ReadableStream;
  }

  /**
   * Tạo pre-signed URL để download (GET) — mặc định 1 giờ
   */
  async getPresignedDownloadUrl(
    key: string,
    expiresInSeconds = 3600,
    filename?: string,
    inline = false,
  ): Promise<string> {
    this.ensureConfigured();
    const input: any = { Bucket: this.bucket!, Key: key };
    if (filename) {
      input.ResponseContentDisposition = `${inline ? 'inline' : 'attachment'}; filename="${filename}"`;
    } else if (inline) {
      input.ResponseContentDisposition = 'inline';
    }
    const cmd = new GetObjectCommand(input);
    return getSignedUrl(this.client!, cmd, { expiresIn: expiresInSeconds });
  }

  /**
   * Tạo pre-signed URL để upload trực tiếp từ browser (PUT) — mặc định 15 phút
   */
  async getPresignedUploadUrl(
    key: string,
    contentType: string,
    expiresInSeconds = 900,
  ): Promise<string> {
    this.ensureConfigured();
    const cmd = new PutObjectCmd({
      Bucket: this.bucket!,
      Key: key,
      ContentType: contentType,
    });
    return getSignedUrl(this.client!, cmd, { expiresIn: expiresInSeconds });
  }

  /**
   * Xóa object trên R2
   */
  async deleteObject(key: string): Promise<void> {
    this.ensureConfigured();
    await this.client!.send(
      new DeleteObjectCommand({ Bucket: this.bucket!, Key: key }),
    );
    this.logger.log(`R2 deleted: ${key}`);
  }
}
