import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { GoogleOAuthService } from './google-oauth.service';
import { TokenService } from './token.service';

/**
 * Owner: Auth & Accounts module.
 * Register, login, refresh/logout (httpOnly cookies), password reset, email verification, Google sign-in.
 * Sessions are persisted by SessionsService (UsersModule); cookie helpers live in ./cookies.ts.
 */
@Module({
  imports: [UsersModule],
  controllers: [AuthController],
  providers: [AuthService, TokenService, GoogleOAuthService],
  exports: [TokenService],
})
export class AuthModule {}
