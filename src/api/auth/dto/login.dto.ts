import { ApiProperty } from "@nestjs/swagger";
import { IsEmail, IsNotEmpty, MinLength } from "class-validator";

export class LoginDto {
   @ApiProperty({
      example: 'admin@ptit.edu.vn'
   })
   @IsEmail({}, {message: 'Email Không đúng định dạng'})
   email: string;

   @ApiProperty({
      example: '123456'
   })
   @IsNotEmpty({message: 'Mật khẩu không được để trống'})
   @MinLength(6, {message: 'Mật khẩu tối thiểu 6 ký tự'})
   password: string;
}