import { db } from "@/lib/db";
import { Prisma } from "@prisma/client";
import type { Role, Company, UserStatus } from "@prisma/client";

export async function getUsersForAdmin(opts: {
  search?: string;
  role?: string;
  company?: string;
  status?: string;
  page?: number;
  pageSize?: number;
}) {
  const { search = "", role, company, status, page = 1, pageSize = 20 } = opts;

  const conditions: Prisma.UserWhereInput[] = [];

  if (search) {
    conditions.push({
      OR: [
        { name: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
      ],
    });
  }
  if (role) conditions.push({ role: role as Role });
  if (company) conditions.push({ company: company as Company });
  if (status) conditions.push({ status: status as UserStatus });

  const where: Prisma.UserWhereInput = conditions.length > 0 ? { AND: conditions } : {};

  const [users, total] = await Promise.all([
    db.user.findMany({
      where,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        company: true,
        department: true,
        status: true,
        createdAt: true,
        lineManager: { select: { name: true } },
      },
      orderBy: [{ status: "asc" }, { name: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.user.count({ where }),
  ]);

  return {
    users,
    total,
    page,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function getUserForEdit(id: string) {
  return db.user.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      company: true,
      department: true,
      lineManagerId: true,
      status: true,
      isSpvSeniorContact: true,
      skipsLineManagerReview: true,
      canEditCardStatements: true,
    },
  });
}
