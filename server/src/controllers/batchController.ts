import { Request, Response } from 'express';
import { z } from 'zod';
import mongoose from 'mongoose';
import { Batch } from '../models/Batch';
import { Course } from '../models/Course';
import { Module, Section, Lesson } from '../models/ContentHierarchy';
import { FileAsset } from '../models/FileAsset';
import { AuditLog } from '../models/AuditLog';
import { AuthenticatedRequest } from '../middleware/auth';
import {
  addGoogleMeetCohosts,
  createCalendarMeetEvent,
  createGoogleMeetSpace,
  deleteBatchCalendarEvents,
  getBatchEventIds,
  syncBatchCalendarEvent,
} from '../services/googleMeetService';
import { User } from '../models/User';
import { getEffectivePermissions, PERMISSIONS } from '../types/roles';

import { Enrollment } from '../models/Enrollment';
import { addCalendarMonths, hasActiveStudentBatchAccess } from '../services/batchAccessService';

export const scheduleSlotSchema = z.object({
  day: z.enum(['saturday', 'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday']),
  startTime: z.string().min(1),
  endTime: z.string().optional(),
  topic: z.string().optional(),
});

export const createBatchSchema = z.object({
  name: z.string().min(2).max(120),
  courseId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid Course ID'),
  status: z.enum(['draft', 'upcoming', 'active', 'completed', 'archived']).optional(),
  startDate: z.string().date(),
  enrollmentOpenDate: z.string().datetime().optional(),
  enrollmentCloseDate: z.string().datetime().optional(),
  capacity: z.number().min(0).optional(),
  scheduleText: z.string().optional(),
  meetingUrl: z.string().optional(),
  weeklySchedule: z.array(scheduleSlotSchema).optional(),
  // CRITICAL FEATURE: Copy content from an existing batch
  copyFromBatchId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid Source Batch ID').optional(),
});

/**
 * List batches for a course
 */
export const getBatches = async (req: Request, res: Response) => {
  try {
    const { courseId, status, teacherId } = req.query;
    const filter: any = {};

    if (teacherId && mongoose.Types.ObjectId.isValid(teacherId as string)) {
      const teacherObjId = new mongoose.Types.ObjectId(teacherId as string);
      // Find all courses where this teacher is an assigned instructor
      const teacherCourses = await Course.find({ instructors: teacherObjId }).select('_id');
      const teacherCourseIds = teacherCourses.map((c) => c._id);

      filter.$or = [
        { assignedTeachers: teacherObjId },
        { courseId: { $in: teacherCourseIds } },
      ];
    }

    if (courseId) {
      if (mongoose.Types.ObjectId.isValid(courseId as string)) {
        filter.courseId = courseId;
      } else {
        // Find course by slug first
        const foundCourse = await Course.findOne({ slug: courseId });
        if (foundCourse) {
          filter.courseId = foundCourse._id;
        } else {
          return res.status(200).json({ success: true, count: 0, data: [] });
        }
      }
    }
    if (status) filter.status = status;

    const batches = await Batch.find(filter)
      .populate('courseId', 'title slug gradeLevel subject courseFee regularPrice discountPrice')
      .populate('assignedTeachers', 'name email')
      .sort({ createdAt: -1 })
      .lean();

    // Attach enrolledStudentCount to each batch
    const batchIds = batches.map((b) => b._id);
    const countAgg = await Enrollment.aggregate([
      {
        $match: {
          batchId: { $in: batchIds },
          status: { $in: ['enrolled', 'completed'] },
        },
      },
      {
        $group: {
          _id: '$batchId',
          count: { $sum: 1 },
        },
      },
    ]);

    const countMap = new Map<string, number>();
    countAgg.forEach((item) => {
      countMap.set(item._id.toString(), item.count);
    });

    const enrichedBatches = batches.map((b) => ({
      ...b,
      enrolledStudentCount: countMap.get(b._id.toString()) || 0,
    }));

    return res.status(200).json({ success: true, count: enrichedBatches.length, data: enrichedBatches });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to fetch batches' });
  }
};

/**
 * Get Single Batch Details
 */
