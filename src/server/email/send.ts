/**
 * Outbound transactional email through Resend's HTTP API.
 *
 * Resend is used instead of SMTP so the same code works on serverless (Netlify) and in Docker,
 * and no extra dependency is needed: the API is a single authenticated `fetch`.
 *
 * Delivery is optional for the app: when `RESEND_API_KEY` or `EMAIL_FROM` is missing, sending
 * returns `notConfigured` and the forgot-password flow still responds the same way to users
 * (no account enumeration), while the server log records why no mail went out.
 */
export type SendEmailInput = {
  to: string;
  subject: string;
  html: string;
  text: string;
};

export type SendEmailResult =
  | { ok: true }
  | { ok: false; reason: "notConfigured" | "failed" };

const RESEND_API_URL = "https://api.resend.com/emails";

function readEnv(name: string): string {
  return (process.env[name] ?? "").trim();
}

/** True when both a Resend key and a sender address are present. */
export function isEmailDeliveryConfigured(): boolean {
  return readEnv("RESEND_API_KEY") !== "" && readEnv("EMAIL_FROM") !== "";
}

export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const apiKey = readEnv("RESEND_API_KEY");
  const from = readEnv("EMAIL_FROM");
  if (apiKey === "" || from === "") return { ok: false, reason: "notConfigured" };

  try {
    const response = await fetch(RESEND_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [input.to],
        subject: input.subject,
        html: input.html,
        text: input.text,
      }),
    });

    if (!response.ok) {
      // Log only the status: the request body contains the recipient and reset link.
      console.error(`[email] Resend rejected the message with status ${response.status}`);
      return { ok: false, reason: "failed" };
    }

    return { ok: true };
  } catch (error) {
    // The message body may include the reset link, so do not log the request/response payload.
    console.error("[email] could not reach Resend", error instanceof Error ? error.message : error);
    return { ok: false, reason: "failed" };
  }
}
