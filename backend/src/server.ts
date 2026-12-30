import { createApp } from './app.js';
import {
  backupDirectory,
  COMPOSE_FILE,
} from './config/paths.js';
import { cookieSecure, corsOrigin, isClubMode, requireWebFolder } from './config/club-mode.js';
import { requireDatabaseUrl } from './config/database.js';
import { usersFilePath } from './config/paths.js';
import { runMigrations } from './database/migrate.js';
import { createPool } from './database/pool.js';
import { prepareDatabase } from './database/startup.js';
import { createFaceEnrollmentService } from './modules/faces/face-enrollment.service.js';
import { createExpenseService } from './modules/expenses/expense.service.js';
import { createPgExpenseRepository } from './modules/expenses/pg-expense.repository.js';
import { createFaceService } from './modules/faces/face.service.js';
import { createPgFaceRepository } from './modules/faces/pg-face.repository.js';
import { createEntriesService } from './modules/access/access.entries.js';
import { createAccessService } from './modules/access/access.service.js';
import { createEntranceRecorder } from './modules/access/entrance.js';
import type { EntryRepository } from './modules/access/entry.repository.js';
import { createGreetingBus } from './modules/access/greeting.bus.js';
import { createMemberDisciplineNames } from './modules/access/member-disciplines.js';
import { createPgEntryRepository } from './modules/access/pg-entry.repository.js';
import type { AuditLabelSources } from './modules/audit/audit.labels.js';
import { createAuditService } from './modules/audit/audit.service.js';
import { startBackupScheduler } from './modules/backup/backup.scheduler.js';
import { createCampChargeService } from './modules/camp/camp-charge.service.js';
import { createPgCampChargeRepository } from './modules/camp/pg-camp-charge.repository.js';
import { createPgCampSeasonRepository } from './modules/camp/pg-camp-season.repository.js';
import { createCampEnrollmentService } from './modules/camp/camp-enrollment.service.js';
import { createPgCampEnrollmentRepository } from './modules/camp/pg-camp-enrollment.repository.js';
import { createCampMedicalService } from './modules/camp/camp-medical.service.js';
import { startCampMedicalPurgeScheduler } from './modules/camp/camp-medical.scheduler.js';
import { createPgCampMedicalRepository } from './modules/camp/pg-camp-medical.repository.js';
import { createCampSeasonService } from './modules/camp/camp-season.service.js';
import { createPgDumper } from './modules/backup/backup.dump.js';
import { createBackupService } from './modules/backup/backup.service.js';
import { backupSources } from './modules/backup/backup.sources.js';
import { createPgAuditRepository } from './modules/audit/pg-audit.repository.js';
import { createPgSessionStore } from './modules/auth/pg-session.store.js';
import { createPgUserRepository } from './modules/users/pg-user.repository.js';
import { ensureInitialUsers, warnWithoutHeadSecretary } from './modules/users/user.bootstrap.js';
import { createPgPricingConfigRepository } from './modules/payments/pg-pricing-config.repository.js';
import { createStandingRefresh } from './modules/standings/standing.checks.js';
import { createPgStandingRepository } from './modules/standings/pg-standing.repository.js';
import { createStandingService } from './modules/standings/standing.service.js';
import { createPgPaymentRepository } from './modules/payments/pg-payment.repository.js';
import { createDeregistrationService } from './modules/payments/deregistration.service.js';
import { startDeregistrationScheduler } from './modules/payments/deregistration.scheduler.js';
import { createPgActivityPauseRepository } from './modules/payments/pg-activity-pause.repository.js';
import { createPgDeregistrationRepository } from './modules/payments/pg-deregistration.repository.js';
import { createEnrollmentService } from './modules/enrollment/enrollment.service.js';
import { createPaymentService } from './modules/payments/payment.service.js';
import { createPgTrialClassRepository } from './modules/trialclasses/pg-trial-class.repository.js';
import { createTrialClassService } from './modules/trialclasses/trial-class.service.js';
import type { TrialClassSource } from './modules/trialclasses/trial-class.types.js';
import { createPgRentalRepository } from './modules/rentals/pg-rental.repository.js';
import { createRentalService } from './modules/rentals/rental.service.js';
import type { RentalSource } from './modules/rentals/rental.types.js';
import { createDisciplineStaffing } from './modules/disciplines/discipline.staffing.js';
import { createReceiptPdfService } from './modules/payments/receipt.service.js';
import { createPricingConfigService } from './modules/payments/pricing-config.service.js';
import { createPgDisciplineRepository } from './modules/disciplines/pg-discipline.repository.js';
import { createDisciplineService } from './modules/disciplines/discipline.service.js';
import { createPgAgeCategoryRepository } from './modules/members/pg-age-category.repository.js';
import { createAgeCategoryService } from './modules/members/age-category.service.js';
import { createPgMembershipRepository } from './modules/memberships/pg-membership.repository.js';
import { createMembershipService } from './modules/memberships/membership.service.js';
import { createPgMemberRepository } from './modules/members/pg-member.repository.js';
import { createCashCountService } from './modules/cashcount/cashcount.service.js';
import { createPgCashCountRepository } from './modules/cashcount/pg-cashcount.repository.js';
import { createNoticeService } from './modules/notices/notice.service.js';
import { createWaMeSender } from './modules/notices/notice.sender.js';
import { createMailer, createSmtpTransport } from './modules/notices/notice.mailer.js';
import { createMailSendStore } from './modules/notices/notice.send-state.js';
import { mailConfig } from './config/mail.js';
import { combineIncomeSources, createCampIncomeSource, createPaymentIncomeSource, createRentalIncomeSource, createTrialClassIncomeSource } from './modules/reports/income.source.js';
import { createHistoryService } from './modules/history/history.service.js';
import { createPgHistoryRepository } from './modules/history/pg-history.repository.js';
import { createReportService } from './modules/reports/report.service.js';
import { createAccountStandingSource } from './modules/reports/standing.source.js';
import { createPadronService } from './modules/padron/padron.service.js';
import { createPgScholarshipRepository } from './modules/scholarships/pg-scholarship.repository.js';
import { createScholarshipService } from './modules/scholarships/scholarship.service.js';
import { createFeeBenefitSource } from './modules/scholarships/scholarship.source.js';
import { createRosterService } from './modules/roster/roster.service.js';
import { createMemberSummaryService } from './modules/members/member-summary.service.js';
import { createMemberService } from './modules/members/member.service.js';
import { bootstrap } from './startup.js';
import { toIsoDate } from './shared/date.js';

