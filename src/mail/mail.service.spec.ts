import { afterEach, describe, expect, it, vi } from 'vitest';
import { MailService } from './mail.service';

describe('MailService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_FROM;
    delete process.env.FRONTEND_URL;
  });

  it('skips delivery gracefully when RESEND_API_KEY is not configured', async () => {
    const configService = { get: vi.fn().mockReturnValue('') };
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const service = new MailService(configService as never);
    const result = await service.sendWorkspaceInvitation({
      to: 'user@example.com',
      workspaceName: 'PTIT Lab',
      inviterName: 'Admin',
      inviteUrl: 'http://localhost:3002/invite-members/abc',
    });

    expect(result.sent).toBe(false);
    expect(result.reason).toContain('RESEND_API_KEY');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('calls Resend HTTP API with Bearer token when configured', async () => {
    const configService = {
      get: vi.fn((key: string) => {
        if (key === 'RESEND_API_KEY') return 're_test_123';
        if (key === 'RESEND_FROM') return 'PTIT Workspace <onboarding@resend.dev>';
        if (key === 'FRONTEND_URL') return 'https://portal.ptit.edu.vn/';
        return undefined;
      }),
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ id: 'email_99' }),
    } as never);

    const service = new MailService(configService as never);
    const res = await service.sendWorkspaceInvitation({
      to: 'member@example.com',
      workspaceName: 'AI Club',
      inviterName: 'Lead',
      inviteUrl: 'https://portal.ptit.edu.vn/invite-members/tok',
      role: 'admin',
    });

    expect(service.getFrontendUrl()).toBe('https://portal.ptit.edu.vn');
    expect(res).toEqual({ sent: true, id: 'email_99' });
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.resend.com/emails',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer re_test_123',
        }),
      }),
    );
  });
});
