import "reflect-metadata";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import { Logger, type LogLevel } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { AppModule } from "./app.module";
import { AllExceptionsFilter } from "./common/http-exception.filter";
import type { AppConfig } from "./config";

/** A refund event is a few kilobytes; nothing legitimate on these routes is near this. */
const WEBHOOK_BODY_LIMIT = 1024 * 1024;

/**
 * The browser origins allowed to call this API with credentials: WEB_URL's origin, plus
 * anything in CORS_ORIGINS. A request with no Origin header (curl, the SDKs, server-to-server)
 * is not a browser request and is never blocked here — API keys authenticate those.
 */
function corsOrigins(config: AppConfig): string[] {
  const allowed = new Set<string>();
  for (const raw of [config.WEB_URL, ...(config.CORS_ORIGINS?.split(",") ?? [])]) {
    const value = raw.trim();
    if (!value) continue;
    try {
      allowed.add(new URL(value).origin);
    } catch {
      throw new Error(`Not a URL, so it cannot be a CORS origin: ${value}`);
    }
  }
  return [...allowed];
}

const LEVELS: Record<AppConfig["LOG_LEVEL"], LogLevel[]> = {
  fatal: ["fatal"],
  error: ["fatal", "error"],
  warn: ["fatal", "error", "warn"],
  info: ["fatal", "error", "warn", "log"],
  debug: ["fatal", "error", "warn", "log", "debug"],
  trace: ["fatal", "error", "warn", "log", "debug", "verbose"],
};

export async function createApp(config: AppConfig): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.forRoot(config),
    new FastifyAdapter({ bodyLimit: 32 * 1024 * 1024, trustProxy: true }),
    {
      logger: LEVELS[config.LOG_LEVEL],
      // Provider webhooks are signed over the bytes they sent, so the raw body has to survive
      // parsing: an HMAC over re-serialized JSON would never match (apps/api/src/commerce).
      rawBody: true,
    },
  );
  // An allowlist, never a reflection. In production the session cookie is SameSite=None, so
  // `origin: true` would let any site the signed-in user visits make credentialed calls here
  // and read the answers — mint an API key, add an owner, export every case.
  await app.register(cors, {
    origin: corsOrigins(config),
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
  });
  await app.register(cookie);
  // The webhook endpoints are the only unauthenticated writes, so an oversized body is refused
  // before it is read: the rest of the API still accepts 32MB ingest payloads behind an API key.
  const fastify = app.getHttpAdapter().getInstance();
  fastify.addHook("onRequest", (req, reply, done) => {
    if (req.url?.startsWith("/v1/commerce/webhooks/")) {
      // A chunked request carries no Content-Length, so reading the header alone let an
      // unauthenticated caller stream up to the 32MB global limit past this check. These
      // endpoints are the only unauthenticated writes, so they must declare their size.
      const raw = req.headers["content-length"];
      const length = raw === undefined ? Number.NaN : Number(raw);
      if (!Number.isFinite(length) || length > WEBHOOK_BODY_LIMIT) {
        const declared = Number.isFinite(length);
        // Nothing drains the body we are refusing, so the connection goes with the answer.
        void reply
          .header("connection", "close")
          .status(declared ? 413 : 411)
          .send(
            declared
              ? { statusCode: 413, error: "Payload Too Large", message: "Body too large" }
              : {
                  statusCode: 411,
                  error: "Length Required",
                  message: "Webhook requests must send Content-Length",
                },
          );
        return;
      }
    }
    done();
  });
  // OTLP/HTTP protobuf bodies arrive as raw bytes
  app
    .getHttpAdapter()
    .getInstance()
    .addContentTypeParser("application/x-protobuf", { parseAs: "buffer" }, (_req, body, done) => {
      done(null, body);
    });
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();
  return app;
}

export async function startApp(config: AppConfig): Promise<NestFastifyApplication> {
  const app = await createApp(config);
  await app.listen({ port: config.PORT, host: config.HOST });
  new Logger("Bootstrap").log(`Overturn API listening on http://${config.HOST}:${config.PORT}`);
  return app;
}
