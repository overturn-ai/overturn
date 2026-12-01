import { z } from "zod";

const configSchema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().default(4000),
  HOST: z.string().default("0.0.0.0"),
  AUTH_SECRET: z.string().min(1).default("dev-secret-change-me"),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default("Overturn <login@example.com>"),
  WEB_URL: z.string().default("http://localhost:3000"),
  /**
   * Extra browser origins allowed to call this API with credentials, comma-separated.
   * WEB_URL's origin is always allowed; this is for preview deployments. Never use "*":
   * the session cookie is SameSite=None in production, so a reflected origin is a takeover.
   */
  CORS_ORIGINS: z.string().optional(),
<<<<<<< HEAD
  /**
   * Let the review webhook reach loopback and private addresses. For local development and
   * the test suite only: in production this is the difference between a webhook and an SSRF
   * primitive pointed at the cloud metadata endpoint.
   */
  ALLOW_PRIVATE_WEBHOOKS: z
    .union([z.boolean(), z.string()])
    .transform((v) => v === true || v === "1" || v === "true")
    .default(false),
=======
>>>>>>> origin/main
  OPENAI_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().optional(),
  OPENROUTER_API_KEY: z.string().optional(),
  /** Together AI: open-weight models for challenger replays, fine-tuning and hosting. */
  TOGETHER_API_KEY: z.string().optional(),
  /** Optional OpenAI-compatible gateway/proxy for the openai/ provider (Helicone, LiteLLM, a mock). */
  OPENAI_BASE_URL: z.string().optional(),
  TOGETHER_BASE_URL: z.string().default("https://api.together.xyz/v1"),
  /** Any OpenAI-compatible server (vLLM, Ollama, TGI, LM Studio): models are `local/<name>`. Air-gapped replay. */
  LOCAL_MODEL_BASE_URL: z.string().optional(),
  LOCAL_MODEL_API_KEY: z.string().optional(),
  /** Together project (proj_…); with it set, trained models get a dedicated endpoint before the gate. */
  TOGETHER_PROJECT_ID: z.string().optional(),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  JOBS_DISABLED: z
    .string()
    .optional()
    .transform((v) => v === "1" || v === "true"),
});

export type AppConfig = z.infer<typeof configSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = configSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid configuration: ${parsed.error.message}`);
  }
  return parsed.data;
}

export const APP_CONFIG = Symbol("APP_CONFIG");
