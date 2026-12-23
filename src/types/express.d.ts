import type { UserRole, UserStatus } from "../utils/validation";

declare global {
  namespace Express {
    interface Request {
      authUser?: {
        id: string;
        email: string;
        name: string;
        role: UserRole;
        status: UserStatus;
      };
    }
  }
}

export {};
