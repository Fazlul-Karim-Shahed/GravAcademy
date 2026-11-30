import { Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Assignment, AssignmentSubmission, IAssignment } from '../models/Assignment';
import { Batch } from '../models/Batch';
import { Course } from '../models/Course';
import { Enrollment } from '../models/Enrollment';
import { User } from '../models/User';
import { AuthenticatedRequest } from '../middleware/auth';
import { ROLES, PERMISSIONS, hasUserPermission } from '../types/roles';
import { hasActiveStudentBatchAccess } from '../services/batchAccessService';
import { classroomLink, dispatchNotification, notifyAssignmentPublished, notifyBatchTeachers, notifyStudent } from '../services/classroomNotificationService';

// ==========================================
// Validation Schemas
// ==========================================
export const createAssignmentSchema = z.object({
  batchId: z.string().min(1, 'Batch ID is required'),
  title: z.string().min(2, 'Title must be at least 2 characters').max(200),
  description: z.string().default(''),
  totalMarks: z.number().min(1).default(100),
  passMarks: z.number().min(0).default(40),
  dueDate: z.string().datetime({ message: 'Valid dueDate ISO string is required' }),
  allowLateSubmission: z.boolean().default(false),
  latePenaltyPercent: z.number().min(0).max(100).default(0),
  attachmentUrl: z.string().optional().default(''),
  isPublished: z.boolean().default(true),
}).superRefine((data, ctx) => {
  if (data.passMarks > data.totalMarks) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['passMarks'], message: 'Pass marks cannot exceed total marks' });
  }
});

export const updateAssignmentSchema = z.object({
  title: z.string().min(2).max(200).optional(),
  description: z.string().optional(),
  totalMarks: z.number().min(1).optional(),
  passMarks: z.number().min(0).optional(),
  dueDate: z.string().datetime().optional(),
  allowLateSubmission: z.boolean().optional(),
  latePenaltyPercent: z.number().min(0).max(100).optional(),
  attachmentUrl: z.string().optional(),
  isPublished: z.boolean().optional(),
});

export const submitAssignmentSchema = z.object({
  submissionText: z.string().optional().default(''),
  fileUrl: z.string().optional().default(''),
  fileName: z.string().optional().default(''),
});

export const gradeAssignmentSchema = z.object({
  score: z.number().min(0, 'Score cannot be negative'),
  feedback: z.string().optional().default(''),
  annotatedFileUrl: z.string().optional().default(''),
  annotatedFileName: z.string().optional().default(''),
  status: z.enum(['evaluated', 'resubmit_requested']).default('evaluated'),
});

// ==========================================
// Access Helper
// ==========================================
async function verifyAssignmentBatchAccess(
  gravId: string,
  userRole: string,
  batchId: string,
  requireEnrolledStudent = false
) {
  if (userRole === ROLES.ADMIN || userRole === ROLES.SUPERADMIN) {
    return true;
  }

  if (userRole === ROLES.EMPLOYEE && !requireEnrolledStudent) {
    const emp = await User.findById(gravId).select('role customPermissions revokedPermissions').lean();
    return hasUserPermission(emp, PERMISSIONS.ASSIGNMENTS_MANAGE) || hasUserPermission(emp, PERMISSIONS.EXAMS_MANAGE);
  }

  const batch = await Batch.findById(batchId);
  if (!batch) return false;

  if (userRole === ROLES.TEACHER) {
    if (!requireEnrolledStudent) {
      if (batch.assignedTeachers && batch.assignedTeachers.length > 0) {
        return batch.assignedTeachers.some((id) => id.toString() === gravId.toString());
      }

      // When no teacher is assigned directly to the batch, only the parent
      // course instructors may manage its assignments. Never grant access to
      // every teacher as a fallback.
      const course = await Course.findById(batch.courseId).select('instructors').lean();
      return (course?.instructors || []).some((id: mongoose.Types.ObjectId) => id.toString() === gravId.toString());
    }
    return false;
  }

  if (userRole === ROLES.STUDENT) {
    const enrollment = await Enrollment.findOne({
      batchId,
      gravId: gravId,
      status: { $in: ['enrolled', 'completed'] },
    });
    const courseAccess = await Course.findById(batch.courseId).select('studentAccessMode studentAccessMonths');
    return !!enrollment && !!courseAccess && hasActiveStudentBatchAccess(batch, enrollment, courseAccess);
  }

  return false;
}