export const getBatchById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid Batch ID' });
    }
    const batch = await Batch.findById(id)
      .populate('courseId', 'title slug gradeLevel subject')
      .populate('assignedTeachers', 'name email');

    if (!batch) {
      return res.status(404).json({ success: false, message: 'Batch not found' });
    }

    return res.status(200).json({ success: true, data: batch });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to fetch batch details' });
  }
};

/**
 * Get Batch Details along with full Content Hierarchy
 */
export const getBatchHierarchy = async (req: Request, res: Response) => {
  try {
    const { batchId } = req.params;

    const batch = await Batch.findById(batchId).populate('courseId', 'title slug gradeLevel subject studentAccessMode studentAccessMonths');
    if (!batch) {
      return res.status(404).json({ success: false, message: 'Batch not found' });
    }

    // Keep public curriculum previews available, but enforce expiry for logged-in students.
    const currentUser = (req as AuthenticatedRequest).user;
    if (currentUser?.role === 'student') {
      const enrollment = await Enrollment.findOne({
        gravId: currentUser.gravId,
        batchId,
        status: { $in: ['enrolled', 'completed'] },
      });
      const courseAccess = batch.courseId as any;
      if (!enrollment || !courseAccess || !hasActiveStudentBatchAccess(batch, enrollment, courseAccess)) {
        return res.status(403).json({ success: false, message: 'এই batch-এর access period শেষ হয়েছে।' });
      }
    }

    // Let the server make the edit decision so the client never has to guess
    // whether assignedTeachers is populated IDs or plain ObjectIds.
    let canManageCurriculum = currentUser?.role === 'admin' || currentUser?.role === 'superadmin';
    if (!canManageCurriculum && currentUser?.role === 'employee') {
      canManageCurriculum = getEffectivePermissions(currentUser.role, currentUser.customPermissions, currentUser.revokedPermissions).includes(PERMISSIONS.LESSONS_MANAGE);
    }
    if (!canManageCurriculum && currentUser?.role === 'teacher') {
      const assignedTeachers = batch.assignedTeachers || [];
      if (assignedTeachers.length) {
        canManageCurriculum = assignedTeachers.some((teacherId) => teacherId.toString() === currentUser._id.toString());
      } else {
        const courseId = (batch.courseId as any)?._id || batch.courseId;
        const course = await Course.findById(courseId).select('instructors').lean();
        canManageCurriculum = (course?.instructors || []).some((teacherId) => teacherId.toString() === currentUser._id.toString());
      }
    }

    // Fetch all Modules, Sections, and Lessons for this batch, sorted by order
    const modules = await Module.find({ batchId }).sort({ order: 1 }).lean();
    const sections = await Section.find({ batchId }).sort({ order: 1 }).lean();
    const lessons = await Lesson.find({ batchId })
      .populate('resources.fileAssetId', 'originalName mimeType sizeBytes googleDriveFileId')
      .sort({ order: 1 })
      .lean();

    // Assemble nested structure
    const structuredModules = modules.map((mod) => {
      const modSections = sections.filter((s) => s.moduleId.toString() === mod._id.toString());
      const modLessonsDirect = lessons.filter(
        (l) => l.moduleId.toString() === mod._id.toString() && !l.sectionId
      );

      const assembledSections = modSections.map((sec) => ({
        ...sec,
        lessons: lessons.filter((l) => l.sectionId?.toString() === sec._id.toString()),
      }));

      return {
        ...mod,
        directLessons: modLessonsDirect,
        sections: assembledSections,
      };
    });

    return res.status(200).json({
      success: true,
      data: {
        batch,
        modules: structuredModules,
        canManageCurriculum,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to fetch batch hierarchy' });
  }
};

/**
 * CRITICAL FEATURE: Create Batch with Optional Independent Content Hierarchy Duplication
 */
export const createBatch = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const {
      name,
      courseId,
      status,
      startDate,
      enrollmentOpenDate,
      enrollmentCloseDate,
      capacity,
      scheduleText,
      meetingUrl,
      weeklySchedule,
      copyFromBatchId,
    } = req.body;

    const finalMeetingUrl = meetingUrl && meetingUrl.trim().length > 0 ? meetingUrl.trim() : '';

    // 1. Create the new destination Batch record
    const course = await Course.findById(courseId).select('durationMonths instructors');
    if (!course) return res.status(404).json({ success: false, message: 'Course পাওয়া যায়নি।' });
    if (!course.durationMonths) return res.status(400).json({ success: false, message: 'আগে course edit করে মেয়াদ (মাস) নির্ধারণ করুন।' });
    if (copyFromBatchId && !(await Batch.exists({ _id: copyFromBatchId }))) {
      return res.status(404).json({ success: false, message: 'Source batch not found for copying' });
    }
    const normalizedStartDate = new Date(`${startDate}T00:00:00.000Z`);
    const calculatedEndDate = addCalendarMonths(normalizedStartDate, course.durationMonths);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

    const newBatch = await Batch.create({
      name,
      courseId,
      status: status || (startDate > today ? 'upcoming' : 'active'),
      startDate: normalizedStartDate,
      durationMonths: course.durationMonths,
      endDate: calculatedEndDate,
      enrollmentOpenDate,
      enrollmentCloseDate,
      capacity,
      scheduleText,
      meetingUrl: finalMeetingUrl,
      weeklySchedule: Array.isArray(weeklySchedule) ? weeklySchedule : [],
      sourceBatchId: copyFromBatchId ? new mongoose.Types.ObjectId(copyFromBatchId) : undefined,
    });

    // Every batch must have a Google Meet room unless a manual Meet URL was supplied.
    // Prefer Google Calendar Meet event (so invited staff/students can join directly
    // with their matching Gmail) and fall back to Meet space if Calendar scope isn't enabled.
    if (!finalMeetingUrl) {
      try {
        const teacherIds = [
          ...(newBatch.assignedTeachers || []),
          ...(course.instructors || []),
        ];
        const [instructors, administrators] = await Promise.all([
          teacherIds.length
            ? User.find({ _id: { $in: teacherIds }, role: 'teacher', status: { $nin: ['suspended', 'deactivated'] } }).select('email').lean()
            : Promise.resolve([]),
          User.find({ role: { $in: ['admin', 'superadmin'] }, status: { $nin: ['suspended', 'deactivated'] } }).select('email').lean(),
        ]);
        const staffEmails = [...instructors, ...administrators]
          .map((user) => user.email)
          .filter((email): email is string => Boolean(email));

        try {
          const calMeet = await createCalendarMeetEvent(
            newBatch.name,
            staffEmails,
            newBatch.startDate,
            newBatch.endDate,
            newBatch.weeklySchedule,
          );
          newBatch.meetingUrl = calMeet.meetingUri;
          newBatch.googleCalendarEventId = calMeet.eventId;
          newBatch.googleCalendarEventIds = calMeet.eventIds;
          await newBatch.save();
        } catch (calError) {
          console.warn('[Google Calendar] Falling back to Meet space:', calError instanceof Error ? calError.message : calError);
          const meetSpace = await createGoogleMeetSpace();
          newBatch.meetingUrl = meetSpace.meetingUri;
          newBatch.googleMeetSpaceName = meetSpace.spaceName;
          await newBatch.save();
          if (staffEmails.length) {
            void addGoogleMeetCohosts(meetSpace.spaceName, staffEmails);
          }
        }
      } catch (meetError) {
        await Batch.findByIdAndDelete(newBatch._id);
        console.error('[Google Meet] Batch room creation failed:', meetError instanceof Error ? meetError.message : meetError);
        return res.status(502).json({ success: false, message: 'Google Meet room তৈরি করা যায়নি। আবার চেষ্টা করুন।' });
      }
    }

    // 2. If copyFromBatchId is provided, perform deep independent duplication
    if (copyFromBatchId) {
      const sourceBatch = await Batch.findById(copyFromBatchId);
      if (!sourceBatch) {
        return res.status(404).json({ success: false, message: 'Source batch not found for copying' });
      }

      // Fetch all content of source batch in order
      const sourceModules = await Module.find({ batchId: copyFromBatchId }).sort({ order: 1 });
      const sourceSections = await Section.find({ batchId: copyFromBatchId }).sort({ order: 1 });
      const sourceLessons = await Lesson.find({ batchId: copyFromBatchId }).sort({ order: 1 });

      // ID mapping from Source ID -> Destination ID to maintain parent-child links
      const moduleMap = new Map<string, mongoose.Types.ObjectId>();
      const sectionMap = new Map<string, mongoose.Types.ObjectId>();

      // A. Clone Modules
      for (const srcMod of sourceModules) {
        const clonedMod = await Module.create({
          batchId: newBatch._id,
          title: srcMod.title,
          order: srcMod.order,
          isPublished: srcMod.isPublished,
        });
        moduleMap.set(srcMod._id.toString(), clonedMod._id as mongoose.Types.ObjectId);
      }

      // B. Clone Sections
      for (const srcSec of sourceSections) {
        const destModId = moduleMap.get(srcSec.moduleId.toString());
        if (!destModId) continue;

        const clonedSec = await Section.create({
          batchId: newBatch._id,
          moduleId: destModId,
          title: srcSec.title,
          order: srcSec.order,
        });
        sectionMap.set(srcSec._id.toString(), clonedSec._id as mongoose.Types.ObjectId);
      }

      // C. Clone Lessons & Resource References
      for (const srcLesson of sourceLessons) {
        const destModId = moduleMap.get(srcLesson.moduleId.toString());
        if (!destModId) continue;

        const destSecId = srcLesson.sectionId
          ? sectionMap.get(srcLesson.sectionId.toString())
          : undefined;

        // Duplicate lesson with isolated record
        // Reuse immutable FileAsset references and increment reference count
        const clonedResources = [];
        for (const resItem of srcLesson.resources) {
          if (resItem.fileAssetId) {
            await FileAsset.findByIdAndUpdate(resItem.fileAssetId, {
              $inc: { referenceCount: 1 },
            });
          }
          clonedResources.push({
            title: resItem.title,
            type: resItem.type,
            fileAssetId: resItem.fileAssetId,
            externalUrl: resItem.externalUrl,
          });
        }

        await Lesson.create({
          batchId: newBatch._id,
          moduleId: destModId,
          sectionId: destSecId,
          title: srcLesson.title,
          order: srcLesson.order,
          description: srcLesson.description,
          youtubeVideoId: srcLesson.youtubeVideoId,
          videoDurationSeconds: srcLesson.videoDurationSeconds,
          resources: clonedResources,
          isPublished: srcLesson.isPublished,
        });
      }

      // Audit Log for Duplication
      await AuditLog.create({
        actorId: req.user?._id,
        actorEmail: req.user?.email,
        action: 'BATCH_DUPLICATE',
        resourceType: 'Batch',
        resourceId: newBatch._id.toString(),
        metadata: {
          sourceBatchId: copyFromBatchId,
          sourceBatchName: sourceBatch.name,
          newBatchName: newBatch.name,
          modulesCopied: sourceModules.length,
          lessonsCopied: sourceLessons.length,
        },
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });
    }

    return res.status(201).json({
      success: true,
      message: copyFromBatchId
        ? 'Batch created with cloned content hierarchy successfully'
        : 'Empty batch created successfully',
      data: newBatch,
    });
  } catch (error: any) {
    console.error('Batch creation error:', error);
    return res.status(500).json({ success: false, message: 'Failed to create batch' });
  }
};

/**
 * Update Batch (Name, Schedule, Fee, Capacity, Status, CourseId)
 */
export const updateBatch = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { name, courseId, status, scheduleText, weeklySchedule, capacity } = req.body;

    const batch = await Batch.findById(id);
    if (!batch) {
      return res.status(404).json({ success: false, message: 'Batch not found' });
    }

    if (name !== undefined) batch.name = name;
    if (courseId !== undefined && !mongoose.Types.ObjectId.isValid(courseId)) return res.status(400).json({ success: false, message: 'Course নির্বাচন সঠিক নয়।' });
    if (courseId !== undefined) batch.courseId = courseId;
    if (status !== undefined && !['draft', 'upcoming', 'active', 'completed', 'archived'].includes(status)) return res.status(400).json({ success: false, message: 'Status নির্বাচন সঠিক নয়।' });
    if (scheduleText !== undefined) batch.scheduleText = scheduleText;
    if (req.body.meetingUrl !== undefined) batch.meetingUrl = req.body.meetingUrl;
    if (weeklySchedule !== undefined && Array.isArray(weeklySchedule)) {
      batch.weeklySchedule = weeklySchedule;
    }
    if (capacity !== undefined) batch.capacity = Number(capacity);
    if (req.body.assignedTeachers !== undefined && Array.isArray(req.body.assignedTeachers)) {
      batch.assignedTeachers = req.body.assignedTeachers;
    }

    const incomingStartDate = req.body.startDate;
    const effectiveStartDate =
      incomingStartDate !== undefined
        ? incomingStartDate
        : batch.startDate?.toISOString().slice(0, 10);
    if (
      typeof effectiveStartDate !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(effectiveStartDate) ||
      Number.isNaN(Date.parse(`${effectiveStartDate}T00:00:00.000Z`)) ||
      new Date(`${effectiveStartDate}T00:00:00.000Z`).toISOString().slice(0, 10) !== effectiveStartDate
    ) {
      return res.status(400).json({ success: false, message: 'Batch-এর শুরুর তারিখ দিতে হবে।' });
    }
    const course = await Course.findById(batch.courseId).select('durationMonths');
    if (!course) return res.status(404).json({ success: false, message: 'Course পাওয়া যায়নি।' });
    if (!course.durationMonths) return res.status(400).json({ success: false, message: 'আগে course edit করে মেয়াদ (মাস) নির্ধারণ করুন।' });
    const previousStartDate = batch.startDate?.toISOString().slice(0, 10);
    batch.startDate = new Date(`${effectiveStartDate}T00:00:00.000Z`);
    batch.durationMonths = course.durationMonths;
    batch.endDate = addCalendarMonths(batch.startDate, course.durationMonths);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    if (status !== undefined) batch.status = status;
    else if (previousStartDate !== effectiveStartDate) batch.status = effectiveStartDate > today ? 'upcoming' : 'active';
    await batch.save();
    let responseBatch = batch;
    if (getBatchEventIds(batch).length) {
      const syncResult = await syncBatchCalendarEvent(batch._id.toString());
      if (syncResult.synced && syncResult.eventIds) {
        batch.googleCalendarEventId = syncResult.eventIds[0] || undefined;
        batch.googleCalendarEventIds = syncResult.eventIds;
        if (syncResult.meetingUrl) batch.meetingUrl = syncResult.meetingUrl;
        responseBatch = batch;
      }
    }

    return res.status(200).json({
      success: true,
      message: 'Batch updated successfully',
      data: responseBatch,
    });
  } catch (error: any) {
    console.error('Batch update error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update batch' });
  }
};

