import {
  Body,
  Controller,
  Get,
  HttpCode,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { HttpStatusCode } from 'axios';
import { RegisterDto } from './dto/register.dto';
import { GoogleAuthDto, LogoutDto } from './dto/google-auth.dto';
import { LoginDto } from './dto/login.dto';
import { ForgotPasswordDto, ResetPasswordDto } from './dto/password-reset.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { ChangePasswordDto, UpdateProfileDto } from './dto/update-profile.dto';
import { JwtAuthGuard } from '@/guards/jwt-auth.guard';
import { CurrentUser } from '@/decorators/current-user.decorator';
import { RealtimeEventsService } from '@/api/notifications/realtime-events.service';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly realtimeEvents: RealtimeEventsService,
  ) {}

  @Post('register')
  @HttpCode(HttpStatusCode.Created)
  @ApiOperation({ summary: 'api/v1/auth/register' })
  async register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('login')
  @HttpCode(HttpStatusCode.Ok)
  @ApiOperation({ summary: 'api/v1/auth/login' })
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Post('google')
  @HttpCode(HttpStatusCode.Ok)
  @ApiOperation({ summary: 'api/v1/auth/google' })
  async googleLogin(@Body() dto: GoogleAuthDto) {
    return this.authService.googleLogin(dto);
  }

  @Post('refresh')
  @HttpCode(HttpStatusCode.Ok)
  @ApiOperation({ summary: 'api/v1/auth/refresh' })
  async refresh(@Body() dto: RefreshTokenDto) {
    return this.authService.refreshToken(dto);
  }

  @Post('forgot-password')
  @HttpCode(HttpStatusCode.Ok)
  @ApiOperation({ summary: 'Gửi email liên kết đặt lại mật khẩu' })
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto);
  }

  @Post('reset-password')
  @HttpCode(HttpStatusCode.Ok)
  @ApiOperation({ summary: 'Đặt lại mật khẩu từ token email' })
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  @Post('logout')
  @HttpCode(HttpStatusCode.Ok)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'api/v1/auth/logout' })
  async logout(
    @Req() req: { headers?: { authorization?: string } },
    @Body() body?: LogoutDto,
  ) {
    const authHeader = req?.headers?.authorization;
    const rawToken = authHeader?.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : undefined;
    return this.authService.logout(rawToken, body?.refreshToken);
  }

  @Post('ws-ticket')
  @HttpCode(HttpStatusCode.Ok)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'Cấp ticket ngắn hạn dùng 1 lần để kết nối WebSocket' })
  issueWsTicket(@CurrentUser('id') userId: string) {
    return this.realtimeEvents.issueWsTicket(userId);
  }

  @Get('me')
  @HttpCode(HttpStatusCode.Ok)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'api/v1/auth/me' })
  async getMe(@CurrentUser() user: unknown) {
    return {
      success: true,
      data: user,
    };
  }

  @Patch('profile')
  @HttpCode(HttpStatusCode.Ok)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'api/v1/auth/profile' })
  async updateProfile(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateProfileDto,
  ) {
    const data = await this.authService.updateProfile(userId, dto);
    return {
      success: true,
      data,
    };
  }

  @Patch('change-password')
  @HttpCode(HttpStatusCode.Ok)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'api/v1/auth/change-password' })
  async changePassword(
    @CurrentUser('id') userId: string,
    @Body() dto: ChangePasswordDto,
  ) {
    return this.authService.changePassword(userId, dto);
  }
}
