import { z } from 'zod'

const settings = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(3100),
    HOST: z.ipv4().default('127.0.0.1'),
    SEC_CONTACT_EMAIL: z.email().optional(),
    CG_API_KEY: z.string().trim().optional(),
    TWEL_API_KEY: z.string().trim().optional(),
    FINHUB_API_KEY: z.string().trim().optional(),
    ALPHA_API_KEY: z.string().trim().optional(),
    TIINGO_API_KEY: z.string().trim().optional(),
    TINGO_API_KEY: z.string().trim().optional(),
    GEMINI_API_KEY: z.string().trim().optional(),
    gemini_api_key: z.string().trim().optional(),
    GEMINI_MODEL: z.string().trim().optional(),
    OPENAI_API_KEY: z.string().trim().optional(),
    openai_api_key: z.string().trim().optional(),
    OPENAI_MODEL: z.string().trim().optional(),
    /** AI calls that Quant Lab may make in one day. Zero turns its AI off. */
    QUANT_AI_DAILY_CALLS: z.coerce.number().int().min(0).max(1000).default(40),
    TIINGO_DEVICE_IP: z
      .ipv4()
      .regex(/^(?:127\.0\.0\.1$|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/)
      .optional(),
    SUPABASE_URL: z
      .string()
      .regex(/^https:\/\/[a-z0-9]{20}\.supabase\.co$/)
      .optional(),
    SUPABASE_PUBLISHABLE_KEY: z
      .string()
      .regex(/^sb_publishable_[\w-]{16,}$/)
      .optional(),
  })
  .refine((c) => !c.SUPABASE_PUBLISHABLE_KEY || Boolean(c.SUPABASE_URL))
  .refine((c) => !c.TIINGO_DEVICE_IP || Boolean(c.TIINGO_API_KEY || c.TINGO_API_KEY))
export function config(input: NodeJS.ProcessEnv) {
  const result = settings.safeParse(input)
  if (!result.success)
    throw new Error(
      'Check HOST, PORT, SEC_CONTACT_EMAIL, Tiingo device/key and Supabase settings in apps/api/.env',
    )
  return result.data
}
