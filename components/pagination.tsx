import Link from "next/link";

interface Props {
  currentPage: number;
  totalCount: number;
  pageSize: number;
  baseUrl: string;
  paramName?: string;
  label?: string;
}

export function Pagination({
  currentPage,
  totalCount,
  pageSize,
  baseUrl,
  paramName = "page",
  label = "item",
}: Props) {
  const totalPages = Math.ceil(totalCount / pageSize);
  if (totalPages <= 1) return null;

  function pageUrl(p: number): string {
    const sepIdx = baseUrl.indexOf("?");
    const path = sepIdx === -1 ? baseUrl : baseUrl.slice(0, sepIdx);
    const existingQs = sepIdx === -1 ? "" : baseUrl.slice(sepIdx + 1);
    const params = new URLSearchParams(existingQs);
    if (p > 1) {
      params.set(paramName, String(p));
    } else {
      params.delete(paramName);
    }
    const qs = params.toString();
    return `${path}${qs ? `?${qs}` : ""}`;
  }

  const delta = 2;
  const rangeStart = Math.max(1, currentPage - delta);
  const rangeEnd   = Math.min(totalPages, currentPage + delta);
  const pages: (number | "…")[] = [];
  if (rangeStart > 1) { pages.push(1); if (rangeStart > 2) pages.push("…"); }
  for (let p = rangeStart; p <= rangeEnd; p++) pages.push(p);
  if (rangeEnd < totalPages) { if (rangeEnd < totalPages - 1) pages.push("…"); pages.push(totalPages); }

  const from = (currentPage - 1) * pageSize + 1;
  const to   = Math.min(currentPage * pageSize, totalCount);

  const btnShared  = "inline-flex items-center justify-center rounded-md border px-3 py-1.5 text-xs font-medium transition-colors";
  const btnNormal  = `${btnShared} border-gray-200 bg-white text-gray-600 hover:bg-gray-50`;
  const btnCurrent = `${btnShared} border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700`;
  const btnOff     = `${btnShared} border-gray-200 bg-white text-gray-400 opacity-40 cursor-default pointer-events-none`;

  return (
    <div className="mt-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-gray-500">
      <span>
        Showing {from}-{to} of {totalCount} {label}{totalCount !== 1 ? "s" : ""}
      </span>
      <div className="flex items-center gap-1">
        {currentPage <= 1
          ? <span className={btnOff}>← Previous</span>
          : <Link href={pageUrl(currentPage - 1)} className={btnNormal}>← Previous</Link>
        }
        {pages.map((p, i) =>
          p === "…"
            ? <span key={`ellipsis-${i}`} className="px-1 text-gray-400">…</span>
            : p === currentPage
              ? <span key={p} className={btnCurrent}>{p}</span>
              : <Link key={p} href={pageUrl(p)} className={btnNormal}>{p}</Link>
        )}
        {currentPage >= totalPages
          ? <span className={btnOff}>Next →</span>
          : <Link href={pageUrl(currentPage + 1)} className={btnNormal}>Next →</Link>
        }
      </div>
    </div>
  );
}
