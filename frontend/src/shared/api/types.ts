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
export type Role = Schemas['WorkspaceOut']['my_role'];
export type Workspace = Schemas['WorkspaceOut'];
export type WorkspaceMember = Schemas['MemberOut'];
export type MemberAddResult = Schemas['MemberAddResult'];
export type Invitation = Schemas['InvitationOut'];
export type InvitationPreview = Schemas['InvitationPreview'];
export type Board = Schemas['BoardOut'];
export type BoardCreate = Schemas['BoardCreate'];
export type BoardUpdate = Schemas['BoardUpdate'];
export type BoardMember = Schemas['BoardMemberOut'];
export type BoardDetail = Schemas['BoardDetail'];
export type BoardPerson = Schemas['BoardPerson'];
export type BoardListWithCards = Schemas['ListWithCards'];
export type BoardListOut = Schemas['ListOut'];
export type CardPreview = Schemas['CardPreview'];
export type Card = Schemas['CardOut'];
export type CardMoveResult = Schemas['CardMoveOut'];
export type Priority = Schemas['Priority'];
export type ActivityPage = Schemas['ActivityPage'];
export type ArchivedItems = Schemas['ArchivedItems'];
