import dotenv from 'dotenv'
import { resolve } from 'node:path'

dotenv.config({ quiet: true })
dotenv.config({ path: resolve(process.cwd(), '..', '.env'), override: false, quiet: true })

export const PORT = Number(process.env.PORT ?? 8787)
export const HOST = process.env.HOST ?? '127.0.0.1'
export const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173'