// ==========================================
// 1. Create Assignment (Teacher / Admin)
// ==========================================
export const createAssignment = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user;
    if (!user) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const data = createAssignmentSchema.parse(req.body);
    const hasAccess = await verifyAssignmentBatchAccess(
      user.role === ROLES.STUDENT ? user.gravId : user._id.toString(),
      user.role,
      data.batchId,
    );
    if (!hasAccess) {
      return res.status(403).json({ success: false, message: 'You do not have permission to manage assignments in this batch' });
    }

    const assignment = await Assignment.create({
      batchId: new mongoose.Types.ObjectId(data.batchId),
      title: data.title,
      description: data.description,
      totalMarks: data.totalMarks,
      passMarks: data.passMarks,
      dueDate: new Date(data.dueDate),
      allowLateSubmission: data.allowLateSubmission,
      latePenaltyPercent: data.latePenaltyPercent,
      attachmentUrl: data.attachmentUrl,
      isPublished: data.isPublished,
      createdBy: user._id,
    });

    if (assignment.isPublished) dispatchNotification(notifyAssignmentPublished(assignment));

    return res.status(201).json({
      success: true,
      message: 'Assignment created successfully',
      data: assignment,
    });
  } catch (error: any) {
    console.error('createAssignment error:', error);
    return res.status(400).json({ success: false, message: error.message || 'Failed to create assignment' });
  }
};

// ==========================================
// 2. Get Assignments for a Batch
// ==========================================
export const getBatchAssignments = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user;
    if (!user) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const { batchId } = req.params;
    if (!batchId) return res.status(400).json({ success: false, message: 'Batch ID is required' });

    const hasAccess = await verifyAssignmentBatchAccess(user.role === ROLES.STUDENT ? user.gravId : user._id.toString(), user.role, batchId);
    if (!hasAccess) {
      return res.status(403).json({ success: false, message: 'You do not have access to this batch' });
    }

    const filter: any = { batchId: new mongoose.Types.ObjectId(batchId) };
    if (user.role === ROLES.STUDENT) {
      filter.isPublished = true;
    }

    const assignments = await Assignment.find(filter)
      .populate('createdBy', 'name email avatarUrl role')
      .sort({ dueDate: 1, createdAt: -1 })
      .lean();

    // If student, attach their personal submission status
    if (user.role === ROLES.STUDENT) {
      const assignmentIds = assignments.map((a) => a._id);
      const studentSubmissions = await AssignmentSubmission.find({
        assignmentId: { $in: assignmentIds },
        gravId: user.gravId,
      }).lean();

      const subMap = new Map();
      studentSubmissions.forEach((s) => subMap.set(s.assignmentId.toString(), s));

      const enriched = assignments.map((a) => ({
        ...a,
        mySubmission: subMap.get(a._id.toString()) || null,
      }));

      return res.json({ success: true, count: enriched.length, data: enriched });
    }

    // For Teacher / Admin: attach submission counts
    const assignmentIds = assignments.map((a) => a._id);
    const submissions = await AssignmentSubmission.find({
      assignmentId: { $in: assignmentIds },
    }).lean();

    const countsMap = new Map<string, { total: number; evaluated: number }>();
    submissions.forEach((s) => {
      const k = s.assignmentId.toString();
      const current = countsMap.get(k) || { total: 0, evaluated: 0 };
      current.total += 1;
      if (s.isEvaluated) current.evaluated += 1;
      countsMap.set(k, current);
    });

    const enriched = assignments.map((a) => ({
      ...a,
      submissionStats: countsMap.get(a._id.toString()) || { total: 0, evaluated: 0 },
    }));

    return res.json({ success: true, count: enriched.length, data: enriched });
  } catch (error: any) {
    console.error('getBatchAssignments error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to fetch assignments' });
  }
};

