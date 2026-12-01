import { google } from 'googleapis';

/** Creates one persistent Google Meet space for a batch. */
export const createGoogleMeetSpace = async (): Promise<{ spaceName: string; meetingUri: string }> => {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REFRESH_TOKEN) {
    throw new Error('Google Meet credentials are not configured');
  }
  const auth = new google.auth.OAuth2(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET);
  auth.setCredentials({ refresh_token: GOOGLE_REFRESH_TOKEN });
  const token = await auth.getAccessToken();
  if (!token.token) throw new Error('Google Meet access token could not be created');
  const response = await fetch('https://meet.googleapis.com/v2/spaces', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token.token}`, 'Content-Type': 'application/json' },
    // Let the Google Workspace administrator's default access policy apply.
    // Explicit RESTRICTED configuration is rejected by some Workspace
    // tenants for spaces created with this OAuth scope. Course teachers and
    // administrators are added as COHOST members immediately after creation.
    body: JSON.stringify({}),
  });
  if (!response.ok) throw new Error(`Google Meet API returned ${response.status}`);
  const data = await response.json() as { name?: string; meetingUri?: string };
  if (!data.name || !data.meetingUri) throw new Error('Google Meet API returned an incomplete space');
  return { spaceName: data.name, meetingUri: data.meetingUri };
};

export const addGoogleMeetCohosts = async (spaceName: string, emails: string[]) => {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REFRESH_TOKEN) throw new Error('Google Meet credentials are not configured');
  const auth = new google.auth.OAuth2(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET);
  auth.setCredentials({ refresh_token: GOOGLE_REFRESH_TOKEN });
  const token = await auth.getAccessToken();
  if (!token.token) throw new Error('Google Meet access token could not be created');
  const uniqueEmails = [...new Set(emails.map((email) => email.trim().toLowerCase()).filter(Boolean))];
  const results = await Promise.allSettled(uniqueEmails.map(async (email) => {
    const response = await fetch(`https://meet.googleapis.com/v2/${spaceName}/members`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, role: 'COHOST' }),
    });
    if (!response.ok && response.status !== 409) throw new Error(`Failed to add ${email}: ${response.status}`);
  }));
  const failed = results.filter((result) => result.status === 'rejected').length;
  // A bad/non-Google email must not prevent the Meet room itself from being
  // created. The caller can log the count and valid members still remain.
  return uniqueEmails.length - failed;
};
