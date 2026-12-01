import * as Sentry from "@sentry/nextjs";

export async function register() {
  // No built-in default: Railway sets RAILWAY_ENVIRONMENT_NAME=production for every deploy,
  // so a fallback keyed on it shipped self-hosters' errors to our Sentry project.
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return;
  Sentry.init({
    dsn,
    environment: process.env.RAILWAY_ENVIRONMENT_NAME ?? process.env.NODE_ENV,
    tracesSampleRate: 0.2,
  });
}

export const onRequestError = Sentry.captureRequestError;
