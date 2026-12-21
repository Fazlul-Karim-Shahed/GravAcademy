import mongoose from 'mongoose';
import { Request, Response } from 'express';
import { z } from 'zod';
import { Course } from '../models/Course';
import { Batch } from '../models/Batch';
import { addCalendarMonths } from '../services/batchAccessService';
import { AuthenticatedRequest } from '../middleware/auth';
import { AuditLog } from '../models/AuditLog';
import { clearPublicCache, getCached } from '../services/publicCache';
import { syncCourseBatchesCalendarEvents } from '../services/googleMeetService';
import { buildGradeLevelFilter, escapeRegex } from '../utils/gradeLevel';

const courseLinkSchema = z.string().max(500).refine(
  (value) => value === '' || value.startsWith('/') || /^https?:\/\//i.test(value),
  'Invalid course link'
);

export const createCourseSchema = z.object({
  title: z.string().min(3).max(150),
  description: z.string().optional(),
  gradeLevel: z.string().min(1, 'Grade/Class level is required (e.g. Class 6, Class 10)'),
  subject: z.string().optional().default(''),
  thumbnailUrl: z.string().url().optional().or(z.literal('')),
  courseFee: z.number().min(0).default(0),
  regularPrice: z.number().min(0).optional(),
  discountPrice: z.number().min(0).optional(),
  duration: z.string().optional(),
  durationMonths: z.number().int().min(1).max(120),
  studentAccessMode: z.enum(['manual', 'lifetime']).default('manual'),
  studentAccessMonths: z.number().int().min(1).max(120).nullable().optional(),
  isPublished: z.boolean().default(false),
  targetAudience: z.string().max(300).optional(),
  heroEyebrow: z.string().max(100).optional(),
  accessLabel: z.string().max(100).optional(),
  instructors: z.array(z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid instructor ID')).optional().default([]),
  curriculumHighlights: z.array(z.string().max(300)).optional().default([]),
  features: z.array(z.string().max(300)).optional().default([]),
  instructorProfiles: z.array(z.object({
    instructorId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid instructor ID'),
    subject: z.string().max(120).optional().or(z.literal('')),
    experience: z.string().max(80).optional().or(z.literal('')),
  })).optional().default([]),
  syllabus: z.array(z.object({
    title: z.string().min(1).max(200),
    details: z.string().max(1000).optional().or(z.literal('')),
    contentLines: z.array(z.string().max(500)).max(30).optional().default([]),
    demoTitle: z.string().max(120).optional().or(z.literal('')).default('এখনই ফ্রী ডেমো দেখুন'),
    demoUrl: courseLinkSchema.optional(),
  })).optional().default([]),
  routine: z.object({
    title: z.string().max(150).optional().or(z.literal('')),
    bannerText: z.string().max(200).optional().or(z.literal('')),
    programLabel: z.string().max(120).optional().or(z.literal('')),
    routineUrl: courseLinkSchema.optional(),
    prospectusUrl: courseLinkSchema.optional(),
  }).optional(),
  supportSection: z.object({
    title: z.string().max(160).optional().or(z.literal('')),
    description: z.string().max(500).optional().or(z.literal('')),
    hours: z.string().max(100).optional().or(z.literal('')),
    phone: z.string().max(40).optional().or(z.literal('')),
    note: z.string().max(200).optional().or(z.literal('')),
    imageUrl: courseLinkSchema.optional(),
  }).optional(),
  promoCards: z.array(z.object({
    key: z.enum(['video', 'facebook']),
    eyebrow: z.string().max(80).optional().or(z.literal('')),
    title: z.string().max(120).optional().or(z.literal('')),
    buttonLabel: z.string().max(60).optional().or(z.literal('')),
    buttonUrl: courseLinkSchema.optional(),
  })).max(2).optional().default([]),
});

/**
 * List Courses (with filters for grade, subject, status)
 */
export const getCourses = async (req: Request, res: Response) => {
  try {
    const { gradeLevel, subject, isPublished, search } = req.query;
    const filter: any = {};

    if (gradeLevel && String(gradeLevel).trim().toLowerCase() !== 'all') {
      const gradeFilter = buildGradeLevelFilter(String(gradeLevel));
      if (gradeFilter) filter.gradeLevel = gradeFilter;
    }
    if (subject) filter.subject = subject;
    if (isPublished !== undefined) filter.isPublished = isPublished === 'true';

    const trimmedSearch = typeof search === 'string' ? search.trim() : '';
    if (trimmedSearch) {
      const searchRegex = new RegExp(escapeRegex(trimmedSearch), 'i');
      filter.$or = [
        { title: searchRegex },
        { subject: searchRegex },
        { gradeLevel: searchRegex },
        { description: searchRegex },
      ];
    }

    const courses = await getCached(`courses:list:${req.originalUrl}`, () => Course.find(filter)
      .populate('instructors', 'name email avatarUrl phone role teacherDetails')
      .populate('instructorProfiles.instructorId', 'name email avatarUrl phone role')
      .sort({ createdAt: -1 }).lean());

    return res.status(200).json({
      success: true,
      count: courses.length,
      data: courses,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to fetch courses' });
  }
};

/**
 * Get Course By ID or Slug
 */
export const getCourseById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    // Check if parameter is a valid 24-character hexadecimal ObjectId or human-readable slug
    const query = mongoose.Types.ObjectId.isValid(id)
      ? { $or: [{ _id: id }, { slug: id }] }
      : { slug: id };

    const course = await getCached(`courses:detail:${id}`, () => Course.findOne(query)
      .populate('instructors', 'name email avatarUrl phone role teacherDetails')
      .populate('instructorProfiles.instructorId', 'name email avatarUrl phone role').lean());

    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found' });
    }

    return res.status(200).json({ success: true, data: course });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to fetch course' });
  }
};

