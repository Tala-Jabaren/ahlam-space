import 'server-only'
import { Resend } from 'resend'

// Only the slice of Resend's API this module actually calls - lets tests
// pass a fake object shaped like { emails: { send }, batch: { send } }
// instead of a real Resend instance, without ever touching the network.
export type MailerLike = {
  emails: {
    send: Resend['emails']['send']
  }
  batch: {
    send: Resend['batch']['send']
  }
}

export type EmailMessage = {
  to: string[]
  subject: string
  html: string
  text: string
  replyTo?: string
}

export type BatchEmailMessage = EmailMessage & {
  headers?: Record<string, string>
}

// Resend's batch endpoint caps a single call at 100 emails (see
// https://resend.com/docs/dashboard/emails/batch-sending#limitations) -
// callers sending to more recipients than this chunk their own list and
// call sendBatchEmails once per chunk; this just guards against a caller
// forgetting to.
export const MAX_BATCH_SIZE = 100

export function createMailer(): MailerLike {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) {
    throw new Error('RESEND_API_KEY is not configured.')
  }
  return new Resend(apiKey)
}

export async function sendEmail(mailer: MailerLike, message: EmailMessage) {
  const from = process.env.EMAIL_FROM
  if (!from) {
    throw new Error('EMAIL_FROM is not configured.')
  }

  return mailer.emails.send({
    from,
    to: message.to,
    subject: message.subject,
    html: message.html,
    text: message.text,
    ...(message.replyTo ? { replyTo: message.replyTo } : {}),
  })
}

// Sends up to MAX_BATCH_SIZE distinct, individually-addressed emails
// (each with its own `to`/html/text/headers) in one Resend API call -
// for a personalized send to many recipients at once, not for one email
// broadcast to many addresses (use `to: [...]` on sendEmail for that).
// Callers are expected to never pass an empty array (chunk a real
// recipient list instead) - this throws rather than making an empty API
// call, so that mistake fails loudly instead of silently.
export async function sendBatchEmails(mailer: MailerLike, messages: BatchEmailMessage[]) {
  const from = process.env.EMAIL_FROM
  if (!from) {
    throw new Error('EMAIL_FROM is not configured.')
  }
  if (messages.length === 0) {
    throw new Error('sendBatchEmails: messages must not be empty.')
  }
  if (messages.length > MAX_BATCH_SIZE) {
    throw new Error(`sendBatchEmails: ${messages.length} messages exceeds the ${MAX_BATCH_SIZE}-per-call limit.`)
  }

  return mailer.batch.send(
    messages.map((message) => ({
      from,
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
      ...(message.replyTo ? { replyTo: message.replyTo } : {}),
      ...(message.headers ? { headers: message.headers } : {}),
    }))
  )
}
