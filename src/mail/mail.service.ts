import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface SendEmailPayload {
  to: string | string[];
  subject: string;
  html: string;
}

export interface SendEmailResult {
  sent: boolean;
  id?: string;
  reason?: string;
}

/** Sends transactional emails through Resend HTTP API without throwing on transient delivery errors. */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly apiKey: string;
  private readonly fromEmail: string;
  private readonly frontendUrl: string;

  constructor(private readonly configService: ConfigService) {
    this.apiKey =
      this.configService.get<string>('RESEND_API_KEY') ||
      process.env.RESEND_API_KEY ||
      '';
    this.fromEmail =
      this.configService.get<string>('RESEND_FROM') ||
      process.env.RESEND_FROM ||
      'PTIT Workspace <onboarding@resend.dev>';
    this.frontendUrl = (
      this.configService.get<string>('FRONTEND_URL') ||
      process.env.FRONTEND_URL ||
      'http://localhost:3002'
    ).replace(/\/+$/, '');
  }

  getFrontendUrl(): string {
    return this.frontendUrl;
  }

  async sendEmail(payload: SendEmailPayload): Promise<SendEmailResult> {
    if (!this.apiKey) {
      this.logger.warn('RESEND_API_KEY is not configured; skipping email delivery');
      return { sent: false, reason: 'RESEND_API_KEY not configured' };
    }

    const isTestEnv =
      process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';
    const retryDelaysMs = isTestEnv ? [0, 0] : [250, 750];
    let lastReason = 'Unknown error';

    for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
      try {
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: this.fromEmail,
            to: payload.to,
            subject: payload.subject,
            html: payload.html,
          }),
          signal: AbortSignal.timeout(10000),
        });

        const body = (await response.json().catch(() => null)) as {
          id?: string;
          message?: string;
        } | null;

        if (response.ok) {
          return { sent: true, id: body?.id };
        }

        lastReason = body?.message || `Resend HTTP ${response.status}`;
        const retryable = response.status === 429 || response.status >= 500;
        if (!retryable || attempt >= retryDelaysMs.length) {
          this.logger.warn(`Failed to send email via Resend: ${lastReason}`);
          return { sent: false, reason: lastReason };
        }
      } catch (error) {
        lastReason = error instanceof Error ? error.message : 'Unknown error';
        if (attempt >= retryDelaysMs.length) {
          this.logger.warn(`Resend delivery error: ${lastReason}`);
          return { sent: false, reason: lastReason };
        }
      }

      const delayMs = retryDelaysMs[attempt];
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }

    return { sent: false, reason: lastReason };
  }

  async sendWorkspaceInvitation(params: {
    to: string;
    workspaceName: string;
    inviterName: string;
    inviteUrl: string;
    role?: string;
  }): Promise<SendEmailResult> {
    const safeWs = this.escapeHtml(params.workspaceName);
    const safeInviter = this.escapeHtml(params.inviterName);
    const safeRole = this.escapeHtml(params.role || 'member');
    const safeUrl = this.escapeHtml(params.inviteUrl);

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
        <h2 style="margin: 0 0 12px; color: #111827;">Lời mời tham gia không gian làm việc</h2>
        <p style="color: #374151; line-height: 1.6;">
          <strong>${safeInviter}</strong> đã mời bạn tham gia workspace <strong>${safeWs}</strong> với vai trò <strong>${safeRole}</strong>.
        </p>
        <div style="margin: 24px 0;">
          <a href="${safeUrl}" style="display: inline-block; padding: 10px 20px; background: #7c3aed; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 600;">
            Chấp nhận lời mời
          </a>
        </div>
        <p style="color: #6b7280; font-size: 12px;">
          Nếu nút không hoạt động, hãy mở liên kết sau: <a href="${safeUrl}">${safeUrl}</a>
        </p>
      </div>
    `;

    return this.sendEmail({
      to: params.to,
      subject: `Lời mời tham gia workspace "${params.workspaceName}"`,
      html,
    });
  }

  async sendNotificationEmail(params: {
    to: string;
    title: string;
    message: string;
    badge?: string;
    actionPath?: string;
    actionLabel?: string;
  }): Promise<SendEmailResult> {
    const safeTitle = this.escapeHtml(params.title);
    const safeMessage = this.escapeHtml(params.message).replaceAll('\n', '<br />');
    const safeBadge = params.badge ? this.escapeHtml(params.badge) : null;
    const actionUrl = params.actionPath
      ? `${this.frontendUrl}${params.actionPath.startsWith('/') ? params.actionPath : `/${params.actionPath}`}`
      : null;
    const safeActionUrl = actionUrl ? this.escapeHtml(actionUrl) : null;
    const safeActionLabel = this.escapeHtml(params.actionLabel || 'Mở trong PTIT Workspace');

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
        ${safeBadge ? `<span style="display: inline-block; padding: 3px 10px; background: #ede9fe; color: #6d28d9; border-radius: 999px; font-size: 12px; font-weight: 600; margin-bottom: 12px;">${safeBadge}</span>` : ''}
        <h2 style="margin: 0 0 12px; color: #111827; font-size: 18px;">${safeTitle}</h2>
        <p style="color: #374151; line-height: 1.6; margin: 0 0 20px;">${safeMessage}</p>
        ${
          safeActionUrl
            ? `<div style="margin: 20px 0;"><a href="${safeActionUrl}" style="display: inline-block; padding: 10px 20px; background: #7c3aed; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 600;">${safeActionLabel}</a></div>`
            : ''
        }
        <p style="color: #9ca3af; font-size: 12px; margin: 16px 0 0;">
          Email tự động từ PTIT Workspace. Bạn có thể điều chỉnh tùy chọn nhận thông báo trong phần Cài đặt.
        </p>
      </div>
    `;

    return this.sendEmail({
      to: params.to,
      subject: params.title,
      html,
    });
  }

  async sendPasswordResetEmail(params: {
    to: string;
    name?: string | null;
    resetUrl: string;
    expiresInLabel?: string;
  }): Promise<SendEmailResult> {
    const safeName = this.escapeHtml(params.name?.trim() || 'bạn');
    const safeUrl = this.escapeHtml(params.resetUrl);
    const safeExpiry = this.escapeHtml(params.expiresInLabel || '30 phút');

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
        <span style="display: inline-block; padding: 3px 10px; background: #ede9fe; color: #6d28d9; border-radius: 999px; font-size: 12px; font-weight: 600; margin-bottom: 12px;">Bảo mật tài khoản</span>
        <h2 style="margin: 0 0 12px; color: #111827;">Đặt lại mật khẩu đăng nhập</h2>
        <p style="color: #374151; line-height: 1.6;">
          Xin chào <strong>${safeName}</strong>, chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản của bạn.
        </p>
        <div style="margin: 24px 0;">
          <a href="${safeUrl}" style="display: inline-block; padding: 10px 20px; background: #7c3aed; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 600;">
            Đặt lại mật khẩu
          </a>
        </div>
        <p style="color: #6b7280; font-size: 13px; line-height: 1.5;">
          Liên kết này có hiệu lực trong <strong>${safeExpiry}</strong> và chỉ sử dụng một lần. Nếu bạn không yêu cầu thay đổi mật khẩu, hãy bỏ qua email này.
        </p>
        <p style="color: #9ca3af; font-size: 12px;">
          Nếu nút không hoạt động, mở liên kết sau: <a href="${safeUrl}">${safeUrl}</a>
        </p>
      </div>
    `;

    return this.sendEmail({
      to: params.to,
      subject: 'Yêu cầu đặt lại mật khẩu tài khoản PTIT Workspace',
      html,
    });
  }

  async sendWelcomeEmail(params: {
    to: string;
    name?: string | null;
  }): Promise<SendEmailResult> {
    const safeName = this.escapeHtml(params.name?.trim() || 'bạn');
    const safeUrl = this.escapeHtml(`${this.frontendUrl}/dashboard`);

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
        <h2 style="margin: 0 0 12px; color: #111827;">Chào mừng đến với PTIT Workspace</h2>
        <p style="color: #374151; line-height: 1.6;">
          Xin chào <strong>${safeName}</strong>, tài khoản của bạn đã được khởi tạo thành công. Bạn có thể bắt đầu quản lý công việc, tài liệu và lịch trình ngay hôm nay.
        </p>
        <div style="margin: 24px 0;">
          <a href="${safeUrl}" style="display: inline-block; padding: 10px 20px; background: #7c3aed; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 600;">
            Truy cập Dashboard
          </a>
        </div>
      </div>
    `;

    return this.sendEmail({
      to: params.to,
      subject: 'Chào mừng bạn đến với PTIT Workspace',
      html,
    });
  }

  private escapeHtml(value: string): string {
    return value
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }
}
