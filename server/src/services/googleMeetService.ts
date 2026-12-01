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

const buildCalendarSchedulePayload = (
  startDate?: Date,
  endDate?: Date,
  weeklySchedule?: IScheduleSlot[],
) => {
  const baseYmd =
    startDate && !Number.isNaN(startDate.getTime())
      ? formatDhakaYmd(startDate)
      : formatDhakaYmd(new Date());

  const slots = (weeklySchedule || []).filter(
    (slot) => slot?.day && DAY_TO_INDEX[String(slot.day).toLowerCase()] !== undefined,
  );

  if (!slots.length) {
    return {
      start: { date: baseYmd, timeZone: DHAKA_TIME_ZONE },
      end: { date: addDaysYmd(baseYmd, 1), timeZone: DHAKA_TIME_ZONE },
      recurrence: [] as string[],
    };
  }

  const baseDayIndex = new Date(`${baseYmd}T12:00:00.000Z`).getUTCDay();
  const candidates = slots
    .map((slot) => {
      const targetDayIndex = DAY_TO_INDEX[String(slot.day).toLowerCase()];
      const deltaDays = (targetDayIndex - baseDayIndex + 7) % 7;
      const firstDate = addDaysYmd(baseYmd, deltaDays);
      const startMins = parseTimeToMinutes(slot.startTime) ?? 18 * 60;
      const parsedEnd = parseTimeToMinutes(slot.endTime);
      const endMins = parsedEnd !== null && parsedEnd > startMins ? parsedEnd : startMins + 60;
      return {
        firstDate,
        startMins,
        endMins,
      };
    })
    .sort((a, b) =>
      a.firstDate !== b.firstDate
        ? a.firstDate.localeCompare(b.firstDate)
        : a.startMins - b.startMins,
    );

  const first = candidates[0];
  const startDateTime = `${first.firstDate}T${minutesToHHmm(first.startMins)}:00+06:00`;
  const endDateStr = first.endMins >= 1440 ? addDaysYmd(first.firstDate, 1) : first.firstDate;
  const endDateTime = `${endDateStr}T${minutesToHHmm(first.endMins)}:00+06:00`;

  const byDays = Array.from(
    new Set(
      slots
        .map((slot) => DAY_TO_RRULE[String(slot.day).toLowerCase()])
        .filter(Boolean),
    ),
  );

  let untilPart = '';
  if (endDate && !Number.isNaN(endDate.getTime())) {
    const endYmd = formatDhakaYmd(endDate);
    if (endYmd >= first.firstDate) {
      untilPart = `;UNTIL=${endYmd.replace(/-/g, '')}T235959Z`;
    }
  }

  return {
    start: { dateTime: startDateTime, timeZone: DHAKA_TIME_ZONE },
    end: { dateTime: endDateTime, timeZone: DHAKA_TIME_ZONE },
    recurrence: byDays.length ? [`RRULE:FREQ=WEEKLY;BYDAY=${byDays.join(',')}${untilPart}`] : [],
  };
};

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
 * Creates a Google Calendar event with an attached Google Meet link matching the
 * batch's Asia/Dhaka schedule and invited staff/student guests.
 */
export const createCalendarMeetEvent = async (
  batchName: string,
  attendeeEmails: string[],
  startDate?: Date,
  endDate?: Date,
  weeklySchedule?: IScheduleSlot[],
): Promise<{ eventId: string; meetingUri: string }> => {
  const auth = getGoogleOAuthClient();
  const calendar = google.calendar({ version: 'v3', auth });
  const validEmails = normalizeValidEmails(attendeeEmails);
  const schedule = buildCalendarSchedulePayload(startDate, endDate, weeklySchedule);

  const res = await calendar.events.insert({
    calendarId: 'primary',
    conferenceDataVersion: 1,
    sendUpdates: 'none',
    requestBody: {
      summary: `${batchName} — Live Class`,
      description: 'Grav Academy batch classroom meeting',
      start: schedule.start,
      end: schedule.end,
      ...(schedule.recurrence.length ? { recurrence: schedule.recurrence } : {}),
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

  const eventId = res.data.id || '';
  const meetingUri =
    res.data.hangoutLink ||
    res.data.conferenceData?.entryPoints?.find((entry) => entry.entryPointType === 'video')?.uri ||
    '';

  if (!eventId || !meetingUri) {
    throw new Error('Google Calendar did not return a Meet link');
  }

  return { eventId, meetingUri };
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
 * Syncs a batch's Google Calendar guest list with its current admins, teachers,
 * and actively enrolled students.
 */
export const syncBatchCalendarAttendees = async (batchId: string): Promise<void> => {
  try {
    const batch = await Batch.findById(batchId)
      .select('googleCalendarEventId courseId assignedTeachers')
      .lean();
    if (!batch?.googleCalendarEventId) return;

    const attendeeEmails = await collectBatchAttendeeEmails(batch);
    const auth = getGoogleOAuthClient();
    const calendar = google.calendar({ version: 'v3', auth });
    await calendar.events.patch({
      calendarId: 'primary',
      eventId: batch.googleCalendarEventId,
      sendUpdates: 'none',
      requestBody: {
        attendees: attendeeEmails.map((email) => ({ email })),
      },
    });
  } catch (error) {
    console.warn(
      '[Google Calendar] Failed to sync batch attendees:',
      error instanceof Error ? error.message : error,
    );
  }
};

/**
 * Syncs a batch's Google Calendar event title, Asia/Dhaka schedule, recurrence,
 * and guest list whenever batch details or weeklySchedule are updated.
 */
export const syncBatchCalendarEvent = async (batchId: string): Promise<void> => {
  try {
    const batch = await Batch.findById(batchId)
      .select('name googleCalendarEventId courseId assignedTeachers startDate endDate weeklySchedule')
      .lean();
    if (!batch?.googleCalendarEventId) return;

    const attendeeEmails = await collectBatchAttendeeEmails(batch);
    const schedule = buildCalendarSchedulePayload(
      batch.startDate,
      batch.endDate,
      batch.weeklySchedule,
    );

    const auth = getGoogleOAuthClient();
    const calendar = google.calendar({ version: 'v3', auth });
    await calendar.events.patch({
      calendarId: 'primary',
      eventId: batch.googleCalendarEventId,
      sendUpdates: 'none',
      requestBody: {
        summary: `${batch.name} — Live Class`,
        start: schedule.start,
        end: schedule.end,
        recurrence: schedule.recurrence,
        attendees: attendeeEmails.map((email) => ({ email })),
      },
    });
  } catch (error) {
    console.warn(
      '[Google Calendar] Failed to sync batch event:',
      error instanceof Error ? error.message : error,
    );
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