// ==========================================
// 3. Get Single Assignment Details
// ==========================================
export const getAssignmentDetails = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user;
    if (!user) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const { assignmentId } = req.params;
    const assignment = await Assignment.findById(assignmentId)
      .populate('createdBy', 'name email avatarUrl role')
      .lean();

    if (!assignment) {
      return res.status(404).json({ success: false, message: 'Assignment not found' });
    }

    const hasAccess = await verifyAssignmentBatchAccess(
      user.role === ROLES.STUDENT ? user.gravId : user._id.toString(),
      user.role,
      assignment.batchId.toString()
    );
    if (!hasAccess) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    if (user.role === ROLES.STUDENT && !assignment.isPublished) {
      return res.status(404).json({ success: false, message: 'Assignment not found' });
    }

    let mySubmission = null;
    if (user.role === ROLES.STUDENT) {
      mySubmission = await AssignmentSubmission.findOne({
        assignmentId: assignment._id,
        gravId: user.gravId,
      }).lean();
    }

    return res.json({
      success: true,
      data: {
        ...assignment,
        mySubmission,
      },
    });
  } catch (error: any) {
    console.error('getAssignmentDetails error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to fetch assignment details' });
  }
};

// ==========================================
// 4. Update Assignment (Teacher / Admin)
// ==========================================
export const updateAssignment = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user;
    if (!user) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const { assignmentId } = req.params;
    const assignment = await Assignment.findById(assignmentId);
    if (!assignment) {
      return res.status(404).json({ success: false, message: 'Assignment not found' });
    }

    const hasAccess = await verifyAssignmentBatchAccess(
      user._id.toString(),
      user.role,
      assignment.batchId.toString()
    );
    if (!hasAccess) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    const data = updateAssignmentSchema.parse(req.body);
    const wasPublished = assignment.isPublished;
    const nextTotalMarks = data.totalMarks ?? assignment.totalMarks;
    const nextPassMarks = data.passMarks ?? assignment.passMarks;
    if (nextPassMarks > nextTotalMarks) {
      return res.status(400).json({ success: false, message: 'Pass marks cannot exceed total marks' });
    }
    if (data.title) assignment.title = data.title;
    if (data.description !== undefined) assignment.description = data.description;
    if (data.totalMarks !== undefined) assignment.totalMarks = data.totalMarks;
    if (data.passMarks !== undefined) assignment.passMarks = data.passMarks;
    if (data.dueDate) assignment.dueDate = new Date(data.dueDate);
    if (data.allowLateSubmission !== undefined) assignment.allowLateSubmission = data.allowLateSubmission;
    if (data.latePenaltyPercent !== undefined) assignment.latePenaltyPercent = data.latePenaltyPercent;
    if (data.attachmentUrl !== undefined) assignment.attachmentUrl = data.attachmentUrl;
    if (data.isPublished !== undefined) assignment.isPublished = data.isPublished;

    await assignment.save();
    if (!wasPublished && assignment.isPublished) dispatchNotification(notifyAssignmentPublished(assignment));
    return res.json({ success: true, message: 'Assignment updated successfully', data: assignment });
  } catch (error: any) {
    console.error('updateAssignment error:', error);
    return res.status(400).json({ success: false, message: error.message || 'Failed to update assignment' });
  }
};

// ==========================================
// 5. Delete Assignment (Teacher / Admin)
// ==========================================
export const deleteAssignment = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user;
    if (!user) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const { assignmentId } = req.params;
    const assignment = await Assignment.findById(assignmentId);
    if (!assignment) {
      return res.status(404).json({ success: false, message: 'Assignment not found' });
    }

    const hasAccess = await verifyAssignmentBatchAccess(
      user._id.toString(),
      user.role,
      assignment.batchId.toString()
    );
    if (!hasAccess) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    await AssignmentSubmission.deleteMany({ assignmentId: assignment._id });
    await assignment.deleteOne();

    return res.json({ success: true, message: 'Assignment deleted successfully' });
  } catch (error: any) {
    console.error('deleteAssignment error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to delete assignment' });
  }
};

