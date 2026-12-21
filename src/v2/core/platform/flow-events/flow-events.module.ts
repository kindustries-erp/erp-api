import { Global, Module } from '@nestjs/common';

import { FlowEventBus } from './services/flow-event-bus';

/** Global để bên phát và bên nghe dùng chung một bus mà không phải import nhau. Chỉ import ở AppModule. */
@Global()
@Module({ providers: [FlowEventBus], exports: [FlowEventBus] })
export class FlowEventsModule {}
