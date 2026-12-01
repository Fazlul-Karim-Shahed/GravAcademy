import { Router } from 'express';
import multer from 'multer';
import { authenticate, optionalAuthenticate, requireRole, requirePermission, requireAnyPermission } from '../middleware/auth';
import { validateRequest } from '../middleware/validate';
import { ROLES, PERMISSIONS } from '../types/roles';

// Controllers
import * as authCtrl from '../controllers/authController';
import * as courseCtrl from '../controllers/courseController';
import * as batchCtrl from '../controllers/batchController';
import * as contentCtrl from '../controllers/contentController';
import * as docCtrl from '../controllers/documentController';
import * as examCtrl from '../controllers/examController';
import * as liveCtrl from '../controllers/liveClassController';
import * as userAdminCtrl from '../controllers/userAdminController';
import * as academicClassCtrl from '../controllers/academicClassController';
import * as classroomCtrl from '../controllers/classroomController';
import * as enrollmentCtrl from '../controllers/enrollmentController';
import * as jobCtrl from '../controllers/jobPostController';
import * as financeCtrl from '../controllers/financeController';
import { requireFeature } from '../middleware/featureFlag';
import { FEATURE_FLAGS } from '../config/featureFlags';
import * as settingCtrl from '../controllers/settingController';
import * as databaseMonitorCtrl from '../controllers/databaseMonitorController';
import * as guardianCtrl from '../controllers/guardianController';
import * as assignmentCtrl from '../controllers/assignmentController';
import * as marksheetCtrl from '../controllers/marksheetController';
import * as teacherAttendanceCtrl from '../controllers/teacherAttendanceController';
import * as studentAttendanceCtrl from '../controllers/studentAttendanceController';
import * as companyExpenseCtrl from '../controllers/companyExpenseController';
import * as whatsAppCtrl from '../controllers/whatsAppController';
import * as showcaseCtrl from '../controllers/showcaseController';
import * as driveCleanupCtrl from '../controllers/driveCleanupController';

const router = Router();
router.get('/whatsapp/status', authenticate, requireRole(ROLES.ADMIN, ROLES.SUPERADMIN), whatsAppCtrl.getStatus);
router.post('/whatsapp/disconnect', authenticate, requireRole(ROLES.ADMIN, ROLES.SUPERADMIN), whatsAppCtrl.disconnect);
router.post('/whatsapp/users/:userId/send', authenticate, requireRole(ROLES.ADMIN, ROLES.SUPERADMIN), requirePermission(PERMISSIONS.USERS_MANAGE), whatsAppCtrl.sendToStudent);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25 MB max
});

// --- TEACHER ATTENDANCE (admin-managed) ---
const requireAttendanceRead = requireAnyPermission(PERMISSIONS.ATTENDANCE_VIEW, PERMISSIONS.ATTENDANCE_MANAGE);
router.get('/teacher-attendance/quick', authenticate, requireAttendanceRead, teacherAttendanceCtrl.getQuickAttendance);
router.get('/teacher-attendance/teachers', authenticate, requireAttendanceRead, teacherAttendanceCtrl.getAttendanceTeachers);
router.get('/teacher-attendance/teachers/:teacherId', authenticate, requireAttendanceRead, teacherAttendanceCtrl.getTeacherAttendance);
router.post('/teacher-attendance/mark', authenticate, requirePermission(PERMISSIONS.ATTENDANCE_MANAGE), teacherAttendanceCtrl.markTeacherPresent);
router.post('/teacher-attendance/mark-absent', authenticate, requirePermission(PERMISSIONS.ATTENDANCE_MANAGE), teacherAttendanceCtrl.markTeacherAbsent);
router.post('/teacher-attendance/payments', authenticate, requirePermission(PERMISSIONS.ATTENDANCE_MANAGE), teacherAttendanceCtrl.createTeacherPayment);
router.get('/teacher-attendance/teachers/:teacherId/payments', authenticate, requireAttendanceRead, teacherAttendanceCtrl.getTeacherPaymentHistory);
router.get('/teacher-attendance/my-payments', authenticate, requireRole(ROLES.TEACHER), teacherAttendanceCtrl.getMyTeacherPaymentHistory);
router.get('/teacher-attendance/payments/:paymentId', authenticate, requireAttendanceRead, teacherAttendanceCtrl.getTeacherPaymentReceipt);
router.patch('/teacher-attendance/payments/:paymentId', authenticate, requirePermission(PERMISSIONS.ATTENDANCE_MANAGE), teacherAttendanceCtrl.updateTeacherPayment);
router.post('/teacher-attendance/payments/:paymentId/void', authenticate, requirePermission(PERMISSIONS.ATTENDANCE_MANAGE), teacherAttendanceCtrl.voidTeacherPayment);
router.post('/teacher-attendance/payments/:paymentId/undo-class', authenticate, requirePermission(PERMISSIONS.ATTENDANCE_MANAGE), teacherAttendanceCtrl.undoClassTeacherPayment);