// ==========================================
// 6. Submit Assignment (Student Only)
// ==========================================
export const submitAssignment = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user;
    if (!user || user.role !== ROLES.STUDENT) {
      return res.status(403).json({ success: false, message: 'Only students can submit assignments' });
    }

    const { assignmentId } = req.params;
    const assignment = await Assignment.findById(assignmentId);
    if (!assignment) {
      return res.status(404).json({ success: false, message: 'Assignment not found' });
    }

    if (!assignment.isPublished) {
      return res.status(400).json({ success: false, message: 'This assignment is not currently open' });
    }

    // Security: Student MUST be enrolled in this batch
    const isEnrolled = await verifyAssignmentBatchAccess(
      user.gravId,
      user.role,
      assignment.batchId.toString(),
      true
    );
    if (!isEnrolled) {
      return res.status(403).json({
        success: false,
        message: 'Security Violation: Only enrolled students in this batch are permitted to submit',
      });
    }

    const now = new Date();
    const isOverdue = now.getTime() > new Date(assignment.dueDate).getTime();

    // Check if late submission is prohibited
    if (isOverdue && !assignment.allowLateSubmission) {
      return res.status(400).json({
        success: false,
        message: 'Submission deadline has passed. Late submissions are not permitted for this assignment.',
      });
    }

    const data = submitAssignmentSchema.parse(req.body);
    if (!data.submissionText?.trim() && !data.fileUrl?.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Please provide submission text notes or upload a file document',
      });
    }

    // Check existing submission
    let submission = await AssignmentSubmission.findOne({
      assignmentId: assignment._id,
      gravId: user.gravId,
    });

    if (submission && submission.isEvaluated && submission.status !== 'resubmit_requested') {
      return res.status(400).json({
        success: false,
        message: 'This assignment has already been evaluated and finalized by the teacher.',
      });
    }

    if (!submission) {
      submission = new AssignmentSubmission({
        assignmentId: assignment._id,
        batchId: assignment.batchId,
        gravId: user.gravId,
        submissionText: data.submissionText,
        fileUrl: data.fileUrl,
        fileName: data.fileName,
        submittedAt: now,
        isLate: isOverdue,
        status: 'submitted',
      });
    } else {
      submission.submissionText = data.submissionText || submission.submissionText;
      submission.fileUrl = data.fileUrl || submission.fileUrl;
      submission.fileName = data.fileName || submission.fileName;
      submission.submittedAt = now;
      submission.isLate = isOverdue;
      // A corrected submission becomes pending again; it is not a final grade.
      submission.isEvaluated = false;
      submission.score = undefined;
      submission.rawScore = undefined;
      submission.evaluatedBy = undefined;
      submission.evaluatedAt = undefined;
      submission.status = 'submitted';
    }

    try {
      await submission.save();
    } catch (error: any) {
      if (error?.code !== 11000) throw error;
      // Another tab created the single allowed record between find and save.
      const concurrent = await AssignmentSubmission.findOne({ assignmentId: assignment._id, gravId: user.gravId });
      if (!concurrent) throw error;
      if (concurrent.isEvaluated && concurrent.status !== 'resubmit_requested') {
        return res.status(400).json({ success: false, message: 'This assignment has already been evaluated and finalized by the teacher.' });
      }
      concurrent.submissionText = data.submissionText || concurrent.submissionText;
      concurrent.fileUrl = data.fileUrl || concurrent.fileUrl;
      concurrent.fileName = data.fileName || concurrent.fileName;
      concurrent.submittedAt = now;
      concurrent.isLate = isOverdue;
      concurrent.isEvaluated = false;
      concurrent.score = undefined;
      concurrent.rawScore = undefined;
      concurrent.evaluatedBy = undefined;
      concurrent.evaluatedAt = undefined;
      concurrent.status = 'submitted';
      await concurrent.save();
      submission = concurrent;
    }

    dispatchNotification(notifyStudent(user.gravId, `অ্যাসাইনমেন্ট জমা হয়েছে: ${assignment.title}`,
      `আপনার "${assignment.title}" অ্যাসাইনমেন্ট জমা হয়েছে।\n${classroomLink(assignment.batchId.toString(), `/assignments/${assignment._id}`)}`));
    dispatchNotification(notifyBatchTeachers(assignment.batchId.toString(), `অ্যাসাইনমেন্ট জমা: ${assignment.title}`,
      `${user.name} "${assignment.title}" অ্যাসাইনমেন্ট জমা দিয়েছে।\n${classroomLink(assignment.batchId.toString(), `/assignments/${assignment._id}/submissions`)}`));

    return res.status(200).json({
      success: true,
      message: isOverdue
        ? 'Assignment submitted (Marked as Late Submission)'
        : 'Assignment submitted successfully',
      data: submission,
    });
  } catch (error: any) {
    console.error('submitAssignment error:', error);
    return res.status(400).json({ success: false, message: error.message || 'Failed to submit assignment' });
  }
};

