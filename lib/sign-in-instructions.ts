/** What to send someone so they can sign in: the app's address and the Google account to use. */
export const signInInstructions = (appUrl: string, email: string) =>
  `Sign in at ${appUrl} with your Google account ${email}. You'll see the projects you've been given.`;

/** The same for an employee, who sees their own attendance, reports and reviews rather than projects. */
export const employeeSignInInstructions = (appUrl: string, email: string) =>
  `Sign in at ${appUrl} with your Google account ${email}. You'll see your own attendance, weekly reports and reviews.`;
