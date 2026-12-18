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

  it('retries transient 503/429 Resend failures and stops immediately on 400', async () => {
    const configService = {
      get: vi.fn((key: string) =>
        key === 'RESEND_API_KEY' ? 're_test_retry' : undefined,
      ),
    };
    const service = new MailService(configService as never);

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        json: vi.fn().mockResolvedValue({ message: 'Upstream busy' }),
      } as never)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue({ id: 'email_recovered' }),
      } as never);

    const recovered = await service.sendEmail({
      to: 'gv@ptit.edu.vn',
      subject: 'Retry test',
      html: '<p>Hi</p>',
    });
    expect(recovered).toEqual({ sent: true, id: 'email_recovered' });
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    fetchSpy.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: vi.fn().mockResolvedValue({ message: 'Invalid recipient' }),
    } as never);

    const fatal = await service.sendEmail({
      to: 'bad',
      subject: 'Bad req',
      html: '<p>Hi</p>',
    });
    expect(fatal).toEqual({ sent: false, reason: 'Invalid recipient' });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });
});
