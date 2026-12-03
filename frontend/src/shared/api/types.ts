/** Short aliases for the generated OpenAPI types (`npm run gen:api` regenerates schema.d.ts). */
import type { components } from '@/shared/api/schema';

type Schemas = components['schemas'];

export type User = Schemas['UserOut'];
export type UserUpdate = Schemas['UserUpdate'];
export type TokenResponse = Schemas['TokenResponse'];
export type LoginRequest = Schemas['LoginRequest'];
export type RegisterRequest = Schemas['RegisterRequest'];
export type PasswordChange = Schemas['PasswordChange'];
export type HealthResponse = Schemas['HealthResponse'];