const port = Number(process.env.PORT ?? 3001);
const clubMode = isClubMode();
// Club mode serves the built screens, so a missing build stops the start before anything else, with one line that says how to create it.
let webDir: string | undefined;
try {
  webDir = requireWebFolder();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
// PostgreSQL is required: without DATABASE_URL the server refuses to start, with one line that says how to set it.
let connectionString: string;
try {
  connectionString = requireDatabaseUrl();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
const pool = createPool(connectionString);
// The audit log snapshots each actor's name and role from the users repository, which the app shares.
const userRepository = createPgUserRepository(pool);
// Display labels are read when the log is read, from the services built below; the thunks run later, never here.
const auditLabels: AuditLabelSources = {
  members: async () => memberService.list(),
  disciplines: async () => disciplineService.list(),
  users: () => userRepository.list(),
  payments: async () => paymentRepository.list(),
  cashCounts: async () => cashCountRepository.list(),
  trialClasses: async () => trialClassRepository.list(),
  rentals: async () => rentalRepository.read(),
  campCharges: async () => campChargeRepository.list(),
  expenses: async () => expenseRepository.list(),
};
const auditService = createAuditService({
  repository: createPgAuditRepository(pool),
  actors: { find: (id) => userRepository.findById(id) },
  labels: auditLabels,
});
const disciplineService = createDisciplineService({
  repository: createPgDisciplineRepository(pool),
  audit: auditService,
});
// The categories of each discipline, managed by the secretaries (migrations 209 and 217). The table ships empty: until
// one is loaded no member can be given a category.
const memberCategoryService = createAgeCategoryService({
  repository: createPgAgeCategoryRepository(pool),
  disciplineLookup: disciplineService,
  audit: auditService,
});
// Memberships are the dated history derived from each member's disciplines.
const membershipService = createMembershipService({
  repository: createPgMembershipRepository(pool),
});
// The members module only sees small ports, which the disciplines and memberships services satisfy.
const memberService = createMemberService({
  repository: createPgMemberRepository(pool),
  disciplineLookup: disciplineService,
  // Every category, retired ones included: a member keeps holding a name the federation has since dropped.
  categoryLookup: memberCategoryService,
  audit: auditService,
  disciplineHistory: {
    onDisciplinesChanged: (memberId, disciplineIds, date) =>
      membershipService.syncMember(memberId, disciplineIds, date),
  },
  // A deactivated member stops owing what they owed, and their face profile is deleted. The thunks run later, once those services exist.
  lifecycle: {
    onMemberDeactivated: async (memberId, actorId) => {
      // Each on its own: one that fails must not stop the other. A debt not written down here is written on reactivating.
      const results = await Promise.allSettled([deregistrationService.waiveDebtOf(memberId, actorId), faceService?.discardForDeactivatedMember(memberId, actorId)]);
      const failed = results.find((result) => result.status === 'rejected');
      if (failed) throw failed.reason;
    },
    onMemberReactivating: (memberId, actorId, mistake) => (mistake ? deregistrationService.undoWaiver(memberId) : deregistrationService.waiveDebtOf(memberId, actorId)),
    onMemberReactivated: async (memberId) => void (await deregistrationService.evaluateMember(memberId)),
  },
});
// Prices live in PostgreSQL (one row); an absent row means the club defaults.
const pricingConfigService = createPricingConfigService({
  repository: createPgPricingConfigRepository(pool),
  audit: auditService,
});
// The summer camp's season and tariffs: one row in PostgreSQL; an absent row means the default season.
const campSeasonService = createCampSeasonService({ repository: createPgCampSeasonRepository(pool), audit: auditService });
// Camp enrollments, linked by DNI to a member when there is one; their medical records are stored apart.
const campEnrollmentRepository = createPgCampEnrollmentRepository(pool);
const campEnrollmentService = createCampEnrollmentService({ repository: campEnrollmentRepository, seasons: campSeasonService, members: memberService, audit: auditService });
const campMedicalService = createCampMedicalService({ repository: createPgCampMedicalRepository(pool), enrollments: campEnrollmentRepository, seasons: campSeasonService, audit: auditService });
// One payment per enrollment, with a receipt from the shared series.
const campChargeRepository = createPgCampChargeRepository(pool);
const campChargeService = createCampChargeService({ repository: campChargeRepository, enrollments: campEnrollmentRepository, seasons: campSeasonService, members: memberService, audit: auditService });
// Payments are append-only receipts in PostgreSQL, served under /api/payments; their receipt numbers come from the shared counter.
const paymentRepository = createPgPaymentRepository(pool);
// A secretary's marks of months without activity are read by every service that derives what a member owes. Audited by the payment service.
const activityPauseRepository = createPgActivityPauseRepository(pool);
// The scholarships granted reduce what a member owes and pays, so every service that derives an account reads them too.
const scholarshipRepository = createPgScholarshipRepository(pool);
const feeBenefits = createFeeBenefitSource({ repository: scholarshipRepository, pricing: pricingConfigService });
// A member who reaches deregistration is recorded and the debt stays frozen from then on. The record is derived state, so it is not audited.
const deregistrationService = createDeregistrationService({
  repository: createPgDeregistrationRepository(pool),
  members: memberService,
  memberships: membershipService,
  payments: paymentRepository,
  pricing: pricingConfigService,
  activityPauses: activityPauseRepository,
  benefits: feeBenefits,
  deactivate: (memberId, deactivation) => memberService.deactivateBySystem(memberId, deactivation),
});
const scholarshipService = createScholarshipService({
  repository: scholarshipRepository,
  members: memberService,
  pricing: pricingConfigService,
  audit: auditService,
  deregistrations: deregistrationService,
});
// Trial classes are charged to people who need not be members, so they have their own table. They share one receipt series
// with the payments and the rentals: the counter in PostgreSQL, taken inside each charge's transaction.
const trialClassRepository = createPgTrialClassRepository(pool);
// Rentals keep the spaces, tenants, agreements and charges in their own tables, and their charges draw from the same series.
const rentalRepository = createPgRentalRepository(pool);
const rentalService = createRentalService({ repository: rentalRepository, audit: auditService });
// What the revenue report reads to count rentals as income.
const rentalSource: RentalSource = { list: () => rentalRepository.listCharges() };
// What the revenue report reads to count trial classes as income.
const trialClassSource: TrialClassSource = trialClassRepository;
const paymentService = createPaymentService({
  deregistrations: deregistrationService,
  activityPauses: activityPauseRepository,
  benefits: feeBenefits,
  repository: paymentRepository,
  members: memberService,
  memberships: membershipService,
  pricing: pricingConfigService,
  audit: auditService,
});
// Registering a new member and collecting their enrollment are one act, so one service owns both and undoes the
// member when the collection fails. It reads the payments straight from the repository: the only question it asks
// is whether the member it just created has any, which is what makes the removal safe.
const enrollmentService = createEnrollmentService({
  members: memberService,
  memberships: membershipService,
  payments: {
    list: () => paymentRepository.list(),
    register: (memberId, input, actorId) => paymentService.register(memberId, input, actorId),
    listForMember: async (memberId) => (await paymentRepository.list()).filter((payment) => payment.memberId === memberId),
  },
  scholarships: scholarshipService,
});
// Trial classes read the discipline as the API shows it: price, limit and lead teacher with their current names.
const trialClassService = createTrialClassService({
  repository: trialClassRepository,
  disciplines: createDisciplineStaffing({ disciplines: disciplineService, users: userRepository }),
  audit: auditService,
});
// The receipt PDF is rendered on demand from the stored receipt, its member and the discipline names.
const receiptPdfService = createReceiptPdfService({ payments: paymentService, members: memberService, disciplines: disciplineService });
// A teacher's roster is composed from the three services through the roster module's own ports.
const rosterService = createRosterService({ memberships: membershipService, members: memberService, disciplines: disciplineService });
const accountStanding = createAccountStandingSource({
  members: memberService,
  memberships: membershipService,
  payments: paymentRepository,
  pricing: pricingConfigService,
  deregistrations: deregistrationService,
  activityPauses: activityPauseRepository,
  benefits: feeBenefits,
});
// Reports read income through their own port; the daily cash count takes its expected totals from the reports.
const reportService = createReportService({
  income: combineIncomeSources(createPaymentIncomeSource(paymentRepository), createTrialClassIncomeSource(trialClassSource), createRentalIncomeSource(rentalSource), createCampIncomeSource(campChargeRepository)),
  standing: accountStanding,
  members: memberService,
  disciplines: disciplineService,
});
// The padron lists who may vote: members up to date through this month, so it shares the reports' account standing.
const padronService = createPadronService({ members: memberService, disciplines: disciplineService, standing: accountStanding, today: () => toIsoDate(new Date()) });
const cashCountRepository = createPgCashCountRepository(pool);
const cashCountService = createCashCountService({
  repository: cashCountRepository,
  revenue: reportService,
  audit: auditService,
});
// The club's imported income workbook (RF-28): read-only, loaded by the import-history command.
const historyService = createHistoryService({ repository: createPgHistoryRepository(pool) });
const expenseRepository = createPgExpenseRepository(pool);
const expenseService = createExpenseService({ repository: expenseRepository, audit: auditService });
// Debt notices read the four sources once per request and prepare wa.me links; a Business API sender can replace the sender later.
// The mailbox is optional: without SMTP_HOST and MAIL_FROM the welcome simply offers no email. Values are never logged.
const mail = mailConfig();
if (mail.state === 'invalid') console.warn(`Email sending is off: ${mail.problems.join('; ')}.`);
const noticeService = createNoticeService({
  members: memberService,
  memberships: membershipService,
  payments: paymentRepository,
  pricing: pricingConfigService,
  deregistrations: deregistrationService,
  activityPauses: activityPauseRepository,
  benefits: feeBenefits,
  disciplines: disciplineService,
  sender: createWaMeSender(),
  mailer: mail.state === 'configured' ? createMailer(mail.config.from, createSmtpTransport(mail.config)) : undefined,
  receipts: receiptPdfService,
  // Which welcome emails are running, sent or uncertain; in memory, so it is lost when the server restarts.
  sendState: createMailSendStore(),
});
// RF-26: the stored standing of every active member and its history, a read model for the Morosos section. The amounts and
// the WhatsApp links come from the debt notices. The run is the scheduler's, and "Actualizar ahora" calls the same two steps.
const standingService = createStandingService({
  repository: createPgStandingRepository(pool),
  members: memberService,
  memberships: membershipService,
  payments: paymentRepository,
  pricing: pricingConfigService,
  deregistrations: deregistrationService,
  activityPauses: activityPauseRepository,
  benefits: feeBenefits,
  notices: noticeService,
});
const standingApi = {
  debtors: standingService.debtors,
  history: standingService.history,
  refresh: createStandingRefresh({ deregistrations: deregistrationService, standings: standingService, log: (message) => console.error(message) }),
};
// The members screen's stat cards read the same four sources once per request.
const memberSummaryService = createMemberSummaryService({
  members: memberService,
  memberships: membershipService,
  payments: paymentRepository,
  pricing: pricingConfigService,
  deregistrations: deregistrationService,
  activityPauses: activityPauseRepository,
  benefits: feeBenefits,
});
// Identified checks are logged in PostgreSQL. The repository exists only once the database is ready, so the recorder
// reaches it late: without a database, or until it is ready, a check is simply not logged and still answers.
let entryRepository: EntryRepository | undefined;
// The public display's greetings travel through memory and work without a database.
const greetings = createGreetingBus();
const entranceRecorder = createEntranceRecorder({ entries: { append: async (entry) => entryRepository?.append(entry) }, greetings });
// The entrance check reads the same four sources once per request and answers green, yellow or red.
const accessService = createAccessService({
  entrance: entranceRecorder,
  memberDisciplines: createMemberDisciplineNames({ memberships: membershipService, disciplines: disciplineService }),
  members: memberService,
  memberships: membershipService,
  payments: paymentRepository,
  pricing: pricingConfigService,
  deregistrations: deregistrationService,
  activityPauses: activityPauseRepository,
  benefits: feeBenefits,
});
// The daily backup copies the data files, and the PostgreSQL dump when DATABASE_URL is set, to BACKUP_DIR (an external drive,
// or backend/backups); see docs/backup-restore.md.
const backup = backupDirectory();
const backupService = createBackupService({
  sources: backupSources(),
  database: createPgDumper({ connectionString, composeFile: COMPOSE_FILE }),
  destination: backup.path,
  isDefaultDestination: backup.isDefault,
  audit: auditService,
});
// PostgreSQL is required: the migrations run before the server listens, and a database that is down or a failing
// migration stops the start (the catch below). Face profiles and the entrance log live in it.
let faceService: ReturnType<typeof createFaceService> | undefined;

prepareDatabase({ migrate: () => runMigrations(pool), log: (message) => console.log(message), connectionString }).then(async () => {
  // The first start with an empty users table imports data/users.json (or creates the demo accounts), so nobody is locked out.
  // Club mode never creates the demo accounts: their password is public. The first head secretary comes from `create-head-secretary`.
  const initialUsers = await ensureInitialUsers({ pool, filePath: usersFilePath(), demoAccounts: !clubMode });
  if (initialUsers.source === 'file' || initialUsers.source === 'demo') console.log(`Created ${initialUsers.inserted} user account(s) from ${initialUsers.source === 'file' ? 'the users file' : 'the demo accounts'}`);
  await warnWithoutHeadSecretary(userRepository, console.warn, { clubMode });
  faceService = createFaceService({ repository: createPgFaceRepository(pool), members: memberService, access: accessService, audit: auditService, entrance: entranceRecorder });
  entryRepository = createPgEntryRepository(pool);
  const accessEntries = entryRepository ? createEntriesService({ entries: entryRepository, members: memberService }) : undefined;
  const faceEnrollment = faceService ? createFaceEnrollmentService({ members: memberService, faces: faceService, display: { publish: (event) => greetings.publishEnrollment(event), publicScreenCount: () => greetings.publicScreenCount() } }) : undefined;
  const app = createApp({ faceService, faceEnrollment, facesUnavailable: !faceService, memberService, memberSummaryService, memberCategoryService, disciplineService, membershipService, pricingConfigService, paymentService, enrollmentService, scholarshipService, trialClassService, rentalService, campSeasonService, campEnrollmentService, campMedicalService, campChargeService, receiptPdfService, reportService, historyService, cashCountService, expenseService, rosterService, padronService, noticeService, standingService: standingApi, accessService, accessEntries, greetings, auditService, backupService, userRepository, sessions: createPgSessionStore(pool), webDir, cookieSecure: cookieSecure(), frontendOrigin: corsOrigin() });
  return bootstrap({
    memberService,
    membershipService,
    today: () => toIsoDate(new Date()),
    listen: () => {
      app.listen(port, () => {
        console.log(`Server listening on port ${port}${webDir ? ` (club mode, screens from ${webDir})` : ''}`);
        // Checks now and then every hour; a copy is made when the last good one is a day old.
        startBackupScheduler({ service: backupService });
        // Records the members who reached deregistration and then stores every standing, now and then once a day, so their debt stays frozen and Morosos is current.
        startDeregistrationScheduler({ service: deregistrationService, standings: standingService });
        // Deletes the camp medical records once the season has ended, now and then once a day.
        startCampMedicalPurgeScheduler({ service: campMedicalService });
      });
    },
    log: (message, error) => console.error(message, error),
  });
}).catch((error: unknown) => {
  // Anything bootstrap does not degrade on (an unreadable members file, a throwing listen) is fatal.
  console.error('Server failed to start', error);
  process.exit(1);
});