export const regenerateBatchMeetLink = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const batch = await Batch.findById(id);
    if (!batch) {
      return res.status(404).json({ success: false, message: 'Batch not found' });
    }

    const course = await Course.findById(batch.courseId).select('instructors').lean();
    const teacherIds = [
      ...(batch.assignedTeachers || []),
      ...(course?.instructors || []),
    ];

    const [teachers, admins, enrollments] = await Promise.all([
      teacherIds.length
        ? User.find({ _id: { $in: teacherIds }, role: 'teacher', status: { $nin: ['suspended', 'deactivated'] } }).select('email').lean()
        : Promise.resolve([]),
      User.find({ role: { $in: ['admin', 'superadmin'] }, status: { $nin: ['suspended', 'deactivated'] } }).select('email').lean(),
      Enrollment.find({ batchId: batch._id, status: { $in: ['enrolled', 'completed'] } }).select('gravId').lean(),
    ]);

    const gravIds = enrollments.map((e) => e.gravId).filter(Boolean);
    const students = gravIds.length
      ? await User.find({ gravId: { $in: gravIds }, status: { $nin: ['suspended', 'deactivated'] } }).select('email').lean()
      : [];

    const attendeeEmails = [...teachers, ...admins, ...students]
      .map((u) => u.email)
      .filter((email): email is string => Boolean(email));

    const oldEventIds = getBatchEventIds(batch);
    let obsoleteEventIds: string[] = [];

    try {
      const calMeet = await createCalendarMeetEvent(
        batch.name,
        attendeeEmails,
        batch.startDate,
        batch.endDate,
        batch.weeklySchedule,
      );
      batch.meetingUrl = calMeet.meetingUri;
      batch.googleCalendarEventId = calMeet.eventId;
      batch.googleCalendarEventIds = calMeet.eventIds;
      batch.googleMeetSpaceName = undefined;
      obsoleteEventIds = oldEventIds.filter((eventId) => !calMeet.eventIds.includes(eventId));
    } catch (calError) {
      console.warn('[Google Calendar] Regenerate fallback to Meet space:', calError instanceof Error ? calError.message : calError);
      const meetSpace = await createGoogleMeetSpace();
      batch.meetingUrl = meetSpace.meetingUri;
      batch.googleMeetSpaceName = meetSpace.spaceName;
      batch.googleCalendarEventId = undefined;
      batch.googleCalendarEventIds = [];
      obsoleteEventIds = oldEventIds;
    }

    await batch.save();
    if (obsoleteEventIds.length) {
      await deleteBatchCalendarEvents(obsoleteEventIds);
    }
    return res.status(200).json({
      success: true,
      message: 'নতুন Google Meet লিংক তৈরি করা হয়েছে।',
      data: {
        meetingUrl: batch.meetingUrl,
        googleCalendarEventId: batch.googleCalendarEventId,
        googleCalendarEventIds: batch.googleCalendarEventIds,
      },
    });
  } catch (error: any) {
    console.error('Regenerate Meet link error:', error);
    return res.status(502).json({ success: false, message: 'নতুন Google Meet লিংক তৈরি করা যায়নি।' });
  }
};

