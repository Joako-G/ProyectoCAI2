import cors from 'cors';
import express from 'express';
import { apiNotFound, errorHandler } from './middlewares/error-handler.js';
import { createWebApp } from './middlewares/web-app.js';
import { requireCapability, requireCapabilityByMethod } from './middlewares/require-role.js';
import { createAccessRouter } from './modules/access/access.routes.js';
import type { EntriesService } from './modules/access/access.entries.js';
import type { AccessService } from './modules/access/access.service.js';
import type { GreetingBus } from './modules/access/greeting.bus.js';
import type { PublicCheckLimiter } from './modules/access/public-check-limiter.js';
import { createAuditRouter } from './modules/audit/audit.routes.js';
import { discardAudit, type AuditService } from './modules/audit/audit.service.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { authenticate, createSessionMiddleware, type SessionStore } from './modules/auth/auth.session.js';
import { createBackupRouter } from './modules/backup/backup.routes.js';
import type { BackupService } from './modules/backup/backup.service.js';
import { createCampChargeDeliveryService } from './modules/camp/camp-charge.delivery.js';
import { createCampChargeReceiptService } from './modules/camp/camp-charge.receipt.js';
import { createCampChargeRouter } from './modules/camp/camp-charge.routes.js';
import type { CampChargeService } from './modules/camp/camp-charge.service.js';
import { createCampEnrollmentRouter } from './modules/camp/camp-enrollment.routes.js';
import type { CampEnrollmentService } from './modules/camp/camp-enrollment.service.js';
import { createCampMedicalPurgeRouter } from './modules/camp/camp-medical.routes.js';
import type { CampMedicalService } from './modules/camp/camp-medical.service.js';
import { createCampSeasonRouter } from './modules/camp/camp-season.routes.js';
import type { CampSeasonService } from './modules/camp/camp-season.service.js';
import { createCashCountRouter } from './modules/cashcount/cashcount.routes.js';
import type { CashCountService } from './modules/cashcount/cashcount.service.js';
import { createExpenseRouter } from './modules/expenses/expense.routes.js';
import type { ExpenseService } from './modules/expenses/expense.service.js';
import { createFaceEnrollmentRouter } from './modules/faces/face-enrollment.routes.js';
import type { FaceEnrollmentService } from './modules/faces/face-enrollment.service.js';
import { createFaceRouter, createFacesUnavailableRouter } from './modules/faces/face.routes.js';
import type { FaceService } from './modules/faces/face.service.js';
import { createDisciplinesRouter } from './modules/disciplines/discipline.routes.js';
import type { DisciplineService } from './modules/disciplines/discipline.service.js';
import { createMemberSummaryRouter } from './modules/members/member-summary.routes.js';
import type { MemberSummaryService } from './modules/members/member-summary.service.js';
import { createDisciplineStaffing } from './modules/disciplines/discipline.staffing.js';
import { createMembersRouter } from './modules/members/member.routes.js';
import type { MemberService } from './modules/members/member.service.js';
import { createMemberCategoriesRouter } from './modules/members/age-category.routes.js';
import type { AgeCategoryService } from './modules/members/age-category.service.js';
import { createMembershipsRouter } from './modules/memberships/membership.routes.js';
import type { MembershipService } from './modules/memberships/membership.service.js';
import { createNoticeRouter } from './modules/notices/notice.routes.js';
import { createWaMeSender } from './modules/notices/notice.sender.js';
import type { NoticeService } from './modules/notices/notice.service.js';
import { createStandingRouter, type StandingApi } from './modules/standings/standing.routes.js';
import { createEnrollmentRouter } from './modules/enrollment/enrollment.routes.js';
import { createPaymentRouter } from './modules/payments/payment.routes.js';
import { createTrialClassReceiptService } from './modules/trialclasses/trial-class.receipt.js';
import { createTrialClassRouter } from './modules/trialclasses/trial-class.routes.js';
import type { TrialClassService } from './modules/trialclasses/trial-class.service.js';
import { createRentalReceiptService } from './modules/rentals/rental.receipt.js';
import { createRentalRouter } from './modules/rentals/rental.routes.js';
import type { RentalService } from './modules/rentals/rental.service.js';
import { createPricingConfigRouter } from './modules/payments/pricing-config.routes.js';
import type { EnrollmentService } from './modules/enrollment/enrollment.service.js';
import type { PaymentService } from './modules/payments/payment.service.js';
import type { ReceiptPdfService } from './modules/payments/receipt.service.js';
import type { PricingConfigService } from './modules/payments/pricing-config.service.js';
import { createHistoryRouter } from './modules/history/history.routes.js';
import type { HistoryService } from './modules/history/history.service.js';
import { createReportRouter } from './modules/reports/report.routes.js';
import type { ReportService } from './modules/reports/report.service.js';
import { createPadronRouter } from './modules/padron/padron.routes.js';
import type { PadronService } from './modules/padron/padron.service.js';
import { createScholarshipRouter } from './modules/scholarships/scholarship.routes.js';
import type { ScholarshipService } from './modules/scholarships/scholarship.service.js';
import { createRosterRouter } from './modules/roster/roster.routes.js';
import type { RosterService } from './modules/roster/roster.service.js';
import type { UserRepository } from './modules/users/user.repository.js';
import { createUsersRouter } from './modules/users/user.routes.js';
import { createUserService } from './modules/users/user.service.js';