// --- AUTH & PROFILE ROUTES ---
router.post('/auth/register', validateRequest(authCtrl.registerSchema), authCtrl.register);
router.post('/auth/login', validateRequest(authCtrl.loginSchema), authCtrl.login);
router.post('/auth/forgot-password', validateRequest(authCtrl.forgotPasswordSchema), authCtrl.forgotPassword);
router.post('/auth/reset-password', validateRequest(authCtrl.resetPasswordSchema), authCtrl.resetPassword);
router.post('/auth/verify-email', validateRequest(authCtrl.verifyEmailSchema), authCtrl.verifyEmail);
router.post('/auth/resend-verification', validateRequest(authCtrl.resendEmailVerificationSchema), authCtrl.resendEmailVerification);
router.get('/auth/me', authenticate, authCtrl.getMe);
router.put('/auth/profile', authenticate, authCtrl.updateProfile);
router.post('/auth/avatar', authenticate, upload.single('avatar'), authCtrl.uploadAvatar);
router.get('/teachers', authCtrl.getPublicTeachers);
router.get('/course-instructors', authenticate, requireAnyPermission(PERMISSIONS.COURSES_CREATE, PERMISSIONS.COURSES_UPDATE), authCtrl.getCourseInstructors);
router.get('/operational-students', authenticate, requireAnyPermission(PERMISSIONS.ADMISSIONS_CREATE, PERMISSIONS.FINANCE_COLLECT), authCtrl.getOperationalStudents);

// --- ACADEMIC CLASS & SUBJECT HIERARCHY ROUTES ---
router.get('/classes', requireFeature(FEATURE_FLAGS.courses), academicClassCtrl.getAcademicClasses);
router.get('/classes/:idOrSlug', requireFeature(FEATURE_FLAGS.courses), academicClassCtrl.getClassByIdOrSlug);
router.post(
  '/classes',
  authenticate,
  requireFeature(FEATURE_FLAGS.courses),
  requireAnyPermission(PERMISSIONS.CLASSES_MANAGE, PERMISSIONS.COURSES_CREATE),
  validateRequest(academicClassCtrl.createClassSchema),
  academicClassCtrl.createAcademicClass
);
router.put(
  '/classes/:id',
  authenticate,
  requireFeature(FEATURE_FLAGS.courses),
  requireAnyPermission(PERMISSIONS.CLASSES_MANAGE, PERMISSIONS.COURSES_UPDATE),
  validateRequest(academicClassCtrl.updateClassSchema),
  academicClassCtrl.updateAcademicClass
);
router.delete(
  '/classes/:id',
  authenticate,
  requireFeature(FEATURE_FLAGS.courses),
  requireAnyPermission(PERMISSIONS.CLASSES_MANAGE, PERMISSIONS.COURSES_DELETE),
  academicClassCtrl.deleteAcademicClass
);

// --- COURSE ROUTES ---
router.get('/courses', requireFeature(FEATURE_FLAGS.courses), courseCtrl.getCourses);
router.get('/courses/:id', requireFeature(FEATURE_FLAGS.courses), courseCtrl.getCourseById);
router.post(
  '/courses',
  authenticate,
  requireFeature(FEATURE_FLAGS.courses),
  requirePermission(PERMISSIONS.COURSES_CREATE),
  validateRequest(courseCtrl.createCourseSchema),
  courseCtrl.createCourse
);
router.put(
  '/courses/:id',
  authenticate,
  requireFeature(FEATURE_FLAGS.courses),
  requirePermission(PERMISSIONS.COURSES_UPDATE),
  courseCtrl.updateCourse
);
router.delete(
  '/courses/:id',
  authenticate,
  requireFeature(FEATURE_FLAGS.courses),
  requirePermission(PERMISSIONS.COURSES_DELETE),
  courseCtrl.deleteCourse
);