/**
 * Delete Batch
 */
export const deleteBatch = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const batch = await Batch.findById(id);
    if (!batch) {
      return res.status(404).json({ success: false, message: 'Batch not found' });
    }

    const eventIds = getBatchEventIds(batch);
    await Batch.findByIdAndDelete(id);
    if (eventIds.length) {
      await deleteBatchCalendarEvents(eventIds);
    }

    return res.status(200).json({
      success: true,
      message: 'Batch deleted successfully',
    });
  } catch (error: any) {
    console.error('Batch delete error:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete batch' });
  }
};

/**
 * Get Comprehensive Schedule Overview (organized by Day of Week & Today's classes)
 * Usable by Admin, Teachers, and Students
 */
export const getScheduleOverview = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { day, batchId, status } = req.query;

    const filter: any = {};
    if (status) {
      filter.status = status;
    } else {
      filter.status = { $in: ['active', 'upcoming'] };
    }
    if (batchId && mongoose.Types.ObjectId.isValid(batchId as string)) {
      filter._id = batchId;
    }

    // Role-based personalization:
    // 1. Admin/Superadmin: sees all batches
    // 2. Student: sees only batches they are actively enrolled in
    // 3. Teacher: sees only batches they are assigned to (or if no batches specifically assigned, all active batches)
    const currentUser = req.user;
    if (currentUser) {
      if (currentUser.role === 'student') {
        const studentEnrollments = await Enrollment.find({
          gravId: currentUser.gravId,
          status: { $in: ['enrolled', 'completed'] },
        }).select('batchId enrolledAt');
        const batchesForAccess = await Batch.find({ _id: { $in: studentEnrollments.map((e) => e.batchId) } }).select('_id endDate courseId').populate('courseId', 'studentAccessMode studentAccessMonths').lean();
        const batchById = new Map(batchesForAccess.map((batch) => [batch._id.toString(), batch]));
        const enrolledBatchIds = studentEnrollments
          .filter((enrollment) => {
            const batch = batchById.get(enrollment.batchId.toString());
            return !!batch && !!batch.courseId && hasActiveStudentBatchAccess(batch as any, enrollment, batch.courseId as any);
          })
          .map((enrollment) => enrollment.batchId);
        filter._id = { $in: enrolledBatchIds };
      } else if (currentUser.role === 'teacher') {
        // Find batches where this teacher is assigned directly or via course instructors
        const teacherCourses = await Course.find({ instructors: currentUser._id }).select('_id');
        const teacherCourseIds = teacherCourses.map((c) => c._id);

        const teacherAssignedBatches = await Batch.find({
          $or: [
            { assignedTeachers: currentUser._id },
            { courseId: { $in: teacherCourseIds } },
          ],
          status: { $in: ['active', 'upcoming'] },
        }).select('_id');

        if (teacherAssignedBatches.length > 0) {
          filter._id = { $in: teacherAssignedBatches.map((b) => b._id) };
        } else {
          // If teacher is not assigned to any specific batch or course yet, return nothing for this teacher
          filter._id = { $in: [] };
        }
      }
    }

    const batches = await Batch.find(filter)
      .populate('courseId', 'title slug gradeLevel subject')
      .populate('assignedTeachers', 'name email');

    // Day mapping in order
    const daysOrder = ['saturday', 'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
    
    // Day names in English & Bengali
    const dayLabels: Record<string, { en: string; bn: string }> = {
      saturday: { en: 'Saturday', bn: 'শনিবার' },
      sunday: { en: 'Sunday', bn: 'রবিবার' },
      monday: { en: 'Monday', bn: 'সোমবার' },
      tuesday: { en: 'Tuesday', bn: 'মঙ্গলবার' },
      wednesday: { en: 'Wednesday', bn: 'বুধবার' },
      thursday: { en: 'Thursday', bn: 'বৃহস্পতিবার' },
      friday: { en: 'Friday', bn: 'শুক্রবার' },
    };

    // Aggregate into daily schedule buckets
    const scheduleByDay: Record<string, any[]> = {
      saturday: [],
      sunday: [],
      monday: [],
      tuesday: [],
      wednesday: [],
      thursday: [],
      friday: [],
    };

    const todayDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    const activeTodayBatches = batches.filter((b) => {
      const startDate = b.startDate ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date(b.startDate)) : '';
      const endDate = b.endDate ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date(b.endDate)) : '';
      return (!startDate || todayDate >= startDate) && (!endDate || todayDate <= endDate);
    });

    activeTodayBatches.forEach((b) => {
      if (Array.isArray(b.weeklySchedule) && b.weeklySchedule.length > 0) {
        b.weeklySchedule.forEach((slot) => {
          const d = slot.day.toLowerCase();
          if (scheduleByDay[d]) {
            scheduleByDay[d].push({
              batchId: b._id,
              batchName: b.name,
              status: b.status,
              course: b.courseId,
              assignedTeachers: b.assignedTeachers,
              day: slot.day,
              startTime: slot.startTime,
              endTime: slot.endTime || '',
              topic: slot.topic?.trim() || 'Lecture Day',
              meetingUrl: b.meetingUrl || '',
            });
          }
        });
      }
    });

    // Sort each day's slots by startTime
    Object.keys(scheduleByDay).forEach((d) => {
      scheduleByDay[d].sort((a, b) => a.startTime.localeCompare(b.startTime));
    });

    // Detect Today's day
    // Keep dashboard and attendance consistent: both must use Bangladesh time,
    // not the VM's UTC/local timezone near midnight.
    const todayName = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Dhaka',
      weekday: 'long',
    }).format(new Date()).toLowerCase();

    const todayClasses = scheduleByDay[todayName] || [];

    if (day && typeof day === 'string' && scheduleByDay[day.toLowerCase()]) {
      return res.status(200).json({
        success: true,
        selectedDay: day.toLowerCase(),
        classes: scheduleByDay[day.toLowerCase()],
      });
    }

    return res.status(200).json({
      success: true,
      today: {
        day: todayName,
        label: dayLabels[todayName],
        classesCount: todayClasses.length,
        classes: todayClasses,
      },
      scheduleByDay,
      dayLabels,
      daysOrder,
    });
  } catch (error: any) {
    console.error('Schedule overview error:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch schedule overview' });
  }
};
