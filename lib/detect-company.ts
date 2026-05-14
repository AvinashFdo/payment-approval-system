import { Company } from "@prisma/client";

const ALLOWED_DOMAINS: Record<string, Company> = {
  "nexteducationgroup.com": Company.NEXT_EDUCATION_GROUP,
  "next.lk": Company.NEXT_CAMPUS,
};

export function detectCompany(email: string): Company {
  const domain = email.split("@")[1]?.toLowerCase();
  const company = domain ? ALLOWED_DOMAINS[domain] : undefined;
  if (!company) {
    throw new Error(`Unauthorized email domain: ${domain}`);
  }
  return company;
}

export function isAllowedDomain(email: string): boolean {
  const domain = email.split("@")[1]?.toLowerCase();
  return domain ? domain in ALLOWED_DOMAINS : false;
}
