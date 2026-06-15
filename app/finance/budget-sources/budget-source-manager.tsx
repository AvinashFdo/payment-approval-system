"use client";

import { useState, useTransition } from "react";
import { createBudgetSource, toggleBudgetSource } from "@/app/actions/budget-sources";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface BudgetSource {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: Date;
}

interface Props {
  initialSources: BudgetSource[];
}

export function BudgetSourceManager({ initialSources }: Props) {
  const [sources, setSources] = useState<BudgetSource[]>(initialSources);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  function handleCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const fd = new FormData(e.currentTarget);
    const form = e.currentTarget;
    startTransition(async () => {
      const result = await createBudgetSource(fd);
      if (result.ok) {
        setSuccess("Budget source created.");
        setShowForm(false);
        form.reset();
        // Reload the page data by triggering a router refresh - handled by Next.js revalidatePath
        // We'll rely on the server revalidation; for immediate feedback we add to local state
        const name = fd.get("name") as string;
        const description = (fd.get("description") as string) || null;
        setSources((prev) => [
          ...prev,
          { id: crypto.randomUUID(), name, description, isActive: true, createdAt: new Date() },
        ]);
      } else {
        setError(result.error);
      }
    });
  }

  function handleToggle(id: string) {
    setError(null);
    setSuccess(null);
    startTransition(async () => {
      const result = await toggleBudgetSource(id);
      if (result.ok) {
        setSources((prev) =>
          prev.map((s) => (s.id === id ? { ...s, isActive: !s.isActive } : s))
        );
      } else {
        setError(result.error);
      }
    });
  }

  const active   = sources.filter((s) => s.isActive);
  const inactive = sources.filter((s) => !s.isActive);

  return (
    <div className="space-y-6">

      {/* Add new */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <CardTitle>Budget Sources</CardTitle>
          <Button
            type="button"
            onClick={() => { setShowForm((v) => !v); setError(null); setSuccess(null); }}
            className="bg-indigo-600 hover:bg-indigo-700 text-white text-sm"
          >
            {showForm ? "Cancel" : "+ Add New"}
          </Button>
        </CardHeader>

        {showForm && (
          <CardContent className="border-t border-gray-100 pt-4">
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="bs-name">Name <span className="text-red-500">*</span></Label>
                <Input
                  id="bs-name"
                  name="name"
                  placeholder="e.g. Marketing Budget, IT Infrastructure"
                  disabled={isPending}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bs-desc">Description (optional)</Label>
                <Textarea
                  id="bs-desc"
                  name="description"
                  placeholder="Brief description of what this budget covers…"
                  rows={2}
                  disabled={isPending}
                />
              </div>
              {error && (
                <div className="rounded-lg bg-red-50 border border-red-100 px-3 py-2">
                  <p className="text-sm text-red-700">{error}</p>
                </div>
              )}
              <div className="flex gap-3">
                <Button
                  type="submit"
                  disabled={isPending}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white"
                >
                  {isPending ? "Saving…" : "Save"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => { setShowForm(false); setError(null); }}
                  disabled={isPending}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        )}

        {success && !showForm && (
          <CardContent className="border-t border-gray-100 pt-3 pb-3">
            <p className="text-sm text-green-700">{success}</p>
          </CardContent>
        )}
      </Card>

      {/* Active sources */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            Active <span className="ml-1.5 text-sm font-normal text-gray-400">({active.length})</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {active.length === 0 ? (
            <p className="text-sm text-gray-400">No active budget sources. Add one above.</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {active.map((s) => (
                <li key={s.id} className="flex items-start justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900">{s.name}</p>
                    {s.description && (
                      <p className="text-xs text-gray-500 mt-0.5">{s.description}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggle(s.id)}
                    disabled={isPending}
                    className="shrink-0 text-xs font-medium text-amber-600 hover:text-amber-800 disabled:opacity-50 transition-colors"
                  >
                    Deactivate
                  </button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Inactive sources */}
      {inactive.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base text-gray-500">
              Inactive <span className="ml-1.5 text-sm font-normal text-gray-400">({inactive.length})</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-gray-100">
              {inactive.map((s) => (
                <li key={s.id} className="flex items-start justify-between gap-4 py-3 opacity-60">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-700 line-through">{s.name}</p>
                    {s.description && (
                      <p className="text-xs text-gray-400 mt-0.5">{s.description}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggle(s.id)}
                    disabled={isPending}
                    className="shrink-0 text-xs font-medium text-green-600 hover:text-green-800 no-underline disabled:opacity-50 transition-colors"
                  >
                    Reactivate
                  </button>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