export interface AppDependencies {
  memberService?: MemberService;
  // The stat cards' counts; mounted ahead of the members router so GET /api/members/summary never reaches GET /:id.
  memberSummaryService?: MemberSummaryService;
  // The member categories the secretaries manage (migration 209). Read with config:read like the prices, since both
  // tabs of the Configuración section share it; writing is config:manage.
  memberCategoryService?: AgeCategoryService;
  // Optional so apps that only exercise members (tests) can omit the catalog.
  disciplineService?: DisciplineService;
  membershipService?: MembershipService;
  pricingConfigService?: PricingConfigService;
  paymentService?: PaymentService;
  enrollmentService?: EnrollmentService;
  // The kinds of scholarship and the ones granted, served under /api/scholarships.
  scholarshipService?: ScholarshipService;
  // Trial classes charged by DNI, served under /api/payments/trial-classes.
  trialClassService?: TrialClassService;
  // Rentals of club spaces (RF-16), served under /api/rentals.
  rentalService?: RentalService;
  // The summer camp season and its tariffs, served under /api/camp.
  campSeasonService?: CampSeasonService;
  // Summer camp enrollments and their medical records, served together under /api/camp/enrollments.
  campEnrollmentService?: CampEnrollmentService;
  campMedicalService?: CampMedicalService;
  // Summer camp charges and their receipts, served under /api/camp/charges.
  campChargeService?: CampChargeService;
  // The receipt PDF download; the route is mounted only when it is present.
  receiptPdfService?: Pick<ReceiptPdfService, 'render'>;
  reportService?: Pick<ReportService, 'revenue' | 'disciplineSettlement' | 'disciplineIncome'>;
  // The club's imported income workbook (RF-28), read-only, served under /api/history.
  historyService?: Pick<HistoryService, 'months' | 'month' | 'search'>;
  cashCountService?: CashCountService;
  expenseService?: ExpenseService;
  rosterService?: RosterService;
  // The member register for the club vote, served under /api/padron.
  padronService?: Pick<PadronService, 'list'>;
  noticeService?: Pick<NoticeService, 'debtNotices' | 'dueSoonNotices' | 'welcomeNotice' | 'sendWelcomeEmail'>;
  // RF-26: the stored standings. Reading needs notices:read, the refresh standings:refresh.
  standingService?: StandingApi;
  accessService?: Pick<AccessService, 'check'>;
  // Set when there is a database: without it GET /api/access/entries answers 503 entries_unavailable.
  accessEntries?: Pick<EntriesService, 'list'>;
  // Present: GET /api/access/display-events streams the public display's greetings. It needs no database.
  greetings?: Pick<GreetingBus, 'subscribe'> & Partial<Pick<GreetingBus, 'subscribeEnrollment' | 'subscribeCheck' | 'publishCheck'>>;
  // Test hook: how often an idle display stream sends a heartbeat comment.
  displayHeartbeatMs?: number;
  // Limits the DNI checks that come from the public screen; defaults to 5 unknown DNIs, then a 60 s lock. Tests inject a fake clock.
  publicCheckLimiter?: PublicCheckLimiter;
  faceService?: FaceService;
  // Present with the face service: the enrollment sessions that guide a face capture on the public screen.
  faceEnrollment?: FaceEnrollmentService;
  // Set when there is no database: the face routes then answer 503 faces_unavailable instead of 404.
  facesUnavailable?: boolean;
  auditService?: AuditService;
  backupService?: Pick<BackupService, 'status' | 'run'>;
  // The accounts. The process shares one repository with the audit log, which reads actor names from it.
  userRepository: UserRepository;
  // The login sessions; they outlive a restart of the server.
  sessions: SessionStore;
  // Origin allowed to send credentialed requests; defaults to FRONTEND_ORIGIN, then the Vite dev server. `false`: no cross-origin access at all (club mode).
  frontendOrigin?: string | false;
  // The built screens (club mode). When set, the app serves them after every API route; without it nothing is served.
  webDir?: string;
  // Mark the session cookie `Secure`: only for an installation behind HTTPS. Off by default, so it signs in over plain HTTP.
  cookieSecure?: boolean;
}

