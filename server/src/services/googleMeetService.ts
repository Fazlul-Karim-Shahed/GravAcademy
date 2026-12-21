import { google } from 'googleapis';
import { Batch, IScheduleSlot } from '../models/Batch';
import { Course } from '../models/Course';
import { Enrollment } from '../models/Enrollment';
import { User } from '../models/User';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DHAKA_TIME_ZONE = 'Asia/Dhaka';

const DAY_TO_INDEX: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

const DAY_TO_RRULE: Record<string, string> = {
  sunday: 'SU',
  monday: 'MO',
  tuesday: 'TU',
  wednesday: 'WE',
  thursday: 'TH',
  friday: 'FR',
  saturday: 'SA',
};

const getGoogleOAuthClient = () => {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REFRESH_TOKEN) {
    throw new Error('Google Meet credentials are not configured');
  }
  const auth = new google.auth.OAuth2(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET);
  auth.setCredentials({ refresh_token: GOOGLE_REFRESH_TOKEN });
  return auth;
};

const normalizeValidEmails = (emails: Array<string | undefined | null>) =>
  Array.from(
    new Set(
      emails
        .map((email) => (email || '').trim().toLowerCase())
        .filter((email) => EMAIL_REGEX.test(email)),
    ),
  );

const formatDhakaYmd = (date: Date) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: DHAKA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);

