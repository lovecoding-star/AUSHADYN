const passwordResetSubject = 'Your AUSHADYN Password Reset Verification Code'

function passwordResetEmailHtml(otp) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${passwordResetSubject}</title>
  </head>
  <body style="margin:0;padding:24px;background:#f4f6fb;font-family:Arial,Helvetica,sans-serif;color:#1c2740;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e5e9f2;border-radius:14px;">
      <tr><td style="padding:28px 28px 10px;">
        <div style="font-size:20px;font-weight:800;letter-spacing:3px;color:#425bb5;">AUSHADYN</div>
        <h1 style="margin:25px 0 10px;font-size:22px;line-height:1.35;">Password reset verification</h1>
        <p style="margin:0;color:#58647c;font-size:15px;line-height:1.6;">We received a request to reset the password for your AUSHADYN account. Enter this verification code to continue:</p>
        <div style="margin:24px 0;padding:18px;border-radius:10px;background:#f1f4ff;text-align:center;color:#344da8;font-size:34px;font-weight:800;letter-spacing:10px;">${otp}</div>
        <p style="margin:0;color:#58647c;font-size:14px;line-height:1.6;">This code expires in <strong>5 minutes</strong>. Do not share it with anyone. AUSHADYN staff will never ask you for this code.</p>
        <p style="margin:18px 0 0;color:#58647c;font-size:14px;line-height:1.6;">If you did not request a password reset, you can ignore this email. Your password will not change.</p>
      </td></tr>
      <tr><td style="padding:18px 28px 26px;color:#8791a5;font-size:12px;border-top:1px solid #edf0f5;">AUSHADYN account security</td></tr>
    </table>
  </body>
</html>`
}

export async function sendPasswordResetOtp({ email, otp }) {
  if (process.env.EMAIL_PROVIDER !== 'resend') {
    throw new Error('EMAIL_PROVIDER must be configured as resend')
  }
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
    throw new Error('RESEND_API_KEY and EMAIL_FROM are required for password recovery')
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM,
      to: [email],
      subject: passwordResetSubject,
      html: passwordResetEmailHtml(otp),
      text: `Your AUSHADYN password reset verification code is ${otp}. It expires in 5 minutes. Do not share this code with anyone. If you did not request a password reset, ignore this email.`,
    }),
  })

  if (!response.ok) {
    throw new Error(`Resend email delivery failed with HTTP ${response.status}`)
  }
}