// --- BATCH ROUTES (Including Copy-from-batch workflow & Weekly Schedule System) ---
router.get('/batches', requireFeature(FEATURE_FLAGS.batches), batchCtrl.getBatches);
router.get('/batches/schedule/overview', optionalAuthenticate, requireFeature(FEATURE_FLAGS.batches), batchCtrl.getScheduleOverview);
router.get('/batches/:id', requireFeature(FEATURE_FLAGS.batches), batchCtrl.getBatchById);
router.get('/batches/:batchId/hierarchy', optionalAuthenticate, requireFeature(FEATURE_FLAGS.batches), batchCtrl.getBatchHierarchy);
router.post(
  '/batches',
  authenticate,
  requireFeature(FEATURE_FLAGS.batches),
  (req, res, next) => requirePermission(req.body?.copyFromBatchId ? PERMISSIONS.BATCHES_DUPLICATE : PERMISSIONS.BATCHES_MANAGE)(req, res, next),
  validateRequest(batchCtrl.createBatchSchema),
  batchCtrl.createBatch
);
router.put(
  '/batches/:id',
  authenticate,
  requireFeature(FEATURE_FLAGS.batches),
  requirePermission(PERMISSIONS.BATCHES_MANAGE),
  batchCtrl.updateBatch
);
router.post(
  '/batches/:id/regenerate-meet',
  authenticate,
  requireFeature(FEATURE_FLAGS.batches),
  requirePermission(PERMISSIONS.BATCHES_MANAGE),
  batchCtrl.regenerateBatchMeetLink
);
router.delete(
  '/batches/:id',
  authenticate,
  requireFeature(FEATURE_FLAGS.batches),
  requirePermission(PERMISSIONS.BATCHES_DELETE),
  batchCtrl.deleteBatch
);

// --- ENROLLMENT ROUTES ---
router.get(
  '/enrollments/my-status',
  authenticate,
  enrollmentCtrl.getMyEnrollmentStatus
);
router.get(
  '/enrollments/my-batches',
  authenticate,
  enrollmentCtrl.getMyBatches
);
router.post(
  '/enrollment-requests',
  optionalAuthenticate,
  requireFeature(FEATURE_FLAGS.admissions),
  validateRequest(enrollmentCtrl.createEnrollmentRequestSchema),
  enrollmentCtrl.createEnrollmentRequest
);
router.get(
  '/enrollment-requests/my',
  authenticate,
  requireFeature(FEATURE_FLAGS.admissions),
  enrollmentCtrl.getMyEnrollmentRequests
);
// Admin Admission & Enrollment Routes
router.get(
  '/enrollment-requests/admin',
  authenticate,
  requireFeature(FEATURE_FLAGS.admissions),
  requireAnyPermission(PERMISSIONS.ADMISSIONS_VIEW, PERMISSIONS.ADMISSIONS_CREATE),
  enrollmentCtrl.getAdminEnrollmentRequests
);
router.get(
  '/enrollment-requests/:requestId',
  authenticate,
  requireFeature(FEATURE_FLAGS.admissions),
  requireAnyPermission(PERMISSIONS.ADMISSIONS_VIEW, PERMISSIONS.ADMISSIONS_CREATE),
  enrollmentCtrl.getEnrollmentRequestById
);
router.post(
  '/enrollment-requests/:requestId/approve',
  authenticate,
  requireFeature(FEATURE_FLAGS.admissions),
  requirePermission(PERMISSIONS.ADMISSIONS_CREATE),
  enrollmentCtrl.approveEnrollmentRequest
);
router.post(
  '/enrollment-requests/:requestId/reject',
  authenticate,
  requireFeature(FEATURE_FLAGS.admissions),
  requirePermission(PERMISSIONS.ADMISSIONS_CREATE),
  enrollmentCtrl.rejectEnrollmentRequest
);
router.post(
  '/enrollments/admin-admit',
  authenticate,
  requireFeature(FEATURE_FLAGS.admissions),
  requirePermission(PERMISSIONS.ADMISSIONS_CREATE),
  validateRequest(enrollmentCtrl.adminAdmitStudentSchema),
  enrollmentCtrl.adminAdmitStudent
);
router.get(
  '/enrollments/admin-list',
  authenticate,
  requireFeature(FEATURE_FLAGS.admissions),
  requireAnyPermission(PERMISSIONS.ADMISSIONS_VIEW, PERMISSIONS.ADMISSIONS_SHIFT, PERMISSIONS.ADMISSIONS_REMOVE),
  enrollmentCtrl.getAdminEnrollments
);
router.delete(
  '/enrollments/:enrollmentId',
  authenticate,
  requireFeature(FEATURE_FLAGS.admissions),
  requirePermission(PERMISSIONS.ADMISSIONS_REMOVE),
  enrollmentCtrl.removeStudentFromBatch
);
router.post(
  '/enrollments/cancel',
  authenticate,
  requireFeature(FEATURE_FLAGS.admissions),
  requirePermission(PERMISSIONS.ADMISSIONS_REMOVE),
  enrollmentCtrl.removeStudentFromBatch
);
router.post(
  '/enrollments/shift',
  authenticate,
  requireFeature(FEATURE_FLAGS.admissions),
  requirePermission(PERMISSIONS.ADMISSIONS_SHIFT),
  enrollmentCtrl.shiftStudentBatch
);

