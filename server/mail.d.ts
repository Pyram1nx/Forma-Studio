export interface Mail {
  to: string
  subject: string
  text: string
  html: string
}
export type SendMail = (mail: Mail) => Promise<void>

export function envMailer(env: Record<string, string | undefined>, fetchFn?: typeof fetch): SendMail | null
export function resetEmail(to: string, code: string, minutes: number): Mail
