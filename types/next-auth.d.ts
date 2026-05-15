import { Role, Company, UserStatus } from "@prisma/client";
import "next-auth";
import "next-auth/jwt";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      name?: string | null;
      email?: string | null;
      image?: string | null;
      role: Role;
      company: Company | null;
      status: UserStatus;
      department?: string;
      lineManagerId?: string;
    };
  }

  interface User {
    role?: Role;
    company?: Company | null;
    status?: UserStatus;
    department?: string | null;
    lineManagerId?: string | null;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    role?: Role;
    company?: Company;
    status?: UserStatus;
    department?: string;
    lineManagerId?: string;
  }
}
