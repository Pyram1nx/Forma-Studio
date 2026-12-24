import type { Db } from './db.js'
import type { SendMail } from './mail.js'

export interface HandlerOptions {
  /** Storage to use; defaults to Neon from env.DATABASE_URL. */
  db?: Db
  /** Environment; defaults to process.env, read on every request. */
  env?: Record<string, string | undefined>
  /** Sends email; defaults to Brevo from env.BREVO_API_KEY and env.MAIL_FROM. */
  sendMail?: SendMail
}

export function createHandler(opts?: HandlerOptions): (request: Request) => Promise<Response>
export const handle: (request: Request) => Promise<Response>
