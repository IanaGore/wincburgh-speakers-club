import { Resend } from 'resend'

const resend = new Resend(process.env.RESEND_API_KEY || 're_placeholder_for_build')
const CLUB_NAME = process.env.RESEND_CLUB_NAME ?? process.env.NEXT_PUBLIC_CLUB_NAME ?? 'Winchburgh Speakers Club'
const FROM = process.env.RESEND_FROM_EMAIL ?? `${CLUB_NAME} <noreply@winchburghspeakersclub.uk>`

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
}

export async function sendInviteEmail(
  to: string,
  firstName: string,
  joinUrl: string,
  expiresAt: Date
): Promise<void> {
  const expiry = expiresAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  await resend.emails.send({
    from: FROM,
    to,
    subject: `Your invitation to join ${CLUB_NAME}`,
    html: `
      <p>Hi ${esc(firstName)},</p>
      <p>You've been invited to create your member account at ${CLUB_NAME}.</p>
      <p><a href="${esc(joinUrl)}" style="background:#7c3aed;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;display:inline-block;margin:16px 0">Set up your account</a></p>
      <p>This link expires on <strong>${esc(expiry)}</strong>.</p>
      <p>If you weren't expecting this, you can ignore it safely.</p>
    `,
  })
}

export async function sendEnquiryReply(
  to: string,
  enquirerName: string,
  adminName: string,
  body: string,
  originalMessage: string,
  enquiryId: string,
): Promise<void> {
  await resend.emails.send({
    from: `${esc(adminName)} · Winchburgh Speakers Club <noreply@winchburghspeakersclub.uk>`,
    replyTo: `reply+${enquiryId}@winchburghspeakersclub.uk`,
    to,
    subject: 'Re: Your message to Winchburgh Speakers Club',
    html: `
      <p>Hi ${esc(enquirerName)},</p>
      <p>${esc(body).replace(/\n/g, '<br/>')}</p>
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0"/>
      <p style="color:#94a3b8;font-size:13px">Your original message:</p>
      <blockquote style="border-left:3px solid #e2e8f0;margin:0;padding:0 0 0 16px;color:#64748b;font-size:13px">
        ${esc(originalMessage).replace(/\n/g, '<br/>')}
      </blockquote>
    `,
  })
}

export interface ContactPayload {
  name: string
  email: string
  phone?: string
  topic?: string
  message: string
}

export async function sendContactNotification(
  adminEmail: string,
  payload: ContactPayload
): Promise<void> {
  await resend.emails.send({
    from: FROM,
    to: adminEmail,
    subject: `New contact message from ${payload.name}`,
    html: `
      <p><strong>From:</strong> ${esc(payload.name)} (${esc(payload.email)})</p>
      ${payload.phone ? `<p><strong>Phone:</strong> ${esc(payload.phone)}</p>` : ''}
      ${payload.topic ? `<p><strong>Topic:</strong> ${esc(payload.topic)}</p>` : ''}
      <hr/>
      <p>${esc(payload.message).replace(/\n/g, '<br/>')}</p>
    `,
  })
}

export async function sendRsvpConfirmation(
  to: string,
  firstName: string,
  meetingDate: string,
  venue: string
): Promise<void> {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? ''
  await resend.emails.send({
    from: FROM,
    to,
    subject: `Your RSVP is confirmed — ${CLUB_NAME}`,
    html: `
      <p>Hi ${firstName},</p>
      <p>You're confirmed for our meeting on <strong>${meetingDate}</strong> at <strong>${venue}</strong>.</p>
      <p>Your first three visits are free — just turn up and introduce yourself.</p>
      <p>After your first visit, we'll send you an invite link to set up your member account on the website.</p>
      <p>We look forward to meeting you!</p>
      <p><a href="${siteUrl}">${CLUB_NAME}</a></p>
    `,
  })
}

export async function sendMemberRequestNotification(
  adminEmail: string,
  firstName: string,
  lastName: string | null,
  email: string
): Promise<void> {
  const adminUrl = process.env.NEXT_PUBLIC_SITE_URL ?? ''
  const fullName = [firstName, lastName].filter(Boolean).join(' ')
  await resend.emails.send({
    from: FROM,
    to: adminEmail,
    subject: `Member registration request from ${esc(fullName)}`,
    html: `
      <p>${esc(fullName)} (${esc(email)}) has registered as an existing club member.</p>
      <p>An invite link has been sent to them automatically — no action needed unless there's a problem.</p>
      <p><a href="${esc(adminUrl)}/admin/enquiries?tab=rsvps">View in enquiries →</a></p>
    `,
  })
}

export async function sendCommunicationEmail({
  to,
  toName,
  communicationId,
  senderTitle,
  subject,
  body,
  attachmentUrls,
}: {
  to: string
  toName: string
  communicationId: string
  senderTitle: string
  subject: string
  body: string
  attachmentUrls: string[]
}): Promise<void> {
  await resend.emails.send({
    from: `${esc(senderTitle)} · Winchburgh Speakers Club <noreply@winchburghspeakersclub.uk>`,
    replyTo: `reply+comm-${communicationId}@winchburghspeakersclub.uk`,
    to,
    subject,
    html: `
      <p>Hi ${esc(toName)},</p>
      <p>${esc(body).replace(/\n/g, '<br/>')}</p>
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0"/>
      <p style="color:#94a3b8;font-size:13px">
        Winchburgh Speakers Club ·
        <a href="https://winchburghspeakersclub.uk" style="color:#94a3b8">winchburghspeakersclub.uk</a>
      </p>
    `,
    ...(attachmentUrls.length > 0 && {
      attachments: attachmentUrls.map(url => ({
        path: url,
        filename: url.split('/').pop() ?? 'attachment',
      })),
    }),
  })
}