export function createApp(options: AppDependencies) {
const repository = options.userRepository;
const app = express();

if (options.frontendOrigin !== false) {
  app.use(cors({ origin: options.frontendOrigin ?? process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173', credentials: true }));
}
app.use(express.json({ limit: '100kb' }));

app.get('/health', (_request, response) => {
  response.json({ status: 'ok' });
});

const authService = createAuthService(repository);
const sessions = options.sessions;
// Resolves the signed-in user once per request, before any router; `authenticate` then only reads that result.
app.use(createSessionMiddleware(sessions));

app.use('/auth', createAuthRouter(authService, sessions, authenticate, { secure: options.cookieSecure }));
app.use('/users', requireCapability(authenticate, 'users:manage'), createUsersRouter(createUserService(repository, { disciplineLookup: options.disciplineService, audit: options.auditService ?? discardAudit, sessions }), authenticate));

// Every route below needs a session and a role allowed by modules/auth/permissions.ts; only /auth and /health are public.
if (options.memberSummaryService) {
  app.use('/api/members/summary', requireCapability(authenticate, 'members:read'), createMemberSummaryRouter(options.memberSummaryService));
}
if (options.padronService) {
  app.use('/api/padron', requireCapability(authenticate, 'members:read'), createPadronRouter(options.padronService));
}
if (options.memberService) {
  app.use('/api/members', requireCapabilityByMethod(authenticate, { read: 'members:read', write: 'members:write' }), createMembersRouter(options.memberService, authenticate));
}
if (options.memberCategoryService) {
  // Its own prefix, so it never collides with /api/members/:id. Guarded like the prices: the Configuración section
  // reads both tabs with config:read, and only the head secretary (config:manage) changes either.
  app.use('/api/member-categories', requireCapabilityByMethod(authenticate, { read: 'config:read', write: 'config:manage' }), createMemberCategoriesRouter(options.memberCategoryService, authenticate));
}
if (options.disciplineService) {
  app.use('/api/disciplines', requireCapabilityByMethod(authenticate, { read: 'disciplines:read', write: 'disciplines:write' }), createDisciplinesRouter(createDisciplineStaffing({ disciplines: options.disciplineService, users: repository }), authenticate));
}
if (options.membershipService) {
  // Read-only guard for every method: memberships has no write routes. Add a write capability before adding one.
  app.use('/api/memberships', requireCapability(authenticate, 'memberships:read'), createMembershipsRouter(options.membershipService));
}
if (options.pricingConfigService) {
  app.use('/api/pricing', requireCapabilityByMethod(authenticate, { read: 'config:read', write: 'config:manage' }), createPricingConfigRouter(options.pricingConfigService, authenticate));
}
if (options.scholarshipService) {
  // The router adds its own capabilities: the kinds are configuration, the grants belong to the member's record.
  app.use('/api/scholarships', createScholarshipRouter(options.scholarshipService, authenticate));
}
if (options.trialClassService) {
  // Mounted before the payments router so "trial-classes" is never read as a payment id. Reading needs payments:read; the write routes add payments:collect or payments:annul themselves.
  app.use('/api/payments/trial-classes', requireCapability(authenticate, 'payments:read'), createTrialClassRouter(options.trialClassService, authenticate, createTrialClassReceiptService({ trialClasses: options.trialClassService, users: repository })));
}
if (options.rentalService) {
  // Reading needs payments:read; the catalog writes add rentals:manage, a charge payments:collect and an annulment payments:annul themselves.
  app.use('/api/rentals', requireCapability(authenticate, 'payments:read'), createRentalRouter(options.rentalService, authenticate, createRentalReceiptService({ charges: options.rentalService.charges, tenants: options.rentalService.catalog, users: repository })));
}
if (options.campEnrollmentService && options.campMedicalService) {
  // Mounted before the season router, which would ask for camp:manage on every write. The router adds its own capabilities.
  app.use('/api/camp/enrollments', requireCapability(authenticate, 'camp:read'), createCampEnrollmentRouter(options.campEnrollmentService, options.campMedicalService, authenticate));
}
if (options.campMedicalService) {
  // Before the season router. Deleting the health data of a whole season asks for both capabilities.
  app.use('/api/camp/season/medical-purge', requireCapability(authenticate, 'camp:manage'), requireCapability(authenticate, 'camp:medical'), createCampMedicalPurgeRouter(options.campMedicalService, authenticate));
}
if (options.campChargeService) {
  // Before the season router, like the enrollments. Charging adds payments:collect and annulling payments:annul.
  const delivery = options.campEnrollmentService
    ? createCampChargeDeliveryService({ charges: options.campChargeService, enrollments: options.campEnrollmentService, sender: createWaMeSender() })
    : undefined;
  app.use('/api/camp/charges', requireCapability(authenticate, 'camp:read'), createCampChargeRouter(options.campChargeService, authenticate, createCampChargeReceiptService({ charges: options.campChargeService, users: repository }), delivery));
}
if (options.campSeasonService) {
  app.use('/api/camp', requireCapabilityByMethod(authenticate, { read: 'camp:read', write: 'camp:manage' }), createCampSeasonRouter(options.campSeasonService, authenticate));
}
if (options.paymentService) {
  // Reading needs payments:read; the write routes add payments:collect or payments:annul themselves.
  app.use('/api/payments', requireCapability(authenticate, 'payments:read'), createPaymentRouter(options.paymentService, authenticate, options.receiptPdfService, options.scholarshipService));
}
if (options.enrollmentService) {
  // Reading the uncollected members needs members:read; registering adds payments:collect in the router itself,
  // because whoever takes on a member here also collects their enrollment.
  app.use(
    '/api/enrollment',
    requireCapabilityByMethod(authenticate, { read: 'members:read', write: 'members:write' }),
    createEnrollmentRouter(options.enrollmentService, authenticate),
  );
}
if (options.reportService) {
  // Read-only: reports:read for every request, and the router has no write route.
  app.use('/api/reports', requireCapability(authenticate, 'reports:read'), createReportRouter(options.reportService));
}
if (options.historyService) {
  // Read-only: reports:read for every request, and the router has no write route. The import command is the only writer.
  app.use('/api/history', requireCapability(authenticate, 'reports:read'), createHistoryRouter(options.historyService));
}
if (options.cashCountService) {
  // The daily close is the head secretary's alone; the secretary reaches reports but never the cash count.
  app.use('/api/cashcount', requireCapability(authenticate, 'cashcount:run'), createCashCountRouter(options.cashCountService, authenticate));
}
if (options.expenseService) {
  // Reading needs expenses:read; the write route adds expenses:write itself.
  app.use('/api/expenses', requireCapability(authenticate, 'expenses:read'), createExpenseRouter(options.expenseService, authenticate));
}
if (options.rosterService) {
  app.use('/api/roster', requireCapability(authenticate, 'roster:read'), createRosterRouter(options.rosterService, authenticate));
}
if (options.noticeService) {
  // notices:read for every request. The router stores nothing; its only side effect is the welcome email.
  app.use('/api/notices', requireCapability(authenticate, 'notices:read'), createNoticeRouter(options.noticeService));
}
if (options.standingService) {
  // The Morosos section: read by whoever reads the debt notices; only the head secretary refreshes it now.
  app.use('/api/standings', requireCapabilityByMethod(authenticate, { read: 'notices:read', write: 'standings:refresh' }), createStandingRouter(options.standingService));
}
if (options.accessService) {
  // The check and the day's entries share one capability; the check writes to the entry log, not to the audit log.
  app.use('/api/access', requireCapability(authenticate, 'access:check'), createAccessRouter(options.accessService, authenticate, { entries: options.accessEntries, greetings: options.greetings, heartbeatMs: options.displayHeartbeatMs, publicLimiter: options.publicCheckLimiter }));
}
if (options.faceService) {
  // Enroll, remove and recognize share one capability; the router audits its own writes and recognize writes nothing.
  // The enrollment sessions are mounted first so "enrollments" is never read as a member id.
  const faces = express.Router();
  if (options.faceEnrollment) faces.use('/enrollments', createFaceEnrollmentRouter(options.faceEnrollment, authenticate));
  faces.use(createFaceRouter(options.faceService, authenticate));
  app.use('/api/faces', requireCapability(authenticate, 'faces:manage'), faces);
} else if (options.facesUnavailable) {
  app.use('/api/faces', requireCapability(authenticate, 'faces:manage'), createFacesUnavailableRouter());
}
if (options.auditService) {
  // Read-only: audit:read for every request, and the router has no write route.
  app.use('/api/audit', requireCapability(authenticate, 'audit:read'), createAuditRouter(options.auditService));
}
if (options.backupService) {
  // The head secretary's alone: GET reads the status and POST makes a copy now, so one capability guards both.
  app.use('/api/backups', requireCapability(authenticate, 'backup:run'), createBackupRouter(options.backupService, authenticate));
}
app.use('/api', apiNotFound);
if (options.webDir) app.use(createWebApp(options.webDir));
app.use(errorHandler);
return app;
}
