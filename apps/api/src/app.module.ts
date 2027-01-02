import { instrumentProviders } from './common/instrument';
import { Module, OnModuleInit } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { ScheduleModule } from '@nestjs/schedule';
import { join } from 'path';
import { AiService } from './ai/ai.service';
import { AiServiceImpl } from './ai/ai.service.impl';
import { LlmAuditService } from './ai/llm-audit.service';
import { LlmAuditServiceImpl } from './ai/llm-audit.service.impl';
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
import { DirectoryServiceImpl } from './core/directory.service.impl';
import { EventsService } from './core/events.service';
import { GroupService } from './core/group.service';
import { GroupServiceImpl } from './core/group.service.impl';
import { LedgerService } from './core/ledger.service';
import { LedgerServiceImpl } from './core/ledger.service.impl';
import { MediaService } from './core/media.service';
import { MediaServiceImpl } from './core/media.service.impl';
import { MessagingService } from './core/messaging.service';
import { MessagingServiceImpl } from './core/messaging.service.impl';
import { TraceService } from './core/trace.service';
import { TraceServiceImpl } from './core/trace.service.impl';
import { DevController } from './dev/dev.controller';
import { DevService } from './dev/dev.service';
import { DevServiceImpl } from './dev/dev.service.impl';
import { AdminFlow } from './flows/admin.flow';
import { MenuFlow } from './flows/menu.flow';
import { ExpenseFlow } from './flows/expense.flow';
import { GuardService } from './flows/guard.service';
import { GuardServiceImpl } from './flows/guard.service.impl';
import { IndentFlow } from './flows/indent.flow';
import { KhataFlow } from './flows/khata.flow';
import { KhataService } from './flows/khata.service';
import { KhataServiceImpl } from './flows/khata.service.impl';
import { LabourFlow } from './flows/labour.flow';
import { LabourService } from './flows/labour.service';
import { LabourServiceImpl } from './flows/labour.service.impl';
import { SignupService } from './flows/signup.service';
import { SignupServiceImpl } from './flows/signup.service.impl';
import { RaBillFlow } from './flows/ra-bill.flow';
import { BudgetFlow } from './flows/budget.flow';
import { BudgetService } from './flows/budget.service';
import { BudgetServiceImpl } from './flows/budget.service.impl';
import { OnboardingService } from './flows/onboarding.service';
import { OnboardingServiceImpl } from './flows/onboarding.service.impl';
import { WagesFlow } from './flows/wages.flow';
import { WagesService } from './flows/wages.service';
import { WagesServiceImpl } from './flows/wages.service.impl';
import { SiteOpsFlow } from './flows/site-ops.flow';
import { LanguageFlow } from './flows/language.flow';
import { ConsentFlow } from './flows/consent.flow';
import { SupportFlow } from './flows/support.flow';
import { StockFlow } from './flows/stock.flow';
import { StockService } from './flows/stock.service';
import { StockServiceImpl } from './flows/stock.service.impl';
import { TradeFlow } from './flows/trade.flow';
import { DashboardService } from './dashboard/dashboard.service';
import { DashboardServiceImpl } from './dashboard/dashboard.service.impl';
import { DashboardController } from './dashboard/dashboard.controller';
import { MaterialFlow } from './flows/material.flow';
import { ProgressFlow } from './flows/progress.flow';
import { QueryFlow } from './flows/query.flow';
import { ReportFlow } from './flows/report.flow';
import { ReportService } from './flows/report.service';
import { ReportServiceImpl } from './flows/report.service.impl';
import { RouterService } from './flows/router.service';
import { RouterServiceImpl } from './flows/router.service.impl';
import { CrossFlowRoutes } from './flows/cross-flow.routes';
import { FLOW_HANDLERS, FlowHandler, FlowRegistry } from './flows/flow-registry';
import { SchedulerService } from './flows/scheduler.service';
import { SchedulerServiceImpl } from './flows/scheduler.service.impl';
import { SiteResolver } from './flows/site.resolver';
import { SiteResolverImpl } from './flows/site.resolver.impl';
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
import { DiagnosticsController } from './platform/diagnostics.controller';
import { DiagnosticsService } from './platform/diagnostics.service';
import { DiagnosticsServiceImpl } from './platform/diagnostics.service.impl';
import { ErasureController } from './platform/erasure.controller';
import { ErasureService } from './platform/erasure.service';
import { ErasureServiceImpl } from './platform/erasure.service.impl';
import { PlatformService } from './platform/platform.service';
import { PlatformServiceImpl } from './platform/platform.service.impl';
import { PortalReportService } from './dashboard/portal-report.service';
import { PortalLedgerService } from './dashboard/portal-ledger.service';
import { PortalLedgerServiceImpl } from './dashboard/portal-ledger.service.impl';
import { PortalReportServiceImpl } from './dashboard/portal-report.service.impl';
import { PortalService } from './dashboard/portal.service';
import { PortalServiceImpl } from './dashboard/portal.service.impl';
import { BillingService } from './billing/billing.service';
import { BillingServiceImpl } from './billing/billing.service.impl';
import { BillingAdminService } from './billing/billing-admin.service';
import { BillingAdminServiceImpl } from './billing/billing-admin.service.impl';
import { InvoiceService } from './billing/invoice.service';
import { SharingService } from './core/sharing.service';
import { SharingServiceImpl } from './core/sharing.service.impl';
import { SharingController } from './core/sharing.controller';
import { InvoiceServiceImpl } from './billing/invoice.service.impl';
import { BillingWebhookService } from './billing/billing-webhook.service';
import { BillingWebhookServiceImpl } from './billing/billing-webhook.service.impl';
import { RazorpayGateway } from './billing/razorpay.gateway';
import { RazorpayGatewayImpl } from './billing/razorpay.gateway.impl';
import { BillingController } from './billing/billing.controller';
import { BillingAdminController } from './billing/billing-admin.controller';
import { BillingWebhookController } from './billing/billing-webhook.controller';
import { BillingFlow } from './flows/billing.flow';