const addDaysYmd = (ymd: string, days: number) => {
  const d = new Date(`${ymd}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const parseTimeToMinutes = (raw?: string): number | null => {
  if (!raw) return null;
  const trimmed = raw.trim().toUpperCase();
  const ampmMatch = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/);
  if (ampmMatch) {
    let h = Number(ampmMatch[1]);
    const m = Number(ampmMatch[2]);
    if (ampmMatch[3] === 'PM' && h < 12) h += 12;
    if (ampmMatch[3] === 'AM' && h === 12) h = 0;
    return h >= 0 && h <= 23 && m >= 0 && m <= 59 ? h * 60 + m : null;
  }
  const h24Match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (h24Match) {
    const h = Number(h24Match[1]);
    const m = Number(h24Match[2]);
    return h >= 0 && h <= 23 && m >= 0 && m <= 59 ? h * 60 + m : null;
  }
  return null;
};

const minutesToHHmm = (totalMinutes: number) => {
  const clamped = ((totalMinutes % 1440) + 1440) % 1440;
  const h = String(Math.floor(clamped / 60)).padStart(2, '0');
  const m = String(clamped % 60).padStart(2, '0');
  return `${h}:${m}`;
};

interface CalendarSchedulePayload {
  start: { dateTime?: string; date?: string; timeZone: string };
  end: { dateTime?: string; date?: string; timeZone: string };
  recurrence: string[];
}

/**
 * Groups weeklySchedule slots by (startTime, endTime) so days with different
 * class times get their own recurring Google Calendar event while sharing one
 * identical Google Meet link.
 */
const buildCalendarScheduleGroups = (
  startDate?: Date,
  endDate?: Date,
  weeklySchedule?: IScheduleSlot[],
): CalendarSchedulePayload[] => {
  const baseYmd =
    startDate && !Number.isNaN(startDate.getTime())
      ? formatDhakaYmd(startDate)
      : formatDhakaYmd(new Date());

  const slots = (weeklySchedule || []).filter(
    (slot) => slot?.day && DAY_TO_INDEX[String(slot.day).toLowerCase()] !== undefined,
  );

  if (!slots.length) {
    return [
      {
        start: { date: baseYmd, timeZone: DHAKA_TIME_ZONE },
        end: { date: addDaysYmd(baseYmd, 1), timeZone: DHAKA_TIME_ZONE },
        recurrence: [],
      },
    ];
  }

  const baseDayIndex = new Date(`${baseYmd}T12:00:00.000Z`).getUTCDay();
  const byTimeGroup = new Map<
    string,
    { startMins: number; endMins: number; days: Set<string> }
  >();

  for (const slot of slots) {
    const dayKey = String(slot.day).toLowerCase();
    const startMins = parseTimeToMinutes(slot.startTime) ?? 18 * 60;
    const parsedEnd = parseTimeToMinutes(slot.endTime);
    const endMins = parsedEnd !== null && parsedEnd > startMins ? parsedEnd : startMins + 60;
    const groupKey = `${startMins}-${endMins}`;
    const existing = byTimeGroup.get(groupKey);
    if (existing) {
      existing.days.add(dayKey);
    } else {
      byTimeGroup.set(groupKey, { startMins, endMins, days: new Set([dayKey]) });
    }
  }

  const payloads: Array<{ firstDate: string; startMins: number; payload: CalendarSchedulePayload }> = [];

  for (const group of byTimeGroup.values()) {
    const dayList = Array.from(group.days);
    const earliestDate = dayList
      .map((dayKey) => {
        const delta = (DAY_TO_INDEX[dayKey] - baseDayIndex + 7) % 7;
        return addDaysYmd(baseYmd, delta);
      })
      .sort()[0];

    const startDateTime = `${earliestDate}T${minutesToHHmm(group.startMins)}:00+06:00`;
    const endDateStr = group.endMins >= 1440 ? addDaysYmd(earliestDate, 1) : earliestDate;
    const endDateTime = `${endDateStr}T${minutesToHHmm(group.endMins)}:00+06:00`;

    const byDays = dayList.map((d) => DAY_TO_RRULE[d]).filter(Boolean);
    let untilPart = '';
    if (endDate && !Number.isNaN(endDate.getTime())) {
      const endYmd = formatDhakaYmd(endDate);
      if (endYmd >= earliestDate) {
        untilPart = `;UNTIL=${endYmd.replace(/-/g, '')}T235959Z`;
      }
    }

    payloads.push({
      firstDate: earliestDate,
      startMins: group.startMins,
      payload: {
        start: { dateTime: startDateTime, timeZone: DHAKA_TIME_ZONE },
        end: { dateTime: endDateTime, timeZone: DHAKA_TIME_ZONE },
        recurrence: byDays.length ? [`RRULE:FREQ=WEEKLY;BYDAY=${byDays.join(',')}${untilPart}`] : [],
      },
    });
  }

  return payloads
    .sort((a, b) =>
      a.firstDate !== b.firstDate
        ? a.firstDate.localeCompare(b.firstDate)
        : a.startMins - b.startMins,
    )
    .map((entry) => entry.payload);
};

export const getBatchEventIds = (batch: {
  googleCalendarEventId?: string;
  googleCalendarEventIds?: string[];
}) =>
  Array.from(
    new Set([
      ...(batch.googleCalendarEventIds || []),
      ...(batch.googleCalendarEventId ? [batch.googleCalendarEventId] : []),
    ].filter(Boolean)),
  );

const isCalendarEventMissingError = (error: unknown): boolean => {
  const status =
    (error as any)?.code ??
    (error as any)?.status ??
    (error as any)?.response?.status;
  return status === 404 || status === 410;
};

const isAllDayCalendarEvent = (event: { start?: { date?: string | null; dateTime?: string | null } } | null | undefined) =>
  Boolean(event?.start?.date && !event?.start?.dateTime);

const isAllDayScheduleGroup = (group: CalendarSchedulePayload) =>
  Boolean(group.start.date && !group.start.dateTime);

/** Creates one persistent Google Meet space for a batch (fallback when Calendar scope is absent). */
export const createGoogleMeetSpace = async (): Promise<{ spaceName: string; meetingUri: string }> => {
  const auth = getGoogleOAuthClient();
  const token = await auth.getAccessToken();
  if (!token.token) throw new Error('Google Meet access token could not be created');
  const response = await fetch('https://meet.googleapis.com/v2/spaces', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ config: { accessType: 'OPEN' } }),
  });
  if (!response.ok) throw new Error(`Google Meet API returned ${response.status}`);
  const data = (await response.json()) as { name?: string; meetingUri?: string };
  if (!data.name || !data.meetingUri) throw new Error('Google Meet API returned an incomplete space');
  return { spaceName: data.name, meetingUri: data.meetingUri };
};

/**
 * Creates Google Calendar event(s) with one shared Google Meet link matching
 * every distinct time slot in the batch's Asia/Dhaka weeklySchedule.
 */
export const createCalendarMeetEvent = async (
  batchName: string,
  attendeeEmails: string[],
  startDate?: Date,
  endDate?: Date,
  weeklySchedule?: IScheduleSlot[],
): Promise<{ eventId: string; eventIds: string[]; meetingUri: string }> => {
  const auth = getGoogleOAuthClient();
  const calendar = google.calendar({ version: 'v3', auth });
  const validEmails = normalizeValidEmails(attendeeEmails);
  const groups = buildCalendarScheduleGroups(startDate, endDate, weeklySchedule);

  const firstGroup = groups[0];
  const firstRes = await calendar.events.insert({
    calendarId: 'primary',
    conferenceDataVersion: 1,
    sendUpdates: 'none',
    requestBody: {
      summary: `${batchName} — Live Class`,
      description: 'Grav Academy batch classroom meeting',
      start: firstGroup.start,
      end: firstGroup.end,
      ...(firstGroup.recurrence.length ? { recurrence: firstGroup.recurrence } : {}),
      guestsCanInviteOthers: false,
      guestsCanModify: false,
      ...(validEmails.length ? { attendees: validEmails.map((email) => ({ email })) } : {}),
      conferenceData: {
        createRequest: {
          requestId: `grav-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          conferenceSolutionKey: { type: 'hangoutsMeet' },
        },
      },
    },
  });

  const firstId = firstRes.data.id || '';
  const sharedConferenceData = firstRes.data.conferenceData;
  const meetingUri =
    firstRes.data.hangoutLink ||
    sharedConferenceData?.entryPoints?.find((entry) => entry.entryPointType === 'video')?.uri ||
    '';

  if (!firstId || !meetingUri) {
    throw new Error('Google Calendar did not return a Meet link');
  }

  const eventIds = [firstId];
  for (const extraGroup of groups.slice(1)) {
    try {
      const extraRes = await calendar.events.insert({
        calendarId: 'primary',
        conferenceDataVersion: 1,
        sendUpdates: 'none',
        requestBody: {
          summary: `${batchName} — Live Class`,
          description: 'Grav Academy batch classroom meeting',
          start: extraGroup.start,
          end: extraGroup.end,
          ...(extraGroup.recurrence.length ? { recurrence: extraGroup.recurrence } : {}),
          guestsCanInviteOthers: false,
          guestsCanModify: false,
          ...(validEmails.length ? { attendees: validEmails.map((email) => ({ email })) } : {}),
          ...(sharedConferenceData ? { conferenceData: sharedConferenceData } : {}),
        },
      });
      if (extraRes.data.id) eventIds.push(extraRes.data.id);
    } catch (extraErr) {
      console.warn('[Google Calendar] Extra slot event failed:', extraErr instanceof Error ? extraErr.message : extraErr);
    }
  }

  return { eventId: firstId, eventIds, meetingUri };
};