export async function sendCorrespondenceReply({
  to,
  toName,
  subject,
  body,
  correspondenceId,
}: {
  to: string
  toName: string
  subject: string
  body: string
  correspondenceId: string
}): Promise<void> {
  await resend.emails.send({
    from: 'Winchburgh Speakers Club <president@winchburghspeakersclub.uk>',
    replyTo: `reply+corr-${correspondenceId}@winchburghspeakersclub.uk`,
    to,
    subject: /^re:/i.test(subject) ? subject : `Re: ${subject}`,
    html: `
      <p>Hi ${esc(toName || 'there')},</p>
      <p>${esc(body).replace(/\n/g, '<br/>')}</p>
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0"/>
      <p style="color:#94a3b8;font-size:13px">
        Winchburgh Speakers Club ·
        <a href="https://winchburghspeakersclub.uk" style="color:#94a3b8">winchburghspeakersclub.uk</a>
      </p>
    `,
  })
}

export async function sendSpeechFeedbackNotification({
  to,
  speakerName,
  speechTitle,
  speechId,
  feedbackType,
  authorLabel,
}: {
  to: string
  speakerName: string
  speechTitle: string
  speechId: string
  feedbackType: 'evaluation' | 'audience_note'
  authorLabel: string
}): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey || apiKey === 're_placeholder_for_build') return
  const lowerTo = to.trim().toLowerCase()
  if (
    !lowerTo ||
    lowerTo.endsWith('.test') ||
    lowerTo.endsWith('.invalid') ||
    lowerTo.endsWith('@example.com')
  ) {
    return
  }

  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://winchburghspeakersclub.uk').replace(
    /\/$/,
    '',
  )
  const link = `${baseUrl}/member/speeches?tab=speeches#speech-${encodeURIComponent(speechId)}`
  const firstName = speakerName.trim().split(/\s+/)[0] || 'there'
  const heading =
    feedbackType === 'evaluation'
      ? `${authorLabel} added your evaluation`
      : `${authorLabel} left you a feedback note`
  const subject =
    feedbackType === 'evaluation'
      ? `New evaluation on "${speechTitle}"`
      : `New feedback note on "${speechTitle}"`

  await resend.emails.send({
    from: FROM,
    to: lowerTo,
    subject,
    html: `
      <p>Hi ${esc(firstName)},</p>
      <p><strong>${esc(heading)}</strong> for your speech &ldquo;${esc(speechTitle)}&rdquo;.</p>
      <p>For your privacy, written feedback is kept inside the member portal only.</p>
      <p><a href="${esc(link)}" style="background:#2d5d7b;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;display:inline-block;margin:16px 0">Read your feedback</a></p>
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0"/>
      <p style="color:#64748b;font-size:13px">
        ${esc(CLUB_NAME)} · You can turn off speech feedback emails anytime from the Speech Tracker.
      </p>
    `,
  })
}

export async function sendRoleAssignedNotification({
  to,
  memberName,
  roleName,
  meetingDate,
  resourceSlug,
}: {
  to: string
  memberName: string
  roleName: string
  meetingDate: string
  resourceSlug: string | null
}): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey || apiKey === 're_placeholder_for_build') return
  const lowerTo = to.trim().toLowerCase()
  if (
    !lowerTo ||
    lowerTo.endsWith('.test') ||
    lowerTo.endsWith('.invalid') ||
    lowerTo.endsWith('@example.com')
  ) {
    return
  }

  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://winchburghspeakersclub.uk').replace(
    /\/$/,
    '',
  )
  const firstName = memberName.trim().split(/\s+/)[0] || 'there'
  const formattedDate = new Date(meetingDate).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
  const dashboardLink = `${baseUrl}/member/dashboard`
  const guideLink = resourceSlug
    ? `${baseUrl}/member/resources/${encodeURIComponent(resourceSlug)}`
    : null

  await resend.emails.send({
    from: FROM,
    to: lowerTo,
    subject: `Your role for ${formattedDate}: ${roleName}`,
    html: `
      <p>Hi ${esc(firstName)},</p>
      <p>You&rsquo;ve been drawn from the hat for <strong>${esc(roleName)}</strong> at our meeting on <strong>${esc(formattedDate)}</strong>.</p>
      <p>Thank you for helping keep club nights running smoothly! After taking on a drawn role, you&rsquo;ll get a cooldown session before re-entering the draw.</p>
      <p style="margin:20px 0">
        <a href="${esc(dashboardLink)}" style="background:#2d5d7b;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;display:inline-block;margin-right:10px">View upcoming session</a>
        ${
          guideLink
            ? `<a href="${esc(guideLink)}" style="background:#eef4f8;color:#1e3a5f;padding:12px 24px;border-radius:6px;text-decoration:none;display:inline-block;border:1px solid #cbd5e1">Read your role guide</a>`
            : ''
        }
      </p>
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0"/>
      <p style="color:#64748b;font-size:13px">
        ${esc(CLUB_NAME)} · Tip: Volunteer for any role early to earn extra sessions of draw immunity!
      </p>
    `,
  })
}
