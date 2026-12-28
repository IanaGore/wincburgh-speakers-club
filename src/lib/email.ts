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

function getSiteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://winchburghspeakersclub.uk').replace(/\/$/, '')
}

function shouldSkipEmail(to: string): boolean {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey || apiKey === 're_placeholder_for_build') return true
  const lowerTo = to.trim().toLowerCase()
  return (
    !lowerTo ||
    lowerTo.endsWith('.test') ||
    lowerTo.endsWith('.invalid') ||
    lowerTo.endsWith('@example.com')
  )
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
  if (shouldSkipEmail(to)) return
  const siteUrl = getSiteUrl()
  await resend.emails.send({
    from: FROM,
    to,
    subject: `Your RSVP is confirmed — ${CLUB_NAME}`,
    html: `
      <p>Hi ${esc(firstName)},</p>
      <p>You're confirmed for our meeting on <strong>${esc(meetingDate)}</strong> at <strong>${esc(venue)}</strong>.</p>
      <p>Your first three visits are free — just turn up and introduce yourself.</p>
      <p>When you're ready to join the club, you can create your member portal account from our website.</p>
      <p>We look forward to meeting you!</p>
      <p><a href="${esc(siteUrl)}">${esc(CLUB_NAME)}</a></p>
    `,
  })
}

export async function sendRegistrationReceiptEmail(
  to: string,
  firstName: string
): Promise<void> {
  if (shouldSkipEmail(to)) return
  const siteUrl = getSiteUrl()
  await resend.emails.send({
    from: FROM,
    to,
    subject: `Registration received — ${CLUB_NAME}`,
    html: `
      <p>Hi ${esc(firstName)},</p>
      <p>Thanks for registering for the ${esc(CLUB_NAME)} member portal.</p>
      <p>Your account is currently awaiting committee approval. As soon as a committee member confirms your membership, we'll email you so you can sign in straight away.</p>
      <p>If you haven't been along to a meeting yet, you're very welcome to visit — see upcoming dates on <a href="${esc(siteUrl)}/meetings">${esc(siteUrl)}/meetings</a>.</p>
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0"/>
      <p style="color:#64748b;font-size:13px">${esc(CLUB_NAME)}</p>
    `,
  })
}

export async function sendAdminRegistrationAlertEmail(
  recipients: string[],
  applicant: {
    fullName: string
    email: string
    phone?: string | null
    note?: string | null
  }
): Promise<void> {
  const uniqueRecipients = [...new Set(recipients.map(r => r.trim().toLowerCase()))].filter(
    r => r && !shouldSkipEmail(r),
  )
  if (uniqueRecipients.length === 0) return

  const siteUrl = getSiteUrl()
  const membersUrl = `${siteUrl}/admin/members`
  const html = `
    <p><strong>${esc(applicant.fullName)}</strong> has registered for a member portal account and is awaiting approval.</p>
    <p><strong>Email:</strong> ${esc(applicant.email)}</p>
    ${applicant.phone ? `<p><strong>Phone:</strong> ${esc(applicant.phone)}</p>` : ''}
    ${applicant.note ? `<p><strong>Note:</strong> ${esc(applicant.note).replace(/\n/g, '<br/>')}</p>` : ''}
    <p><a href="${esc(membersUrl)}" style="background:#2d5d7b;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;display:inline-block;margin:16px 0">Review pending approvals</a></p>
    <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0"/>
    <p style="color:#64748b;font-size:13px">${esc(CLUB_NAME)} · Admin notification</p>
  `

  const results = await Promise.allSettled(
    uniqueRecipients.map(to =>
      resend.emails.send({
        from: FROM,
        to,
        subject: `New member registration awaiting approval: ${applicant.fullName}`,
        html,
      }),
    ),
  )
  for (const r of results) {
    if (r.status === 'rejected') {
      console.error('Admin registration alert email failed:', r.reason)
    }
  }
}

export async function sendRegistrationApprovedEmail(
  to: string,
  firstName: string
): Promise<void> {
  if (shouldSkipEmail(to)) return
  const siteUrl = getSiteUrl()
  const loginUrl = `${siteUrl}/login`
  await resend.emails.send({
    from: FROM,
    to,
    subject: `Your ${CLUB_NAME} account is approved!`,
    html: `
      <p>Hi ${esc(firstName)},</p>
      <p>Great news — your ${esc(CLUB_NAME)} member portal account has been approved by the committee.</p>
      <p>You can now sign in with the email address and password you chose when registering to volunteer for meeting roles, track your speeches, and access club resources.</p>
      <p><a href="${esc(loginUrl)}" style="background:#2d5d7b;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;display:inline-block;margin:16px 0">Sign in to the portal</a></p>
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0"/>
      <p style="color:#64748b;font-size:13px">${esc(CLUB_NAME)}</p>
    `,
  })
}

export async function sendRegistrationDeclinedEmail(
  to: string,
  firstName: string
): Promise<void> {
  if (shouldSkipEmail(to)) return
  const siteUrl = getSiteUrl()
  const getStartedUrl = `${siteUrl}/get-started`
  await resend.emails.send({
    from: FROM,
    to,
    subject: `Update on your ${CLUB_NAME} registration`,
    html: `
      <p>Hi ${esc(firstName)},</p>
      <p>Thank you for your interest in ${esc(CLUB_NAME)}. Member portal accounts are reserved for current club members, so we haven't been able to approve this registration just yet.</p>
      <p>If you'd like to visit a meeting or think this was a mistake, please let us know via our website and we'll be glad to help.</p>
      <p><a href="${esc(getStartedUrl)}" style="background:#2d5d7b;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;display:inline-block;margin:16px 0">Get in touch or visit a meeting</a></p>
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0"/>
      <p style="color:#64748b;font-size:13px">${esc(CLUB_NAME)}</p>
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
