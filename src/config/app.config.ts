import { registerAs } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Max, Min, validateSync } from 'class-validator';

import { Environment } from '../constants/app.constant';

class EnvironmentVariablesValidator {
  @IsEnum(Environment)
  @IsOptional()
  NODE_ENV: Environment = Environment.DEVELOPMENT;

  @IsString()
  @IsOptional()
  APP_NAME: string = 'PTIT API Gateway';

  @IsString()
  @IsOptional()
  APP_URL: string = 'http://localhost:3000';

  @IsInt()
  @Min(0)
  @Max(65535)
  @IsOptional()
  APP_PORT: number = 3000;

  @IsString()
  @IsOptional()
  API_PREFIX: string = 'api';

  @IsString()
  @IsOptional()
  APP_CORS_ORIGIN: string = '*';
}

export default registerAs('app', () => {
  const validatedConfig = plainToInstance(EnvironmentVariablesValidator, process.env, {
    enableImplicitConversion: true,
  });

  const errors = validateSync(validatedConfig, { skipMissingProperties: false });
  if (errors.length > 0) {
    throw new Error(`Config validation error: ${errors.toString()}`);
  }

  return {
    nodeEnv: validatedConfig.NODE_ENV,
    name: validatedConfig.APP_NAME,
    url: validatedConfig.APP_URL,
    port: validatedConfig.APP_PORT,
    apiPrefix: validatedConfig.API_PREFIX,
    corsOrigin: validatedConfig.APP_CORS_ORIGIN,
  };
});
