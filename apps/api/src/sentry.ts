import * as Sentry from "@sentry/node";

/**
 * Sentry for the API. Must run before any other import that we want instrumented, so main.ts calls it first.
 * No-op unless SENTRY_DSN is set. There is deliberately no built-in default: Railway sets
 * RAILWAY_ENVIRONMENT_NAME=production for everyone, so a fallback keyed on it sent every
 * self-hoster's errors to our project. Request bodies, headers and cookies are stripped:
 * runs and corrections are customer content and never leave the box.
 */
export function initSentry(): void {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return;
  Sentry.init({
    dsn,
    environment: process.env.RAILWAY_ENVIRONMENT_NAME ?? process.env.NODE_ENV ?? "development",
    release: process.env.RAILWAY_GIT_COMMIT_SHA,
    tracesSampleRate: 0.1,
    beforeSend(event) {
      if (event.request) {
        event.request.data = undefined;
        event.request.headers = undefined;
        event.request.cookies = undefined;
        event.request.query_string = undefined;
      }
      for (const ex of event.exception?.values ?? []) {
        if (ex.value) ex.value = scrubErrorMessage(ex.value);
      }
      if (event.message) event.message = scrubErrorMessage(event.message);
      return event;
    },
  });
}

/**
 * Database errors carry values: Drizzle appends the bound parameters to "Failed query", and
 * Postgres names the offending row in "Key (email)=(a@b.co)". Those are customer content, so the
 * statement shape goes to Sentry and the values do not.
 */
export function scrubErrorMessage(message: string): string {
  return message
    .replace(/\bparams:[\s\S]*$/i, "params: [redacted]")
    .replace(/\)=\([^)]*\)/g, ")=([redacted])");
}