// ==========================================
// 7. Get Submissions for Assignment (Teacher / Admin)
// ==========================================
export const getAssignmentSubmissions = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user;
    if (!user) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const { assignmentId } = req.params;
    const assignment = await Assignment.findById(assignmentId);
    if (!assignment) {
      return res.status(404).json({ success: false, message: 'Assignment not found' });
    }

    const hasAccess = await verifyAssignmentBatchAccess(
      user._id.toString(),
      user.role,
      assignment.batchId.toString()
    );
    if (!hasAccess) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    const submissions = await AssignmentSubmission.find({ assignmentId: assignment._id })
      .populate('evaluatedBy', 'name email')
      .sort({ submittedAt: -1 })
      .lean();
    const submissionGravIds = submissions.map((submission) => submission.gravId).filter(Boolean);
    const students = await User.find({ gravId: { $in: submissionGravIds }, role: ROLES.STUDENT })
      .select('name email phone avatarUrl gravId')
      .lean();
    const studentMap = new Map(students.map((student) => [student.gravId, student]));
    const enrichedSubmissions = submissions.map((submission) => ({
      ...submission,
      gravId: studentMap.get(submission.gravId) || { gravId: submission.gravId },
    }));

    return res.json({
      success: true,
      assignment: {
        _id: assignment._id,
        title: assignment.title,
        totalMarks: assignment.totalMarks,
        passMarks: assignment.passMarks,
        dueDate: assignment.dueDate,
      },
      count: submissions.length,
      data: enrichedSubmissions,
    });
  } catch (error: any) {
    console.error('getAssignmentSubmissions error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to fetch submissions' });
  }
};

// ==========================================
// 8. Grade / Evaluate Submission (Teacher / Admin)
// ==========================================
export const gradeAssignmentSubmission = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user;
    if (!user) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const { submissionId } = req.params;
    const submission = await AssignmentSubmission.findById(submissionId).populate('assignmentId');
    if (!submission) {
      return res.status(404).json({ success: false, message: 'Submission record not found' });
    }

    const assignment = submission.assignmentId as unknown as IAssignment;
    const hasAccess = await verifyAssignmentBatchAccess(
      user._id.toString(),
      user.role,
      submission.batchId.toString()
    );
    if (!hasAccess) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    const data = gradeAssignmentSchema.parse(req.body);

    if (data.score > assignment.totalMarks) {
      return res.status(400).json({
        success: false,
        message: `Score (${data.score}) cannot exceed assignment total marks (${assignment.totalMarks})`,
      });
    }

    const isResubmitRequest = data.status === 'resubmit_requested';
    const penaltyPercent = submission.isLate ? Number(assignment.latePenaltyPercent || 0) : 0;
    const penalizedScore = penaltyPercent > 0
      ? Math.round(data.score * (1 - penaltyPercent / 100) * 100) / 100
      : data.score;
    submission.rawScore = isResubmitRequest ? undefined : data.score;
    submission.score = isResubmitRequest ? undefined : Math.max(0, penalizedScore);
    submission.feedback = data.feedback;
    if (data.annotatedFileUrl) {
      submission.annotatedFileUrl = data.annotatedFileUrl;
      submission.annotatedFileName = data.annotatedFileName || 'evaluated_script.png';
    }
    submission.isEvaluated = !isResubmitRequest;
    submission.evaluatedBy = isResubmitRequest ? undefined : user._id;
    submission.evaluatedAt = isResubmitRequest ? undefined : new Date();
    submission.status = data.status;

    await submission.save();

    dispatchNotification(notifyStudent(submission.gravId, `অ্যাসাইনমেন্ট মূল্যায়ন: ${assignment.title}`,
      `"${assignment.title}" অ্যাসাইনমেন্টের মূল্যায়ন ${submission.status === 'resubmit_requested' ? 'সংশোধনের জন্য ফেরত দেওয়া হয়েছে' : 'সম্পন্ন হয়েছে'}।\n${classroomLink(submission.batchId.toString(), `/assignments/${assignment._id}`)}`));

    return res.json({
      success: true,
      message: 'Assignment graded successfully',
      data: submission,
    });
  } catch (error: any) {
    console.error('gradeAssignmentSubmission error:', error);
    return res.status(400).json({ success: false, message: error.message || 'Failed to evaluate submission' });
  }
};
