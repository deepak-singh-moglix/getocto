import { Module, OnModuleInit } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { ScheduleModule } from '@nestjs/schedule';
import { join } from 'path';
import { AiService } from './ai/ai.service';
import { LlmAuditService } from './ai/llm-audit.service';
import { LlmUsageService } from './ai/llm-usage.service';
import { LlmUsageServiceImpl } from './ai/llm-usage.service.impl';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { AuthServiceImpl } from './auth/auth.service.impl';
import { WebChannelAdapter } from './channels/web/web.adapter';
import { WebChannelController } from './channels/web/web.controller';
import { WebChatService } from './channels/web/web-chat.service';
import { WebChatServiceImpl } from './channels/web/web-chat.service.impl';
import { WhatsAppAdapter } from './channels/whatsapp/whatsapp.adapter';
import { WhatsAppController } from './channels/whatsapp/whatsapp.controller';
import { WhatsAppWebhookService } from './channels/whatsapp/whatsapp-webhook.service';
import { WhatsAppWebhookServiceImpl } from './channels/whatsapp/whatsapp-webhook.service.impl';
import { findRepoRoot } from './common/util';
import { config } from './config';
import { DirectoryService } from './core/directory.service';
import { EventsService } from './core/events.service';
import { GroupService } from './core/group.service';
import { LedgerService } from './core/ledger.service';
import { MediaService } from './core/media.service';
import { MessagingService } from './core/messaging.service';
import { DevController } from './dev/dev.controller';
import { DevService } from './dev/dev.service';
import { DevServiceImpl } from './dev/dev.service.impl';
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
import { DashboardServiceImpl } from './dashboard/dashboard.service.impl';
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
import { REPOSITORIES } from './repositories';
import { PublicController } from './public/public.controller';
import { PublicService } from './public/public.service';
import { PublicServiceImpl } from './public/public.service.impl';
import { LeadsController } from './leads/leads.controller';
import { LeadsService } from './leads/leads.service';
import { LeadsServiceImpl } from './leads/leads.service.impl';
import { PlatformController } from './platform/platform.controller';
import { PlatformService } from './platform/platform.service';
import { PlatformServiceImpl } from './platform/platform.service.impl';
import { PortalReportService } from './dashboard/portal-report.service';
import { PortalReportServiceImpl } from './dashboard/portal-report.service.impl';
import { PortalService } from './dashboard/portal.service';
import { PortalServiceImpl } from './dashboard/portal.service.impl';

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
    ...REPOSITORIES,
    { provide: LeadsService, useClass: LeadsServiceImpl },
    { provide: DevService, useClass: DevServiceImpl },
    { provide: PublicService, useClass: PublicServiceImpl },
    { provide: PlatformService, useClass: PlatformServiceImpl },
    { provide: PortalService, useClass: PortalServiceImpl },
    { provide: PortalReportService, useClass: PortalReportServiceImpl },
    { provide: AuthService, useClass: AuthServiceImpl },
    EventsService,
    MediaService,
    MessagingService,
    DirectoryService,
    GroupService,
    LedgerService,
    BudgetService,
    WagesService,
    LlmAuditService,
    { provide: LlmUsageService, useClass: LlmUsageServiceImpl },
    AiService,
    WebChannelAdapter,
    { provide: WebChatService, useClass: WebChatServiceImpl },
    WhatsAppAdapter,
    { provide: WhatsAppWebhookService, useClass: WhatsAppWebhookServiceImpl },
    SiteResolver,
    { provide: DashboardService, useClass: DashboardServiceImpl },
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
