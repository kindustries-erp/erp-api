import { Module } from '@nestjs/common';

import { ZaloHttpClient } from './services/zalo-http.client';
import { ZaloOaUserClient } from './services/zalo-oa-user.client';
import { ZaloTokenService } from './services/zalo-token.service';
import { ZaloZbsClient } from './services/zalo-zbs.client';

/**
 * Tích hợp Zalo OA dùng chung: token chỉ trong env/RAM, gửi tin ZBS theo SĐT, tra user.
 * Không có controller, bảng hay token trong DB (D10). Module nghiệp vụ (vd `customer-care-garage`) import module này.
 */
@Module({
  providers: [
    ZaloHttpClient,
    ZaloTokenService,
    ZaloZbsClient,
    ZaloOaUserClient,
  ],
  exports: [ZaloTokenService, ZaloZbsClient, ZaloOaUserClient],
})
export class ZaloOaModule {}
