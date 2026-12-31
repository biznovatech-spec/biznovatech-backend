import 'dotenv/config'
import { z } from 'zod'

const production = process.env.NODE_ENV === 'production'
const env = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(?:ql)?$/ }),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  APP_ORIGINS: z.string().default('http://localhost:5173,http://127.0.0.1:5173'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HOST: z.string().default('127.0.0.1'),
  UPLOAD_DIR: z.string().default('./storage'),
}).parse(process.env)

export const origins = env.APP_ORIGINS.split(',').map((origin) => {
  const url = new URL(origin.trim())
  if (url.origin !== origin.trim() || !['http:', 'https:'].includes(url.protocol) || (production && url.protocol !== 'https:')) {
    throw new Error('APP_ORIGINS debe contener orígenes exactos. En producción se requiere HTTPS.')
  }
  return url.origin
})

if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) throw new Error('Configura secretos distintos para cada token.')

export const config = { ...env, production }