// --- FINANCE & PAYMENT ROUTES ---
router.post(
  '/finance/collect-payment',
  authenticate,
  requireFeature(FEATURE_FLAGS.finance),
  requirePermission(PERMISSIONS.FINANCE_COLLECT),
  validateRequest(financeCtrl.collectPaymentSchema),
  financeCtrl.collectPayment
);
router.get(
  '/finance/company-expenses',
  authenticate,
  requireFeature(FEATURE_FLAGS.finance),
  requireAnyPermission(PERMISSIONS.FINANCE_VIEW, PERMISSIONS.FINANCE_EXPENSE_MANAGE),
  companyExpenseCtrl.getCompanyExpenses
);
router.post(
  '/finance/company-expenses',
  authenticate,
  requireFeature(FEATURE_FLAGS.finance),
  requirePermission(PERMISSIONS.FINANCE_EXPENSE_MANAGE),
  validateRequest(companyExpenseCtrl.createCompanyExpenseSchema),
  companyExpenseCtrl.createCompanyExpense
);
router.put(
  '/finance/company-expenses/:id',
  authenticate,
  requireFeature(FEATURE_FLAGS.finance),
  requirePermission(PERMISSIONS.FINANCE_EXPENSE_MANAGE),
  validateRequest(companyExpenseCtrl.updateCompanyExpenseSchema),
  companyExpenseCtrl.updateCompanyExpense
);
router.delete(
  '/finance/company-expenses/:id',
  authenticate,
  requireFeature(FEATURE_FLAGS.finance),
  requirePermission(PERMISSIONS.FINANCE_EXPENSE_MANAGE),
  companyExpenseCtrl.deleteCompanyExpense
);
router.get(
  '/finance/admin-payments',
  authenticate,
  requireFeature(FEATURE_FLAGS.finance),
  requireAnyPermission(PERMISSIONS.FINANCE_VIEW, PERMISSIONS.FINANCE_COLLECT, PERMISSIONS.FINANCE_REFUND, PERMISSIONS.FINANCE_DELETE, PERMISSIONS.FINANCE_MANUAL_PAID),
  financeCtrl.getAdminPayments
);
router.get(
  '/finance/my-payments',
  authenticate,
  financeCtrl.getMyPayments
);
router.get(
  '/finance/student-batch-payments',
  authenticate,
  requireFeature(FEATURE_FLAGS.finance),
  requireAnyPermission(PERMISSIONS.FINANCE_VIEW, PERMISSIONS.FINANCE_COLLECT, PERMISSIONS.FINANCE_REFUND, PERMISSIONS.FINANCE_DELETE, PERMISSIONS.FINANCE_MANUAL_PAID),
  financeCtrl.getStudentBatchPayments
);
router.get(
  '/finance/receipts/:id',
  authenticate,
  requireFeature(FEATURE_FLAGS.finance),
  financeCtrl.getPaymentReceipt
);
router.get(
  '/finance/payments/:id/receipt',
  authenticate,
  requireFeature(FEATURE_FLAGS.finance),
  financeCtrl.getPaymentReceipt
);
router.post(
  '/finance/upload-document',
  authenticate,
  requireFeature(FEATURE_FLAGS.finance),
  upload.single('document'),
  financeCtrl.uploadPaymentDocument
);
router.delete(
  '/finance/payments/:id',
  authenticate,
  requireFeature(FEATURE_FLAGS.finance),
  requirePermission(PERMISSIONS.FINANCE_DELETE),
  financeCtrl.deletePayment
);
router.post(
  '/finance/refund-payment',
  authenticate,
  requireFeature(FEATURE_FLAGS.finance),
  requirePermission(PERMISSIONS.FINANCE_REFUND),
  financeCtrl.refundExcessPayment
);
router.post(
  '/finance/toggle-paid',
  authenticate,
  requireFeature(FEATURE_FLAGS.finance),
  requirePermission(PERMISSIONS.FINANCE_MANUAL_PAID),
  financeCtrl.toggleManualPaidStatus
);

