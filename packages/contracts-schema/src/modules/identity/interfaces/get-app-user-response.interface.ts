import type { UserStatus } from "../enums/identity.enum.js";

export interface IGetAppUserResponse {
  id: string;
  email: string;
  firstName: string;
  middleName: string;
  lastName: string;
  status: UserStatus;
  timezone: string;
  emailVerifiedAt: Date;
  lastLoginAt: Date;
  createdAt: Date;
  updatedAt: Date;
}
// setup concurrently
// Setup RtK query for making api calls to the backend
// Setup Rtk slice for managing the state of the app user
