import { he } from "@/lib/i18n/he";

export type PasswordResetEmailContent = {
  subject: string;
  html: string;
  text: string;
};

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Builds the Hebrew reset email. Kept separate from sending so it can be rendered in tests and
 * so no caller can accidentally interpolate an unescaped value into the HTML.
 */
export function buildPasswordResetEmail(input: {
  resetUrl: string;
  expiresInMinutes: number;
}): PasswordResetEmailContent {
  const copy = he.passwordResetEmail;
  const safeUrl = escapeHtml(input.resetUrl);
  const expiry = escapeHtml(copy.expiry(input.expiresInMinutes));

  const html = `<!doctype html>
<html lang="he" dir="rtl">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(copy.subject)}</title>
  </head>
  <body style="margin:0;padding:24px;background:#f6efe3;font-family:Arial,'Helvetica Neue',Helvetica,sans-serif;direction:rtl;color:#2f2a24;">
    <div style="max-width:520px;margin:0 auto;background:#fffdf9;border:1px solid #e7dccb;border-radius:16px;padding:28px;">
      <h1 style="margin:0 0 16px;font-size:22px;color:#2f2a24;">${escapeHtml(copy.heading)}</h1>
      <p style="margin:0 0 16px;font-size:15px;line-height:1.6;">${escapeHtml(copy.intro)}</p>
      <p style="margin:24px 0;text-align:center;">
        <a href="${safeUrl}" style="display:inline-block;background:#b4532a;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:10px;font-size:15px;font-weight:600;">${escapeHtml(copy.button)}</a>
      </p>
      <p style="margin:0 0 12px;font-size:14px;line-height:1.6;">${expiry}</p>
      <p style="margin:0 0 16px;font-size:12px;line-height:1.5;color:#7a736a;word-break:break-all;">${safeUrl}</p>
      <p style="margin:0;font-size:13px;line-height:1.6;color:#7a736a;">${escapeHtml(copy.ignore)}</p>
    </div>
  </body>
</html>`;

  const text = [
    copy.heading,
    "",
    copy.intro,
    "",
    input.resetUrl,
    "",
    copy.expiry(input.expiresInMinutes),
    copy.ignore,
  ].join("\n");

  return { subject: copy.subject, html, text };
}
