import nodemailer from 'nodemailer';

// Email transporter configuration
const createTransporter = () => {
  return nodemailer.createTransport({
    host: process.env.EMAIL_HOST || 'smtp.gmail.com',
    port: parseInt(process.env.EMAIL_PORT || '587'),
    secure: false, // true for 465, false for other ports
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASSWORD,
    },
  });
};

// Send OTP email
export const sendOTPEmail = async (email: string, otp: string, name?: string): Promise<void> => {
  try {
    // Check if email credentials are configured
    if (!process.env.EMAIL_USER || !process.env.EMAIL_PASSWORD) {
      console.log(`⚠️  Email not configured. OTP for ${email}: ${otp}`);
      return;
    }

    const transporter = createTransporter();

    const mailOptions = {
      from: `"LinguaAICall" <${process.env.EMAIL_USER}>`,
      to: email,
      subject: 'Your LinguaAICall Verification Code',
      html: `
        <!DOCTYPE html>
        <html>
        <head>
          <style>
            body {
              font-family: Arial, sans-serif;
              line-height: 1.6;
              color: #333;
            }
            .container {
              max-width: 600px;
              margin: 0 auto;
              padding: 20px;
              background-color: #f9f9f9;
            }
            .header {
              background-color: #3B82F6;
              color: white;
              padding: 20px;
              text-align: center;
              border-radius: 8px 8px 0 0;
            }
            .content {
              background-color: white;
              padding: 30px;
              border-radius: 0 0 8px 8px;
            }
            .otp-box {
              background-color: #f0f0f0;
              border: 2px dashed #3B82F6;
              padding: 20px;
              text-align: center;
              margin: 20px 0;
              border-radius: 8px;
            }
            .otp-code {
              font-size: 32px;
              font-weight: bold;
              color: #3B82F6;
              letter-spacing: 8px;
            }
            .footer {
              text-align: center;
              margin-top: 20px;
              color: #999;
              font-size: 12px;
            }
            .warning {
              background-color: #fff3cd;
              border-left: 4px solid #ffc107;
              padding: 10px;
              margin: 20px 0;
            }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1>🌐 LinguaAICall</h1>
            </div>
            <div class="content">
              <h2>Hello ${name || 'there'}! 👋</h2>
              <p>Thank you for signing up for LinguaAICall. To complete your registration, please use the verification code below:</p>
              
              <div class="otp-box">
                <p style="margin: 0; color: #666; font-size: 14px;">Your Verification Code</p>
                <div class="otp-code">${otp}</div>
              </div>
              
              <p>Enter this code in the app to verify your email address.</p>
              
              <div class="warning">
                <strong>⚠️ Important:</strong>
                <ul style="margin: 10px 0; padding-left: 20px;">
                  <li>This code expires in <strong>10 minutes</strong></li>
                  <li>Never share this code with anyone</li>
                  <li>LinguaAICall will never ask for this code via phone or email</li>
                </ul>
              </div>
              
              <p>If you didn't request this code, please ignore this email or contact our support team.</p>
              
              <p>Best regards,<br>The LinguaAICall Team</p>
            </div>
            <div class="footer">
              <p>This is an automated email. Please do not reply to this message.</p>
              <p>&copy; 2025 LinguaAICall. All rights reserved.</p>
            </div>
          </div>
        </body>
        </html>
      `,
      text: `
Hello ${name || 'there'}!

Thank you for signing up for LinguaAICall.

Your verification code is: ${otp}

This code expires in 10 minutes. Enter it in the app to verify your email address.

If you didn't request this code, please ignore this email.

Best regards,
The LinguaAICall Team
      `,
    };

    await transporter.sendMail(mailOptions);
    console.log(`✅ OTP email sent successfully to ${email}`);
  } catch (error: any) {
    console.error('❌ Error sending OTP email:', error.message);
    // Fallback: log OTP to console if email fails
    console.log(`⚠️  Email failed. OTP for ${email}: ${otp}`);
    throw new Error('Failed to send verification email. Please try again.');
  }
};