/**
 * Create Dynamic Course (Admin / Superadmin)
 */
export const createCourse = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const data = req.body;

    // Generate unique slug
    let baseSlug = data.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)+/g, '');
    let slug = baseSlug;
    let counter = 1;

    while (await Course.findOne({ slug })) {
      slug = `${baseSlug}-${counter++}`;
    }

    let course;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        course = await Course.create({ ...data, slug });
        break;
      } catch (error: any) {
        if (error?.code !== 11000) throw error;
        slug = `${baseSlug}-${counter++}`;
      }
    }
    if (!course) return res.status(409).json({ success: false, message: 'একই সময়ে একই কোর্স তৈরি হয়েছে। আবার চেষ্টা করুন।' });
    clearPublicCache('courses:');

    await AuditLog.create({
      actorId: req.user?._id,
      actorEmail: req.user?.email,
      action: 'COURSE_CREATE',
      resourceType: 'Course',
      resourceId: course._id.toString(),
      metadata: { title: course.title, gradeLevel: course.gradeLevel, subject: course.subject },
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    return res.status(201).json({
      success: true,
      message: 'Course created successfully',
      data: course,
    });
  } catch (error: any) {
    console.error('Course creation error:', error);
    return res.status(500).json({ success: false, message: 'Failed to create course' });
  }
};

/**
 * Update Course
 */
export const updateCourse = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const months = req.body?.durationMonths;
    if (!Number.isInteger(months) || months < 1 || months > 120) {
      return res.status(400).json({ success: false, message: 'Course duration must be between 1 and 120 months.' });
    }
    const session = await mongoose.startSession();
    let course;
    try {
      await session.withTransaction(async () => {
        course = await Course.findByIdAndUpdate(id, req.body, { new: true, runValidators: true, session });
        if (!course) return;
        const batches = await Batch.find({ courseId: id, startDate: { $exists: true } }).select('_id startDate').session(session).lean();
        if (batches.length) {
          await Batch.bulkWrite(batches.map((batch) => ({
            updateOne: {
              filter: { _id: batch._id },
              update: { $set: { durationMonths: months, endDate: addCalendarMonths(new Date(batch.startDate!), months) } },
            },
          })), { session });
        }
      });
    } finally {
      await session.endSession();
    }
    if (!course) return res.status(404).json({ success: false, message: 'Course not found' });
    clearPublicCache('courses:');
    await syncCourseBatchesCalendarEvents(id);

    return res.status(200).json({
      success: true,
      message: 'Course updated successfully',
      data: course,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to update course' });
  }
};

/**
 * Delete Course
 */
export const deleteCourse = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const course = await Course.findByIdAndDelete(id);

    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found' });
    }
    clearPublicCache('courses:');

    await AuditLog.create({
      actorId: req.user?._id,
      actorEmail: req.user?.email,
      action: 'COURSE_DELETE',
      resourceType: 'Course',
      resourceId: id,
      metadata: { title: course.title },
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    return res.status(200).json({
      success: true,
      message: 'Course deleted successfully',
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to delete course' });
  }
};