// --- CLASSROOM, ANNOUNCEMENTS & DISCUSSION ROUTES ---
router.get('/classrooms/:batchId', authenticate, classroomCtrl.getClassroomOverview);
router.get('/classrooms/:batchId/members', authenticate, classroomCtrl.getClassroomMembers);
router.get('/classrooms/:batchId/announcements', authenticate, classroomCtrl.getAnnouncements);
router.post(
  '/classrooms/:batchId/announcements',
  authenticate,
  validateRequest(classroomCtrl.createAnnouncementSchema),
  classroomCtrl.createAnnouncement
);
router.get('/classrooms/:batchId/discussions', authenticate, classroomCtrl.getDiscussionMessages);
router.post(
  '/classrooms/:batchId/discussions',
  authenticate,
  validateRequest(classroomCtrl.createDiscussionSchema),
  classroomCtrl.postDiscussionMessage
);
// Student Attendance Routes
router.get('/classrooms/:batchId/attendance', authenticate, studentAttendanceCtrl.getBatchAttendance);
router.post('/classrooms/:batchId/attendance', authenticate, studentAttendanceCtrl.recordAttendance);

// --- CONTENT HIERARCHY ROUTES ---
// Modules
router.post(
  '/modules',
  authenticate,
  requirePermission(PERMISSIONS.LESSONS_MANAGE),
  contentCtrl.createModule
);
router.put(
  '/modules/:id',
  authenticate,
  requirePermission(PERMISSIONS.LESSONS_MANAGE),
  contentCtrl.updateModule
);
router.delete(
  '/modules/:id',
  authenticate,
  requirePermission(PERMISSIONS.LESSONS_MANAGE),
  contentCtrl.deleteModule
);
router.post(
  '/modules/reorder',
  authenticate,
  requirePermission(PERMISSIONS.LESSONS_MANAGE),
  contentCtrl.reorderModules
);

// Sections
router.post(
  '/sections',
  authenticate,
  requirePermission(PERMISSIONS.LESSONS_MANAGE),
  contentCtrl.createSection
);
router.put(
  '/sections/:id',
  authenticate,
  requirePermission(PERMISSIONS.LESSONS_MANAGE),
  contentCtrl.updateSection
);
router.delete(
  '/sections/:id',
  authenticate,
  requirePermission(PERMISSIONS.LESSONS_MANAGE),
  contentCtrl.deleteSection
);

// Lessons
router.post(
  '/lessons',
  authenticate,
  requirePermission(PERMISSIONS.LESSONS_MANAGE),
  contentCtrl.createLesson
);
router.put(
  '/lessons/:id',
  authenticate,
  requirePermission(PERMISSIONS.LESSONS_MANAGE),
  contentCtrl.updateLesson
);
router.delete(
  '/lessons/:id',
  authenticate,
  requirePermission(PERMISSIONS.LESSONS_MANAGE),
  contentCtrl.deleteLesson
);
router.post(
  '/lessons/reorder',
  authenticate,
  requirePermission(PERMISSIONS.LESSONS_MANAGE),
  contentCtrl.reorderLessons
);