// Send password reset email
export const sendPasswordResetEmail = async (
  email: string,
  resetCode: string,
  name?: string
): Promise<void> => {
  try {
    if (!process.env.EMAIL_USER || !process.env.EMAIL_PASSWORD) {
      console.log(`⚠️  Email not configured. Reset code for ${email}: ${resetCode}`);
      return;
    }

    const transporter = createTransporter();
    const resetUrl = `${process.env.CLIENT_URL || ''}`;

    const mailOptions = {
      from: `"LinguaAICall" <${process.env.EMAIL_USER}>`,
      to: email,
      subject: 'Password Reset Code - LinguaAICall',
      html: `
        <!DOCTYPE html>
        <html>
        <head>
          <style>
            body {
              font-family: Arial, sans-serif;
              line-height: 1.6;
              color: #333;
            }
            .container {
              max-width: 600px;
              margin: 0 auto;
              padding: 20px;
              background-color: #f9f9f9;
            }
            .header {
              background-color: #3B82F6;
              color: white;
              padding: 20px;
              text-align: center;
              border-radius: 8px 8px 0 0;
            }
            .content {
              background-color: white;
              padding: 30px;
              border-radius: 0 0 8px 8px;
            }
            .otp-box { background-color: #f0f0f0; border: 2px dashed #3B82F6; padding: 20px; text-align: center; margin: 20px 0; border-radius: 8px; }
            .otp-code { font-size: 32px; font-weight: bold; color: #3B82F6; letter-spacing: 8px; }
            .warning {
              background-color: #fff3cd;
              border-left: 4px solid #ffc107;
              padding: 10px;
              margin: 20px 0;
            }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1>🔐 Password Reset</h1>
            </div>
            <div class="content">
              <h2>Hello ${name || 'there'}!</h2>
              <p>We received a request to reset your password for your LinguaAICall account.</p>
              <p>Use the code below in the app to reset your password:</p>
              <div class="otp-box">
                <div class="otp-code">${resetCode}</div>
              </div>
              
              <div class="warning">
                <strong>⚠️ Important:</strong>
                <ul style="margin: 10px 0; padding-left: 20px;">
                  <li>This link expires in <strong>10 minutes</strong></li>
                  <li>If you didn't request this, please ignore this email</li>
                  <li>Your password won't change until you create a new one</li>
                </ul>
              </div>
              
              <p>Best regards,<br>The LinguaAICall Team</p>
            </div>
          </div>
        </body>
        </html>
      `,
    };

    await transporter.sendMail(mailOptions);
    console.log(`✅ Password reset email (code) sent successfully to ${email}`);
  } catch (error: any) {
    console.error('❌ Error sending password reset email:', error.message);
    console.log(`⚠️  Email failed. Reset code for ${email}: ${resetCode}`);
    throw new Error('Failed to send password reset email. Please try again.');
  }
};

// Send welcome email
export const sendWelcomeEmail = async (email: string, name: string): Promise<void> => {
  try {
    if (!process.env.EMAIL_USER || !process.env.EMAIL_PASSWORD) {
      return;
    }

    const transporter = createTransporter();

    const mailOptions = {
      from: `"LinguaAICall" <${process.env.EMAIL_USER}>`,
      to: email,
      subject: 'Welcome to LinguaAICall! 🎉',
      html: `
        <!DOCTYPE html>
        <html>
        <head>
          <style>
            body {
              font-family: Arial, sans-serif;
              line-height: 1.6;
              color: #333;
            }
            .container {
              max-width: 600px;
              margin: 0 auto;
              padding: 20px;
              background-color: #f9f9f9;
            }
            .header {
              background-color: #3B82F6;
              color: white;
              padding: 20px;
              text-align: center;
              border-radius: 8px 8px 0 0;
            }
            .content {
              background-color: white;
              padding: 30px;
              border-radius: 0 0 8px 8px;
            }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1>🎉 Welcome to LinguaAICall!</h1>
            </div>
            <div class="content">
              <h2>Hello ${name}!</h2>
              <p>Congratulations! Your account has been successfully verified. Welcome to LinguaAICall!</p>
              
              <p>You can now enjoy:</p>
              <ul>
                <li>🌍 AI-powered language translation calls</li>
                <li>📞 Your personal VoIP number</li>
                <li>💬 Real-time chat messaging</li>
                <li>🎯 And much more!</li>
              </ul>
              
              <p>Get started by making your first call or exploring the app features.</p>
              
              <p>If you have any questions, feel free to reach out to our support team.</p>
              
              <p>Best regards,<br>The LinguaAICall Team</p>
            </div>
          </div>
        </body>
        </html>
      `,
    };

    await transporter.sendMail(mailOptions);
    console.log(`✅ Welcome email sent to ${email}`);
  } catch (error: any) {
    console.error('Error sending welcome email:', error.message);
    // Don't throw error for welcome email - it's not critical
  }
};

