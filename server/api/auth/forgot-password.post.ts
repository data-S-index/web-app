import { z } from "zod";
import { randomBytes, createHash } from "crypto";
import { Resend } from "resend";
import { checkRateLimit, getRateLimitIdentifier } from "../../utils/rateLimit";

const FORGOT_PASSWORD_IP_RATE_LIMIT = {
  maxRequests: 10,
  windowSeconds: 15 * 60,
  keyPrefix: "auth:forgot-password:ip",
};

const FORGOT_PASSWORD_EMAIL_RATE_LIMIT = {
  maxRequests: 3,
  windowSeconds: 15 * 60,
  keyPrefix: "auth:forgot-password:email",
};

const schema = z.object({
  email: z.email("Must be a valid email address"),
});

export default defineEventHandler(async (event) => {
  const identifier = await getRateLimitIdentifier(event);
  const ipRateLimitResult = await checkRateLimit(
    identifier,
    FORGOT_PASSWORD_IP_RATE_LIMIT,
  );

  if (!ipRateLimitResult.allowed) {
    throw createError({
      statusCode: 429,
      statusMessage: "Too Many Requests",
      data: {
        message: "Too many password reset requests. Please try again later.",
        resetAt: ipRateLimitResult.resetAt,
        remaining: ipRateLimitResult.remaining,
      },
    });
  }

  const body = await readValidatedBody(event, (b) => schema.safeParse(b));

  if (!body.success) {
    throw createError({
      statusCode: 400,
      statusMessage: "Invalid email address",
    });
  }

  const email = body.data.email.trim().toLowerCase();

  const emailRateLimitResult = await checkRateLimit(
    email,
    FORGOT_PASSWORD_EMAIL_RATE_LIMIT,
  );

  if (!emailRateLimitResult.allowed) {
    throw createError({
      statusCode: 429,
      statusMessage: "Too Many Requests",
      data: {
        message: "Too many password reset requests. Please try again later.",
        resetAt: emailRateLimitResult.resetAt,
        remaining: emailRateLimitResult.remaining,
      },
    });
  }

  const effectiveRateLimit =
    ipRateLimitResult.remaining <= emailRateLimitResult.remaining
      ? ipRateLimitResult
      : emailRateLimitResult;

  setHeader(
    event,
    "X-RateLimit-Limit",
    FORGOT_PASSWORD_IP_RATE_LIMIT.maxRequests.toString(),
  );
  setHeader(
    event,
    "X-RateLimit-Remaining",
    effectiveRateLimit.remaining.toString(),
  );
  setHeader(event, "X-RateLimit-Reset", effectiveRateLimit.resetAt.toString());

  const user = await prisma.user.findUnique({
    where: { login: email },
    select: { id: true },
  });

  // Always return success to avoid email enumeration
  if (!user) {
    return { success: true };
  }

  // Delete any existing reset tokens for this user
  await prisma.userForgotPassword.deleteMany({
    where: { userId: user.id },
  });

  const rawToken = randomBytes(32).toString("hex");
  const hashedToken = createHash("sha256").update(rawToken).digest("hex");
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60); // 1 hour

  await prisma.userForgotPassword.create({
    data: {
      userId: user.id,
      resetToken: hashedToken,
      expiresAt,
    },
  });

  const baseUrl = process.env.NUXT_SITE_URL || "http://localhost:3000";
  const resetUrl = `${baseUrl}/reset-password?token=${rawToken}`;

  const resend = new Resend(process.env.RESEND_API_KEY);

  // Don't put profile details such as the name in this email. Signup doesn't
  // verify addresses, so they may have been written by someone else to phish the
  // recipient. Escaping isn't enough: mail apps turn plain text URLs into links.
  const response = await resend.emails.send({
    from: "Scholar Data <noreply@scholardata.io>",
    to: [email],
    subject: "Reset your password",
    html: `
  <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #333;">
    <h2 style="color: #1a1a1a;">Reset Your Password</h2>
    <p>Hi,</p>
    <p>We received a request to reset your password on Scholar Data. Click the button below to choose a new password:</p>
    <div style="text-align: center; margin: 32px 0;">
      <a href="${resetUrl}"
         style="background-color: #4F46E5; color: #ffffff; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: bold; display: inline-block;">
        Reset My Password
      </a>
    </div>
    <p style="font-size: 13px; color: #666;">
      If the button doesn't work, copy and paste this link into your browser:<br/>
      <a href="${resetUrl}" style="color: #4F46E5; word-break: break-all;">${resetUrl}</a>
    </p>
    <hr style="border: none; border-top: 1px solid #eee; margin: 24px 0;" />
    <p style="font-size: 12px; color: #999;">
      This link will expire in <strong>1 hour</strong>. If you didn't request a password reset, you can safely ignore this email - your account remains secure.
    </p>
    <p style="font-size: 13px; color: #555;">~ Scholar Data</p>
  </div>
`,
  });

  if (response.error) {
    console.error("Error sending password reset email:", response.error);

    throw createError({
      statusCode: 500,
      statusMessage: "Error sending email",
    });
  }

  return { success: true };
});