// --- GOOGLE DRIVE DOCUMENT ROUTES ---
router.post(
  '/documents/upload',
  authenticate,
  requireAnyPermission(PERMISSIONS.DOCUMENTS_UPLOAD, PERMISSIONS.LESSONS_MANAGE, PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.EXAMS_MANAGE),
  upload.single('file'),
  docCtrl.uploadDocument
);
router.get('/documents/:fileAssetId/stream', authenticate, docCtrl.streamProtectedDocument);

// --- PUBLIC MARKETING SHOWCASE ---
router.get('/showcase', showcaseCtrl.getPublicShowcase);
router.get('/admin/showcase', authenticate, requireRole(ROLES.ADMIN, ROLES.SUPERADMIN), showcaseCtrl.getAdminShowcase);
router.post('/admin/showcase', authenticate, requireRole(ROLES.ADMIN, ROLES.SUPERADMIN), validateRequest(showcaseCtrl.showcaseItemSchema), showcaseCtrl.createShowcase);
router.put('/admin/showcase/:id', authenticate, requireRole(ROLES.ADMIN, ROLES.SUPERADMIN), validateRequest(showcaseCtrl.showcaseItemSchema), showcaseCtrl.updateShowcase);
router.delete('/admin/showcase/:id', authenticate, requireRole(ROLES.ADMIN, ROLES.SUPERADMIN), showcaseCtrl.deleteShowcase);

// --- EXAM ROUTES ---
router.post(
  '/exams',
  authenticate,
  requireFeature(FEATURE_FLAGS.exams),
  requirePermission(PERMISSIONS.EXAMS_MANAGE),
  examCtrl.createExam
);
router.post('/exams/format-questions', authenticate, requireFeature(FEATURE_FLAGS.exams), requirePermission(PERMISSIONS.EXAMS_MANAGE), examCtrl.formatBulkQuestions);
router.put(
  '/exams/:examId',
  authenticate,
  requireFeature(FEATURE_FLAGS.exams),
  requirePermission(PERMISSIONS.EXAMS_MANAGE),
  examCtrl.updateExam
);
router.get('/batches/:batchId/exams', authenticate, requireFeature(FEATURE_FLAGS.exams), examCtrl.getBatchExams);
router.get(
  '/exams/:examId',
  authenticate,
  requireFeature(FEATURE_FLAGS.exams),
  requirePermission(PERMISSIONS.EXAMS_MANAGE),
  examCtrl.getExamDetails
);
router.get('/exams/:examId/take', authenticate, requireFeature(FEATURE_FLAGS.exams), examCtrl.getStudentExamQuestions);
router.post('/exams/:examId/submit', authenticate, requireFeature(FEATURE_FLAGS.exams), examCtrl.submitExam);
router.get(
  '/exams/:examId/submissions',
  authenticate,
  requireFeature(FEATURE_FLAGS.exams),
  requireAnyPermission(PERMISSIONS.EXAMS_EVALUATE, PERMISSIONS.EXAMS_MANAGE),
  examCtrl.getExamSubmissions
);
router.put(
  '/exams/attempts/:attemptId/evaluate',
  authenticate,
  requireFeature(FEATURE_FLAGS.exams),
  requireAnyPermission(PERMISSIONS.EXAMS_EVALUATE, PERMISSIONS.EXAMS_MANAGE),
  examCtrl.evaluateStudentAttempt
);
router.get('/exams/:examId/my-result', authenticate, requireFeature(FEATURE_FLAGS.exams), examCtrl.getStudentExamResult);

