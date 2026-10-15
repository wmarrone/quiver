import { htmlEscape } from '../services/assistant/assistantCrypto'

export function page(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>${htmlEscape(title)}</title></head>
<body>
<main>
<h1>${htmlEscape(title)}</h1>
${body}
</main>
</body>
</html>`
}

export function connectPage(options: {
  signedIn: boolean
  csrfToken: string | null
  spaLoginUrl: string
}): string {
  if (!options.signedIn || options.csrfToken == null) {
    return page(
      'Connect an assistant',
      `<p>Sign in to Quiver first.</p><p><a href="${htmlEscape(options.spaLoginUrl)}">Sign in</a></p>`,
    )
  }
  return page(
    'Connect an assistant',
    `<p>Connecting lets an assistant read practice, location, and operating-unit data as you. Tax IDs and practice and location contact details are sent to the assistant host as sensitive business data (no PHI).</p>
<form method="post" action="/auth/assistant/connect">
<input type="hidden" name="csrf" value="${htmlEscape(options.csrfToken)}">
<button type="submit">Continue</button>
</form>`,
  )
}

export function consentPage(options: {
  connectorName: string
  redirectHost: string
  userLabel: string
  email: string
  csrfToken: string
  slug: string
  replacing: boolean
}): string {
  const warning = options.replacing
    ? '<p><strong>Approve replaces the assistant that is already connected.</strong></p>'
    : ''
  return page(
    'Allow assistant access',
    `<p><strong>${htmlEscape(options.connectorName)}</strong> at ${htmlEscape(options.redirectHost)} is asking to read practice, location, and operating-unit data as you.</p>
<p>Signed in as ${htmlEscape(options.userLabel)} (${htmlEscape(options.email)}).</p>
${warning}
<form method="post" action="/auth/assistant/consent">
<input type="hidden" name="csrf" value="${htmlEscape(options.csrfToken)}">
<input type="hidden" name="slug" value="${htmlEscape(options.slug)}">
<button type="submit" name="decision" value="approve">Approve</button>
<button type="submit" name="decision" value="deny">Deny</button>
</form>`,
  )
}

export function messagePage(title: string, message: string): string {
  return page(title, `<p>${htmlEscape(message)}</p>`)
}
