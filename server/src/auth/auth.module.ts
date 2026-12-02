import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { SimpleJwksCache } from 'aws-jwt-verify/jwk';
import { authConfig } from '../config/auth.config.js';
import { DrizzleModule } from '../database/drizzle/drizzle.module.js';
import { UsersModule } from '../users/users.module.js';
import {
  ADMISSION_UNIT_OF_WORK,
  AdmissionService,
} from './admission.service.js';
import { DrizzleAdmissionUnitOfWork } from './admission.unit-of-work.js';
import { AccountRecoveryService } from './account-recovery.service.js';
import { CognitoAdminClient } from './cognito-admin.client.js';
import { CognitoAdminModule } from './cognito-admin.module.js';
import { COGNITO_USERNAMES, CognitoAuthClient } from './cognito-auth.client.js';
import { AuthThrottlerModule } from './auth-throttle.js';
import { AuthController } from './auth.controller.js';
import { OriginGuard } from './guards/origin.guard.js';
import { MeController } from './me.controller.js';
import { SessionController } from './session.controller.js';
import { JWKS_CACHE, TokenVerifier } from './token-verifier.service.js';

/**
 * Identity and session (design DD-1). The global guards are registered in
 * `AppModule`; they use the `TokenVerifier` exported here.
 */
@Module({
  imports: [
    DrizzleModule,
    UsersModule,
    CognitoAdminModule,
    ConfigModule.forFeature(authConfig),
    AuthThrottlerModule,
  ],
  controllers: [AuthController, SessionController, MeController],
  providers: [
    // Bound so tests can swap in a pre-loaded cache; production uses the default.
    { provide: JWKS_CACHE, useFactory: () => new SimpleJwksCache() },
    TokenVerifier,
    // The challenge's real username comes from the admin API (P2-4258).
    { provide: COGNITO_USERNAMES, useExisting: CognitoAdminClient },
    CognitoAuthClient,
    OriginGuard,
    { provide: ADMISSION_UNIT_OF_WORK, useClass: DrizzleAdmissionUnitOfWork },
    AdmissionService,
    AccountRecoveryService,
  ],
  exports: [TokenVerifier, AdmissionService],
})
export class AuthModule {}