// --- ASSIGNMENT ROUTES ---
router.post(
  '/assignments',
  authenticate,
  requireFeature(FEATURE_FLAGS.assignments),
  requireAnyPermission(PERMISSIONS.ASSIGNMENTS_MANAGE, PERMISSIONS.EXAMS_MANAGE),
  assignmentCtrl.createAssignment
);
router.get('/batches/:batchId/assignments', authenticate, requireFeature(FEATURE_FLAGS.assignments), assignmentCtrl.getBatchAssignments);
router.get('/assignments/:assignmentId', authenticate, requireFeature(FEATURE_FLAGS.assignments), assignmentCtrl.getAssignmentDetails);
router.put(
  '/assignments/:assignmentId',
  authenticate,
  requireFeature(FEATURE_FLAGS.assignments),
  requireAnyPermission(PERMISSIONS.ASSIGNMENTS_MANAGE, PERMISSIONS.EXAMS_MANAGE),
  assignmentCtrl.updateAssignment
);
router.delete(
  '/assignments/:assignmentId',
  authenticate,
  requireFeature(FEATURE_FLAGS.assignments),
  requireAnyPermission(PERMISSIONS.ASSIGNMENTS_MANAGE, PERMISSIONS.EXAMS_MANAGE),
  assignmentCtrl.deleteAssignment
);
router.post(
  '/assignments/:assignmentId/submit',
  authenticate,
  requireFeature(FEATURE_FLAGS.assignments),
  requirePermission(PERMISSIONS.ASSIGNMENTS_SUBMIT),
  assignmentCtrl.submitAssignment
);
router.get(
  '/assignments/:assignmentId/submissions',
  authenticate,
  requireFeature(FEATURE_FLAGS.assignments),
  requireAnyPermission(PERMISSIONS.ASSIGNMENTS_MANAGE, PERMISSIONS.EXAMS_MANAGE),
  assignmentCtrl.getAssignmentSubmissions
);
router.put(
  '/assignments/submissions/:submissionId/grade',
  authenticate,
  requireFeature(FEATURE_FLAGS.assignments),
  requireAnyPermission(PERMISSIONS.ASSIGNMENTS_MANAGE, PERMISSIONS.EXAMS_MANAGE),
  assignmentCtrl.gradeAssignmentSubmission
);
router.put(
  '/assignments/:assignmentId/grade/:submissionId',
  authenticate,
  requireFeature(FEATURE_FLAGS.assignments),
  requireAnyPermission(PERMISSIONS.ASSIGNMENTS_MANAGE, PERMISSIONS.EXAMS_MANAGE),
  assignmentCtrl.gradeAssignmentSubmission
);

// --- MARKSHEET & ACADEMIC TRANSCRIPT ROUTES ---
router.get('/batches/:batchId/marksheet', authenticate, marksheetCtrl.getBatchMarksheet);

// --- LIVE CLASS & FREE PUBLIC CLASSES ROUTES ---
router.get('/free-classes', requireFeature(FEATURE_FLAGS.freeClasses), liveCtrl.getFreePublicClasses);
router.get('/live-classes', authenticate, requireFeature(FEATURE_FLAGS.liveClasses), liveCtrl.getLiveClasses);
router.get('/live-classes/my', authenticate, requireFeature(FEATURE_FLAGS.liveClasses), liveCtrl.getStudentLiveClasses);
router.post('/live-classes/classroom-authorize', authenticate, requireFeature(FEATURE_FLAGS.liveClasses), liveCtrl.authorizeClassroomLiveJoin);
router.post(
  '/live-classes',
  authenticate,
  requireFeature(FEATURE_FLAGS.liveClasses),
  requirePermission(PERMISSIONS.LIVE_CLASSES_MANAGE),
  validateRequest(liveCtrl.createLiveClassSchema),
  liveCtrl.createLiveClass
);
router.put(
  '/live-classes/:id',
  authenticate,
  requireFeature(FEATURE_FLAGS.liveClasses),
  requirePermission(PERMISSIONS.LIVE_CLASSES_MANAGE),
  liveCtrl.updateLiveClass
);
router.delete(
  '/live-classes/:id',
  authenticate,
  requireFeature(FEATURE_FLAGS.liveClasses),
  requirePermission(PERMISSIONS.LIVE_CLASSES_MANAGE),
  liveCtrl.deleteLiveClass
);

