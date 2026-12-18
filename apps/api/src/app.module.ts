import { Module, OnModuleInit } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { ScheduleModule } from '@nestjs/schedule';
import { join } from 'path';
import { AiService } from './ai/ai.service';
import { LlmAuditService } from './ai/llm-audit.service';
import { LlmUsageService } from './ai/llm-usage.service';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { WebChannelAdapter } from './channels/web/web.adapter';
import { WebChannelController } from './channels/web/web.controller';
import { WhatsAppAdapter } from './channels/whatsapp/whatsapp.adapter';
import { WhatsAppController } from './channels/whatsapp/whatsapp.controller';
import { findRepoRoot } from './common/util';
import { config } from './config';
import { DirectoryService } from './core/directory.service';
import { EventsService } from './core/events.service';
import { GroupService } from './core/group.service';
import { LedgerService } from './core/ledger.service';
import { MediaService } from './core/media.service';
import { MessagingService } from './core/messaging.service';
import { DevController } from './dev/dev.controller';
import { AdminFlow } from './flows/admin.flow';
import { ExpenseFlow } from './flows/expense.flow';
import { GuardService } from './flows/guard.service';
import { IndentFlow } from './flows/indent.flow';
import { KhataFlow } from './flows/khata.flow';
import { LabourFlow } from './flows/labour.flow';
import { RaBillFlow } from './flows/ra-bill.flow';
import { BudgetFlow } from './flows/budget.flow';
import { BudgetService } from './flows/budget.service';
import { WagesFlow } from './flows/wages.flow';
import { WagesService } from './flows/wages.service';
import { SiteOpsFlow } from './flows/site-ops.flow';
import { TradeFlow } from './flows/trade.flow';
import { DashboardService } from './dashboard/dashboard.service';
import { DashboardController } from './dashboard/dashboard.controller';
import { MaterialFlow } from './flows/material.flow';
import { ProgressFlow } from './flows/progress.flow';
import { QueryFlow } from './flows/query.flow';
import { ReportFlow } from './flows/report.flow';
import { ReportService } from './flows/report.service';
import { RouterService } from './flows/router.service';
import { CrossFlowRoutes } from './flows/cross-flow.routes';
import { FLOW_HANDLERS, FlowHandler, FlowRegistry } from './flows/flow-registry';
import { SchedulerService } from './flows/scheduler.service';
import { SiteResolver } from './flows/site.resolver';
import { UpiFlow } from './flows/upi.flow';
import { MODELS } from './schemas';
import { PublicController } from './public/public.controller';
import { LeadsController } from './site/leads.controller';
import { PlatformController } from './platform/platform.controller';
import { PlatformService } from './platform/platform.service';
import { PortalReportService } from './dashboard/portal-report.service';
import { PortalService } from './dashboard/portal.service';

const ROOT = findRepoRoot();

/**
 * Every feature that answers chat messages. Each declares its intents, buttons and replies
 * in routes() (flows/flow-registry.ts); add a new flow here and the router picks it up.
 */
const FLOW_HANDLER_CLASSES = [
  AdminFlow,
  ExpenseFlow,
  UpiFlow,
  MaterialFlow,
  ProgressFlow,
  ReportFlow,
  QueryFlow,
  KhataFlow,
  LabourFlow,
  IndentFlow,
  TradeFlow,
  SiteOpsFlow,
  RaBillFlow,
  BudgetFlow,
  WagesFlow,
  GuardService,
  CrossFlowRoutes,
];

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: [join(ROOT, '.env')] }),
    MongooseModule.forRootAsync({ useFactory: () => ({ uri: config.mongoUri }) }),
    MongooseModule.forFeature(MODELS),
    ScheduleModule.forRoot(),
    // Single process: the built Angular app is served by Nest; /api stays with the controllers.
  ],
  controllers: [
    AuthController,
    WebChannelController,
    WhatsAppController,
    DevController,
    PublicController,
    DashboardController,
    LeadsController,
    PlatformController,
  ],
  providers: [
    PlatformService,
    PortalService,
    PortalReportService,
    AuthService,
    EventsService,
    MediaService,
    MessagingService,
    DirectoryService,
    GroupService,
    LedgerService,
    BudgetService,
    WagesService,
    LlmAuditService,
    LlmUsageService,
    AiService,
    WebChannelAdapter,
    WhatsAppAdapter,
    SiteResolver,
    DashboardService,
    ReportService,
    ...FLOW_HANDLER_CLASSES,
    { provide: FLOW_HANDLERS, useFactory: (...flows: FlowHandler[]) => flows, inject: FLOW_HANDLER_CLASSES },
    FlowRegistry,
    RouterService,
    SchedulerService,
  ],
})
export class AppModule implements OnModuleInit {
  constructor(
    private readonly messaging: MessagingService,
    private readonly web: WebChannelAdapter,
    private readonly wa: WhatsAppAdapter,
  ) {}

  onModuleInit() {
    this.messaging.register(this.web);
    this.messaging.register(this.wa);
  }
}
