"use client";

import { useState, useTransition, useRef } from "react";
import { useRouter } from "next/navigation";
import { createUser } from "@/app/actions/admin";

const DOMAINS = [
  "@nexteducationgroup.com",
  "@leadershiplab.me",
  "@londonmet.next.lk",
  "@next.lk",
];

const inputCls =
  "w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 disabled:opacity-50 disabled:bg-gray-50";

const labelCls = "block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1.5";

export function AddUserForm() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSuccess(false);
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await createUser(fd);
      if (result.ok) {
        setSuccess(true);
        formRef.current?.reset();
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="mb-6 bg-white rounded-lg border border-gray-200 shadow-sm p-6">
      {/* Heading */}
      <div className="mb-4">
        <h2 className="text-sm font-semibold text-gray-900">Add New User</h2>
        <p className="text-sm text-gray-500 mt-0.5">
          Users are created as Active with Employee role. Edit their profile to assign role, company and department.
        </p>
      </div>
      <div className="border-b border-gray-100 mb-5" />

      <form ref={formRef} onSubmit={handleSubmit}>
        {/* Field row */}
        <div className="flex flex-col sm:flex-row gap-4 items-stretch sm:items-end">

          {/* Full Name */}
          <div className="flex-1 min-w-0">
            <label className={labelCls}>Full Name</label>
            <input
              name="name"
              type="text"
              placeholder="John Doe"
              disabled={isPending}
              className={inputCls}
            />
          </div>

          {/* Email prefix + domain joined */}
          <div className="flex-1 min-w-0">
            <label className={labelCls}>Email Address</label>
            <div className="flex min-w-0">
              <input
                name="prefix"
                type="text"
                placeholder="john"
                disabled={isPending}
                className="min-w-0 w-0 flex-1 rounded-l-md rounded-r-none border border-r-0 border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:z-10 disabled:opacity-50 disabled:bg-gray-50"
              />
              <select
                name="domain"
                disabled={isPending}
                className="w-[110px] shrink-0 truncate rounded-l-none rounded-r-md border border-gray-300 bg-white px-2 py-2 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:z-10 disabled:opacity-50 disabled:bg-gray-50 sm:w-auto sm:min-w-[220px] sm:px-3 sm:text-sm"
              >
                {DOMAINS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Submit — aligned to bottom of field row */}
          <div className="shrink-0">
            <div className="hidden sm:block mb-1.5 text-xs">&nbsp;</div>
            <button
              type="submit"
              disabled={isPending}
              className="w-full sm:w-auto rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors"
            >
              {isPending ? "Adding…" : "Add User"}
            </button>
          </div>
        </div>

        {/* Feedback */}
        {error && (
          <p className="mt-3 text-sm text-red-600">{error}</p>
        )}
        {success && (
          <p className="mt-3 flex items-center gap-1.5 text-sm text-green-600 font-medium">
            <svg className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
            User added successfully.
          </p>
        )}
      </form>
    </div>
  );
}
