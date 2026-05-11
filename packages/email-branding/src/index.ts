/**
 * Email-safe hex colors aligned with Quiver web (cyan primary on slate) —
 * see packages/core-ui/src/styles/globals.css (nova / cyan ramp).
 */
export const QUIVER_EMAIL_BRAND = {
  productName: 'Quiver',
  /** ~ cyan-600 */
  primaryHex: '#0891b2',
  /** ~ slate-50 */
  backgroundHex: '#f8fafc',
  /** ~ slate-900 */
  foregroundHex: '#0f172a',
  /** ~ slate-500 */
  mutedHex: '#64748b',
  /** ~ slate-200 borders */
  borderHex: '#e2e8f0',
  fontFamily:
    "'Inter Variable', Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif",
} as const

export type LoginOtpEmailInput = {
  code: string
  /** Validity window copy, e.g. 10 */
  minutesValid: number
  productName?: string
  primaryHex?: string
  backgroundHex?: string
  foregroundHex?: string
  mutedHex?: string
  borderHex?: string
}

/**
 * Table-based HTML for broad mail-client compatibility.
 */
export function buildLoginOtpEmailHtml(input: LoginOtpEmailInput): string {
  const product = input.productName ?? QUIVER_EMAIL_BRAND.productName
  const primary = input.primaryHex ?? QUIVER_EMAIL_BRAND.primaryHex
  const bg = input.backgroundHex ?? QUIVER_EMAIL_BRAND.backgroundHex
  const fg = input.foregroundHex ?? QUIVER_EMAIL_BRAND.foregroundHex
  const muted = input.mutedHex ?? QUIVER_EMAIL_BRAND.mutedHex
  const border = input.borderHex ?? QUIVER_EMAIL_BRAND.borderHex
  const font = QUIVER_EMAIL_BRAND.fontFamily
  const code = escapeHtml(input.code)
  const minutes = escapeHtml(String(input.minutesValid))

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${escapeHtml(product)} sign-in code</title></head>
<body style="margin:0;padding:24px;background:${bg};font-family:${font};color:${fg};">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid ${border};overflow:hidden;">
    <tr><td style="padding:24px 28px 8px;font-size:20px;font-weight:600;color:${fg};">${escapeHtml(product)}</td></tr>
    <tr><td style="padding:8px 28px 4px;font-size:15px;line-height:1.5;color:${muted};">Use this code to finish signing in. It expires in ${minutes} minutes.</td></tr>
    <tr><td style="padding:24px 28px 32px;text-align:center;">
      <div style="display:inline-block;padding:16px 28px;border-radius:10px;background:${bg};border:1px solid ${border};font-size:28px;font-weight:700;letter-spacing:0.2em;color:${primary};font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;">${code}</div>
    </td></tr>
    <tr><td style="padding:0 28px 24px;font-size:13px;line-height:1.5;color:${muted};">If you did not request this code, you can ignore this message.</td></tr>
  </table>
</body>
</html>`
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** Cognito `ClientMetadata` keys (short values; set server-side only). */
export function quiverOtpEmailClientMetadata(overrides?: {
  productName?: string
  primaryHex?: string
  backgroundHex?: string
  foregroundHex?: string
  mutedHex?: string
}): Record<string, string> {
  return {
    productName: overrides?.productName ?? QUIVER_EMAIL_BRAND.productName,
    primaryHex: overrides?.primaryHex ?? QUIVER_EMAIL_BRAND.primaryHex,
    backgroundHex: overrides?.backgroundHex ?? QUIVER_EMAIL_BRAND.backgroundHex,
    foregroundHex: overrides?.foregroundHex ?? QUIVER_EMAIL_BRAND.foregroundHex,
    mutedHex: overrides?.mutedHex ?? QUIVER_EMAIL_BRAND.mutedHex,
  }
}
