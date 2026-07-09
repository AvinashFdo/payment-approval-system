import Link from "next/link";

interface TableActionButtonProps {
  href: string;
  label: string;
  /** Use inside a mobile stacked card to get a full-width, taller touch target. */
  fullWidth?: boolean;
}

// Shared row-action button - solid indigo background, white text, trailing arrow.
// Desktop (table row): compact. Mobile card (fullWidth): full-width, min 44px tall for touch.
export function TableActionButton({ href, label, fullWidth = false }: TableActionButtonProps) {
  return (
    <Link
      href={href}
      className={
        fullWidth
          ? "flex min-h-[44px] w-full items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 transition-colors"
          : "inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 transition-colors"
      }
    >
      {label}
    </Link>
  );
}