const collectBatchAttendeeEmails = async (batch: {
  _id: any;
  courseId: any;
  assignedTeachers?: any[];
}) => {
  const course = await Course.findById(batch.courseId).select('instructors').lean();
  const teacherIds = [
    ...(batch.assignedTeachers || []),
    ...(course?.instructors || []),
  ];

  const [teachers, admins, enrollments] = await Promise.all([
    teacherIds.length
      ? User.find({
          _id: { $in: teacherIds },
          role: 'teacher',
          status: { $nin: ['suspended', 'deactivated'] },
        })
          .select('email')
          .lean()
      : Promise.resolve([]),
    User.find({
      role: { $in: ['admin', 'superadmin'] },
      status: { $nin: ['suspended', 'deactivated'] },
    })
      .select('email')
      .lean(),
    Enrollment.find({
      batchId: batch._id,
      status: { $in: ['enrolled', 'completed'] },
    })
      .select('gravId')
      .lean(),
  ]);

  const studentGravIds = enrollments.map((e) => e.gravId).filter(Boolean);
  const students = studentGravIds.length
    ? await User.find({
        gravId: { $in: studentGravIds },
        status: { $nin: ['suspended', 'deactivated'] },
      })
        .select('email')
        .lean()
    : [];

  return normalizeValidEmails([
    ...teachers.map((u) => u.email),
    ...admins.map((u) => u.email),
    ...students.map((u) => u.email),
  ]);
};

/**
 * Syncs all Google Calendar events of a batch with its current admins,
 * teachers, and actively enrolled students.
 */
export const syncBatchCalendarAttendees = async (batchId: string): Promise<void> => {
  try {
    const batch = await Batch.findById(batchId)
      .select('googleCalendarEventId googleCalendarEventIds courseId assignedTeachers')
      .lean();
    if (!batch) return;
    const eventIds = getBatchEventIds(batch);
    if (!eventIds.length) return;

    const attendeeEmails = await collectBatchAttendeeEmails(batch);
    const auth = getGoogleOAuthClient();
    const calendar = google.calendar({ version: 'v3', auth });

    await Promise.allSettled(
      eventIds.map((eventId) =>
        calendar.events.patch({
          calendarId: 'primary',
          eventId,
          sendUpdates: 'none',
          requestBody: {
            attendees: attendeeEmails.map((email) => ({ email })),
          },
        }),
      ),
    );
  } catch (error) {
    console.warn(
      '[Google Calendar] Failed to sync batch attendees:',
      error instanceof Error ? error.message : error,
    );
  }
};

