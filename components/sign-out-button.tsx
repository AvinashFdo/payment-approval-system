"use client";

import { signOut } from "next-auth/react";
import { Button } from "@/components/ui/button";

interface Props {
  className?: string;
  variant?: "default" | "outline" | "ghost";
  children?: React.ReactNode;
}

export function SignOutButton({ className, variant = "outline", children }: Props) {
  return (
    <Button
      type="button"
      variant={variant}
      className={className}
      onClick={() => signOut({ callbackUrl: "/login" })}
    >
      {children ?? "Sign out"}
    </Button>
  );
}