// --- USER & AUDIT MANAGEMENT ROUTES ---
router.get(
  '/users/permissions-catalog',
  authenticate,
  requireFeature(FEATURE_FLAGS.userManagement),
  requireAnyPermission(PERMISSIONS.USERS_MANAGE, PERMISSIONS.PERMISSIONS_MANAGE),
  userAdminCtrl.getPermissionsCatalog
);
router.get(
  '/users',
  authenticate,
  requireFeature(FEATURE_FLAGS.userManagement),
  requireAnyPermission(PERMISSIONS.USERS_MANAGE, PERMISSIONS.PERMISSIONS_MANAGE),
  userAdminCtrl.getUsers
);
router.get(
  '/users/:id',
  authenticate,
  requireFeature(FEATURE_FLAGS.userManagement),
  requireAnyPermission(PERMISSIONS.USERS_MANAGE, PERMISSIONS.PERMISSIONS_MANAGE),
  userAdminCtrl.getUserById
);
router.put(
  '/users/:id/role',
  authenticate,
  requireFeature(FEATURE_FLAGS.userManagement),
  requirePermission(PERMISSIONS.PERMISSIONS_MANAGE),
  userAdminCtrl.updateUserRole
);
router.put(
  '/users/:id/link-students',
  authenticate,
  requireFeature(FEATURE_FLAGS.userManagement),
  requirePermission(PERMISSIONS.USERS_MANAGE),
  userAdminCtrl.linkGuardianStudents
);
router.post(
  '/users/create-staff',
  authenticate,
  requireFeature(FEATURE_FLAGS.userManagement),
  requirePermission(PERMISSIONS.USERS_MANAGE),
  userAdminCtrl.createStaffAccount
);
router.delete(
  '/users/:id',
  authenticate,
  requireFeature(FEATURE_FLAGS.userManagement),
  requirePermission(PERMISSIONS.USERS_MANAGE),
  userAdminCtrl.deleteUser
);
router.get('/guardian/overview', authenticate, guardianCtrl.getGuardianOverview);
router.get(
  '/audit-logs',
  authenticate,
  requireFeature(FEATURE_FLAGS.auditLogs),
  requirePermission(PERMISSIONS.AUDIT_LOGS_VIEW),
  userAdminCtrl.getAuditLogs
);

// --- JOB CIRCULAR ROUTES ---
// Public routes
router.get('/jobs', requireFeature(FEATURE_FLAGS.jobs), jobCtrl.getPublicJobPosts);
router.get('/jobs/categories', requireFeature(FEATURE_FLAGS.jobs), jobCtrl.getJobCategories);
router.get('/jobs/:slug', requireFeature(FEATURE_FLAGS.jobs), jobCtrl.getJobPostBySlug);

// Admin routes
router.get(
  '/admin/jobs',
  authenticate,
  requireFeature(FEATURE_FLAGS.jobs),
  requireAnyPermission(PERMISSIONS.JOBS_VIEW, PERMISSIONS.JOBS_MANAGE),
  jobCtrl.getAdminJobPosts
);
router.get('/admin/jobs/:id', authenticate, requireFeature(FEATURE_FLAGS.jobs), requireAnyPermission(PERMISSIONS.JOBS_VIEW, PERMISSIONS.JOBS_MANAGE), jobCtrl.getAdminJobPost);
router.post(
  '/admin/jobs',
  authenticate,
  requireFeature(FEATURE_FLAGS.jobs),
  requirePermission(PERMISSIONS.JOBS_MANAGE),
  validateRequest(jobCtrl.jobPostSchema),
  jobCtrl.createJobPost
);
router.put(
  '/admin/jobs/:id',
  authenticate,
  requireFeature(FEATURE_FLAGS.jobs),
  requirePermission(PERMISSIONS.JOBS_MANAGE),
  jobCtrl.updateJobPost
);
router.delete(
  '/admin/jobs/:id',
  authenticate,
  requirePermission(PERMISSIONS.JOBS_MANAGE),
  jobCtrl.deleteJobPost
);

// Admin Job Categories Management
router.post(
  '/admin/jobs/categories',
  authenticate,
  requirePermission(PERMISSIONS.JOBS_MANAGE),
  jobCtrl.createJobCategory
);
router.delete(
  '/admin/jobs/categories/:id',
  authenticate,
  requirePermission(PERMISSIONS.JOBS_MANAGE),
  jobCtrl.deleteJobCategory
);

// --- SYSTEM & SITE SETTINGS ROUTES ---
router.get('/settings', settingCtrl.getSiteSettings);
router.get('/admin/drive-cleanup', authenticate, requirePermission(PERMISSIONS.SETTINGS_MANAGE), driveCleanupCtrl.scanDriveCleanup);
router.get('/admin/database-usage', authenticate, requirePermission(PERMISSIONS.SETTINGS_MANAGE), databaseMonitorCtrl.getDatabaseUsage);
router.post('/admin/drive-cleanup/trash', authenticate, requirePermission(PERMISSIONS.SETTINGS_MANAGE), driveCleanupCtrl.trashUnusedDriveFiles);
router.put(
  '/admin/settings',
  authenticate,
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  settingCtrl.updateSiteSettings
);

export default router;