export interface SyncBatchCalendarResult {
  synced: boolean;
  recreated?: boolean;
  eventIds?: string[];
  meetingUrl?: string;
}

/**
 * Syncs a batch's Google Calendar event(s) — title, Asia/Dhaka time slots,
 * recurrence, and guest list — preserving the shared Meet link.
 * Recovers gracefully if an existing event was manually deleted or switched
 * between all-day and timed schedule.
 */
export const syncBatchCalendarEvent = async (batchId: string): Promise<SyncBatchCalendarResult> => {
  try {
    const batch = await Batch.findById(batchId)
      .select('name googleCalendarEventId googleCalendarEventIds courseId assignedTeachers startDate endDate weeklySchedule meetingUrl')
      .lean();
    if (!batch) return { synced: false };
    const existingIds = getBatchEventIds(batch);
    if (!existingIds.length) return { synced: false };

    const attendeeEmails = await collectBatchAttendeeEmails(batch);
    const groups = buildCalendarScheduleGroups(
      batch.startDate,
      batch.endDate,
      batch.weeklySchedule,
    );

    const auth = getGoogleOAuthClient();
    const calendar = google.calendar({ version: 'v3', auth });

    // Inspect existing events so we can reuse conferenceData from any live event
    // and safely recreate any event that was deleted externally or changed shape.
    const existingEventMap = new Map<string, any>();
    let sharedConferenceData: any = undefined;
    for (const eventId of existingIds) {
      try {
        const res = await calendar.events.get({
          calendarId: 'primary',
          eventId,
        });
        if (res.data && res.data.status !== 'cancelled') {
          existingEventMap.set(eventId, res.data);
          if (!sharedConferenceData && res.data.conferenceData) {
            sharedConferenceData = res.data.conferenceData;
          }
        }
      } catch (err) {
        if (!isCalendarEventMissingError(err)) {
          throw err;
        }
      }
    }

    // If every linked Calendar event was deleted outside the app, recreate fresh
    // event(s) with the current batch routine and save the new Meet link & IDs.
    if (existingEventMap.size === 0) {
      const recreated = await createCalendarMeetEvent(
        batch.name,
        attendeeEmails,
        batch.startDate,
        batch.endDate,
        batch.weeklySchedule,
      );
      await Batch.findByIdAndUpdate(batchId, {
        meetingUrl: recreated.meetingUri,
        googleCalendarEventId: recreated.eventId,
        googleCalendarEventIds: recreated.eventIds,
        $unset: { googleMeetSpaceName: 1 },
      });
      return {
        synced: true,
        recreated: true,
        eventIds: recreated.eventIds,
        meetingUrl: recreated.meetingUri,
      };
    }

    const createSlotEvent = async (group: CalendarSchedulePayload) => {
      const created = await calendar.events.insert({
        calendarId: 'primary',
        conferenceDataVersion: 1,
        sendUpdates: 'none',
        requestBody: {
          summary: `${batch.name} — Live Class`,
          description: 'Grav Academy batch classroom meeting',
          start: group.start,
          end: group.end,
          ...(group.recurrence.length ? { recurrence: group.recurrence } : {}),
          guestsCanInviteOthers: false,
          guestsCanModify: false,
          ...(attendeeEmails.length ? { attendees: attendeeEmails.map((email) => ({ email })) } : {}),
          ...(sharedConferenceData
            ? { conferenceData: sharedConferenceData }
            : {
                conferenceData: {
                  createRequest: {
                    requestId: `grav-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                    conferenceSolutionKey: { type: 'hangoutsMeet' },
                  },
                },
              }),
        },
      });
      return created.data;
    };

    const nextIds: string[] = [];
    const obsoleteIds: string[] = [];
    let resolvedMeetingUrl = batch.meetingUrl;

    for (let i = 0; i < groups.length; i++) {
      const group = groups[i];
      const candidateId = existingIds[i];
      const existingEvent = candidateId ? existingEventMap.get(candidateId) : undefined;
      const shapeMismatch =
        existingEvent && isAllDayCalendarEvent(existingEvent) !== isAllDayScheduleGroup(group);

      if (existingEvent && !shapeMismatch) {
        try {
          await calendar.events.patch({
            calendarId: 'primary',
            eventId: candidateId,
            sendUpdates: 'none',
            requestBody: {
              summary: `${batch.name} — Live Class`,
              description: 'Grav Academy batch classroom meeting',
              start: group.start,
              end: group.end,
              recurrence: group.recurrence,
              guestsCanInviteOthers: false,
              guestsCanModify: false,
              attendees: attendeeEmails.map((email) => ({ email })),
            },
          });
          nextIds.push(candidateId);
          continue;
        } catch (patchErr) {
          if (!isCalendarEventMissingError(patchErr)) {
            throw patchErr;
          }
        }
      }

      // Either missing, externally deleted, or switching between all-day and timed.
      if (candidateId && existingEvent && shapeMismatch) {
        obsoleteIds.push(candidateId);
      }
      const created = await createSlotEvent(group);
      if (created.id) nextIds.push(created.id);
      if (!sharedConferenceData && created.conferenceData) {
        sharedConferenceData = created.conferenceData;
      }
      const createdUri =
        created.hangoutLink ||
        created.conferenceData?.entryPoints?.find((entry) => entry.entryPointType === 'video')?.uri;
      if (!resolvedMeetingUrl && createdUri) {
        resolvedMeetingUrl = createdUri;
      }
    }

    if (existingIds.length > groups.length) {
      obsoleteIds.push(...existingIds.slice(groups.length));
    }

    const toDelete = Array.from(new Set(obsoleteIds.filter((id) => id && !nextIds.includes(id))));
    if (toDelete.length) {
      await deleteBatchCalendarEvents(toDelete);
    }

    await Batch.findByIdAndUpdate(batchId, {
      googleCalendarEventId: nextIds[0] || undefined,
      googleCalendarEventIds: nextIds,
      ...(resolvedMeetingUrl ? { meetingUrl: resolvedMeetingUrl } : {}),
    });

    return {
      synced: true,
      recreated: obsoleteIds.length > 0 && nextIds.length > 0,
      eventIds: nextIds,
      meetingUrl: resolvedMeetingUrl,
    };
  } catch (error) {
    console.warn(
      '[Google Calendar] Failed to sync batch event:',
      error instanceof Error ? error.message : error,
    );
    return { synced: false };
  }
};

/**
 * Syncs Google Calendar events for every batch belonging to a course
 * (for example after changing course duration or instructors).
 */
export const syncCourseBatchesCalendarEvents = async (courseId: string): Promise<void> => {
  try {
    const batches = await Batch.find({
      courseId,
      $or: [
        { googleCalendarEventId: { $exists: true, $ne: '' } },
        { 'googleCalendarEventIds.0': { $exists: true } },
      ],
    })
      .select('_id')
      .lean();
    if (!batches.length) return;
    await Promise.allSettled(
      batches.map((batch) => syncBatchCalendarEvent(batch._id.toString())),
    );
  } catch (error) {
    console.warn(
      '[Google Calendar] Failed to sync course batches:',
      error instanceof Error ? error.message : error,
    );
  }
};

export const deleteBatchCalendarEvents = async (eventIds: string[]): Promise<void> => {
  const uniqueIds = Array.from(new Set(eventIds.filter(Boolean)));
  if (!uniqueIds.length) return;
  try {
    const auth = getGoogleOAuthClient();
    const calendar = google.calendar({ version: 'v3', auth });
    const results = await Promise.allSettled(
      uniqueIds.map((eventId) =>
        calendar.events.delete({
          calendarId: 'primary',
          eventId,
          sendUpdates: 'none',
        }),
      ),
    );
    for (let i = 0; i < results.length; i++) {
      const result = results[i];
      if (result.status === 'rejected' && !isCalendarEventMissingError(result.reason)) {
        console.warn(
          `[Google Calendar] Failed to delete event ${uniqueIds[i]}:`,
          result.reason instanceof Error ? result.reason.message : result.reason,
        );
      }
    }
  } catch (error) {
    console.warn('[Google Calendar] Failed to delete batch events:', error instanceof Error ? error.message : error);
  }
};

export const addGoogleMeetCohosts = async (spaceName: string, emails: string[]) => {
  const auth = getGoogleOAuthClient();
  const token = await auth.getAccessToken();
  if (!token.token) throw new Error('Google Meet access token could not be created');
  const uniqueEmails = normalizeValidEmails(emails);
  const results = await Promise.allSettled(
    uniqueEmails.map(async (email) => {
      const response = await fetch(`https://meet.googleapis.com/v2/${spaceName}/members`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, role: 'COHOST' }),
      });
      if (!response.ok && response.status !== 409) {
        throw new Error(`Failed to add ${email}: ${response.status}`);
      }
    }),
  );
  const failed = results.filter((result) => result.status === 'rejected').length;
  return uniqueEmails.length - failed;
};
