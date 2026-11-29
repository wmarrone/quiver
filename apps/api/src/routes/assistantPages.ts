import { htmlEscape } from '../services/assistant/assistantCrypto'
import { ARROW_LOGO } from './assistantBrandLogo'

const PRODUCT_NAME = 'Assistant Connector'

const BOT_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/></svg>`

const PAGE_STYLE = `<style>
body{margin:0;min-height:100vh;background:#f4f1ea;color:#1c1917;font-family:ui-sans-serif,system-ui,sans-serif}
main{max-width:32rem;margin:0 auto;padding:3rem 1.25rem}
.card{background:#fff;border:1px solid #e7e5e4;border-radius:.75rem;padding:1.75rem 1.5rem;box-shadow:0 1px 2px rgba(28,25,23,.06)}
.brand-logo{display:block;width:11rem;height:auto;margin:0 0 1.25rem}
.product{margin:0 0 .35rem;font-size:.75rem;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:#78716c}
h1{display:flex;align-items:center;gap:.6rem;margin:0 0 1rem;font-size:1.5rem;font-weight:600;letter-spacing:-.02em}
h1 svg{width:1.75rem;height:1.75rem;flex:none}
p{line-height:1.5}
form{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:1.25rem}
label{display:flex;align-items:flex-start;gap:.5rem;width:100%;margin:0 0 .25rem;line-height:1.4}
button{font:inherit;border:1px solid #1c1917;background:#1c1917;color:#fff;border-radius:.375rem;padding:.45rem .9rem;cursor:pointer}
button[value="deny"]{background:transparent;color:#1c1917}
a{color:inherit}
</style>`

export function page(title: string, body: string, options?: { icon?: boolean }): string {
  const heading = options?.icon === true ? `${BOT_ICON}${htmlEscape(title)}` : htmlEscape(title)
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${htmlEscape(title)}</title>${PAGE_STYLE}</head>
<body>
<main>
<div class="card">
${ARROW_LOGO}
${title === PRODUCT_NAME ? '' : `<p class="product">${PRODUCT_NAME}</p>`}
<h1>${heading}</h1>
${body}
</div>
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
      PRODUCT_NAME,
      `<p>Sign in to Quiver first.</p><p><a href="${htmlEscape(options.spaLoginUrl)}">Sign in</a></p>`,
      { icon: true },
    )
  }
  return page(
    'Check assistant sign-in',
    `<p>This checks that your Quiver account can sign in for an assistant. It does not connect an assistant.</p>
<p>To connect Claude or Grok Bot, start from that assistant. The steps are in Quiver under Assistant Connector.</p>
<form method="post" action="/auth/assistant/connect">
<input type="hidden" name="csrf" value="${htmlEscape(options.csrfToken)}">
<button type="submit">Check sign-in</button>
</form>`,
    { icon: true },
  )
}

export function consentPage(options: {
  kind: 'connector' | 'settings'
  connectorName: string
  redirectHost: string
  userLabel: string
  email: string
  csrfToken: string
  slug: string
  replacing: boolean
  /** Unticked box. Shown only when write was requested and the setting is on. */
  offerWrite?: boolean
  /** True for Platform-home users (R1). Changes consent wording to full platform reach + PHI notice. */
  isOperator?: boolean
}): string {
  if (options.kind === 'settings') {
    const replaces = options.replacing
      ? '<p><strong>Finishing disconnects the assistant that is connected now.</strong></p>'
      : ''
    return page(
      'Sign-in works',
      `<p>Signed in as ${htmlEscape(options.userLabel)} (${htmlEscape(options.email)}). Your account can sign in for an assistant.</p>
<p>No assistant was connected. To connect one, start from Claude or Grok Bot.</p>
${replaces}
<form method="post" action="/auth/assistant/consent">
<input type="hidden" name="csrf" value="${htmlEscape(options.csrfToken)}">
<input type="hidden" name="slug" value="${htmlEscape(options.slug)}">
<button type="submit" name="decision" value="approve">Finish</button>
<button type="submit" name="decision" value="deny">Cancel</button>
</form>`,
      { icon: true },
    )
  }
  const warning = options.replacing
    ? '<p><strong>Approve replaces the assistant that is already connected.</strong></p>'
    : ''
  const offerWrite = options.offerWrite === true
  const writeBox = offerWrite
    ? `<label><input type="checkbox" name="write" value="1"> Let the assistant make changes</label>
<p>One connection is shared by every assistant that uses this sign-in, including every Cursor-hosted agent on the shared callback. Reconnecting without this box resets the connection to read only.</p>`
    : ''
  const asking =
    options.isOperator === true
      ? offerWrite
        ? 'is asking to read and make changes, as you, in every organization on the platform. Patient health information is never shared with the assistant.'
        : 'is asking to read data, as you, in every organization on the platform. Patient health information is never shared with the assistant.'
      : offerWrite
        ? 'is asking to read practice, location, and operating-unit data, financial and operational KPI totals, and metric definitions, and to make changes, as you, in any organization you belong to.'
        : 'is asking to read practice, location, and operating-unit data, financial and operational KPI totals, and metric definitions as you, in any organization you belong to.'
  return page(
    'Allow assistant access',
    `<p><strong>${htmlEscape(options.connectorName)}</strong> at ${htmlEscape(options.redirectHost)} ${asking}</p>
<p>Signed in as ${htmlEscape(options.userLabel)} (${htmlEscape(options.email)}).</p>
${warning}
<form method="post" action="/auth/assistant/consent">
${writeBox}
<input type="hidden" name="csrf" value="${htmlEscape(options.csrfToken)}">
<input type="hidden" name="slug" value="${htmlEscape(options.slug)}">
<button type="submit" name="decision" value="approve">Approve</button>
<button type="submit" name="decision" value="deny">Deny</button>
</form>`,
    { icon: true },
  )
}

export function messagePage(title: string, message: string): string {
  return page(title, `<p>${htmlEscape(message)}</p>`)
}
