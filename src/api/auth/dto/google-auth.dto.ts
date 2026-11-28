import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class GoogleAuthDto {
  @ApiProperty({
    description: 'Authorization code trả về từ Google OAuth2 callback',
  })
  @IsString({ message: 'Mã xác thực Google phải là chuỗi' })
  @IsNotEmpty({ message: 'Mã xác thực Google không được để trống' })
  code: string;

  @ApiProperty({
    example: 'http://localhost:3002/login',
    description: 'Redirect URI đã dùng khi khởi tạo Google OAuth2',
  })
  @IsString({ message: 'Redirect URI phải là chuỗi' })
  @IsNotEmpty({ message: 'Redirect URI không được để trống' })
  redirectUri: string;
}

export class LogoutDto {
  @ApiPropertyOptional({
    description: 'Refresh token cần thu hồi khi đăng xuất',
  })
  @IsOptional()
  @IsString({ message: 'Refresh token phải là chuỗi' })
  refreshToken?: string;
}