const ROOT = findRepoRoot();

/**
 * Every feature that answers chat messages. Each declares its intents, buttons and replies
 * in routes() (flows/flow-registry.ts); add a new flow here and the router picks it up.
 */
const FLOW_HANDLER_CLASSES = [
  MenuFlow,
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
  StockFlow,
  LanguageFlow,
  ConsentFlow,
  SupportFlow,
  BillingFlow,
  CrossFlowRoutes,
];

/** Every service and flow; their async methods log a COMPLETED line with the time taken. */
const SERVICES = [
  { provide: LeadsService, useClass: LeadsServiceImpl },
  { provide: DevService, useClass: DevServiceImpl },
  { provide: PublicService, useClass: PublicServiceImpl },
  { provide: PlatformService, useClass: PlatformServiceImpl },
  { provide: DiagnosticsService, useClass: DiagnosticsServiceImpl },
  { provide: ErasureService, useClass: ErasureServiceImpl },
  { provide: PortalService, useClass: PortalServiceImpl },
  { provide: PortalReportService, useClass: PortalReportServiceImpl },
  { provide: PortalLedgerService, useClass: PortalLedgerServiceImpl },
  { provide: AuthService, useClass: AuthServiceImpl },
  { provide: RazorpayGateway, useClass: RazorpayGatewayImpl },
  { provide: BillingService, useClass: BillingServiceImpl },
  { provide: BillingAdminService, useClass: BillingAdminServiceImpl },
  { provide: InvoiceService, useClass: InvoiceServiceImpl },
  { provide: SharingService, useClass: SharingServiceImpl },
  { provide: BillingWebhookService, useClass: BillingWebhookServiceImpl },
  EventsService,
  { provide: MediaService, useClass: MediaServiceImpl },
  { provide: MessagingService, useClass: MessagingServiceImpl },
  { provide: TraceService, useClass: TraceServiceImpl },
  { provide: DirectoryService, useClass: DirectoryServiceImpl },
  { provide: GroupService, useClass: GroupServiceImpl },
  { provide: LedgerService, useClass: LedgerServiceImpl },
  { provide: BudgetService, useClass: BudgetServiceImpl },
  { provide: OnboardingService, useClass: OnboardingServiceImpl },
  { provide: WagesService, useClass: WagesServiceImpl },
  { provide: LlmAuditService, useClass: LlmAuditServiceImpl },
  { provide: LlmUsageService, useClass: LlmUsageServiceImpl },
  { provide: AiService, useClass: AiServiceImpl },
  WebChannelAdapter,
  { provide: WebChatService, useClass: WebChatServiceImpl },
  WhatsAppAdapter,
  { provide: WhatsAppWebhookService, useClass: WhatsAppWebhookServiceImpl },
  { provide: SiteResolver, useClass: SiteResolverImpl },
  { provide: DashboardService, useClass: DashboardServiceImpl },
  { provide: ReportService, useClass: ReportServiceImpl },
  ...FLOW_HANDLER_CLASSES,
  { provide: GuardService, useClass: GuardServiceImpl },
  { provide: KhataService, useClass: KhataServiceImpl },
  { provide: LabourService, useClass: LabourServiceImpl },
  { provide: SignupService, useClass: SignupServiceImpl },
  { provide: StockService, useClass: StockServiceImpl },
  { provide: FLOW_HANDLERS, useFactory: (...flows: FlowHandler[]) => flows, inject: [...FLOW_HANDLER_CLASSES, GuardService] },
  FlowRegistry,
  { provide: RouterService, useClass: RouterServiceImpl },
  { provide: SchedulerService, useClass: SchedulerServiceImpl },
];
// Repositories stay quiet (the services above already time them); the trace and AI audit log themselves.
// The services behind HTTP endpoints also log START with their inputs.
instrumentProviders(
  SERVICES,
  [TraceServiceImpl, LlmAuditServiceImpl, LlmUsageServiceImpl],
  [
    AuthServiceImpl,
    DashboardServiceImpl,
    PlatformServiceImpl,
    DiagnosticsServiceImpl,
    ErasureServiceImpl,
    PortalServiceImpl,
    PortalReportServiceImpl,
    PortalLedgerServiceImpl,
    LeadsServiceImpl,
    PublicServiceImpl,
    WebChatServiceImpl,
    BillingAdminServiceImpl,
  ],
);

const CONTROLLERS = [
  AuthController,
  WebChannelController,
  WhatsAppController,
  DevController,
  PublicController,
  DashboardController,
  LeadsController,
  PlatformController,
  DiagnosticsController,
  ErasureController,
  BillingController,
  BillingAdminController,
  BillingWebhookController,
  SharingController,
];
// Every endpoint: START with its inputs, COMPLETED or FAILED with the time taken.
instrumentProviders(CONTROLLERS, [], CONTROLLERS);

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: [join(ROOT, '.env')] }),
    MongooseModule.forRootAsync({ useFactory: () => ({ uri: config.mongoUri }) }),
    MongooseModule.forFeature(MODELS),
    ScheduleModule.forRoot(),
    // Single process: the built Angular app is served by Nest; /api stays with the controllers.
  ],
  controllers: CONTROLLERS,
  providers: [...REPOSITORIES, ...SERVICES],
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
