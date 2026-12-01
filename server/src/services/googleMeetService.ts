import { google } from 'googleapis';
import { Batch } from '../models/Batch';
import { Course } from '../models/Course';
import { Enrollment } from '../models/Enrollment';
import { User } from '../models/User';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
 * Creates a Google Calendar event with an attached Google Meet link and invited
 * staff/student guests so invited Gmail users can join directly without "Ask to join".
 */
export const createCalendarMeetEvent = async (
  batchName: string,
  attendeeEmails: string[],
  startDate?: Date,
): Promise<{ eventId: string; meetingUri: string }> => {
  const auth = getGoogleOAuthClient();
  const calendar = google.calendar({ version: 'v3', auth });
  const start = startDate && !Number.isNaN(startDate.getTime()) ? startDate : new Date();
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  const validEmails = normalizeValidEmails(attendeeEmails);

  const res = await calendar.events.insert({
    calendarId: 'primary',
    conferenceDataVersion: 1,
    sendUpdates: 'none',
    requestBody: {
      summary: `${batchName} — Live Class`,
      description: 'Grav Academy batch classroom meeting',
      start: { dateTime: start.toISOString() },
      end: { dateTime: end.toISOString() },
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

/**
 * Syncs a batch's Google Calendar guest list with its current admins, teachers,
 * and actively enrolled students. Fails softly so admissions/updates never break.
 */
export const syncBatchCalendarAttendees = async (batchId: string): Promise<void> => {
  try {
    const batch = await Batch.findById(batchId)
      .select('googleCalendarEventId courseId assignedTeachers')
      .lean();
    if (!batch?.googleCalendarEventId) return;

    const course = await Course.findById(batch.courseId).select('instructors').lean();
    const teacherIds = batch.assignedTeachers?.length
      ? batch.assignedTeachers
      : course?.instructors || [];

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

    const attendeeEmails = normalizeValidEmails([
      ...teachers.map((u) => u.email),
      ...admins.map((u) => u.email),
      ...students.map((u) => u.email),
    ]);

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
