"use client";

import { useState } from "react";
import { NewRequestModal } from "@/components/new-request-modal";

interface Props {
  className?: string;
  label?: string;
}

export function NewRequestButton({ className, label = "+ New Request" }: Props) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={className}
      >
        {label}
      </button>
      <NewRequestModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}
