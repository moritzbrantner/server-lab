"use client";

import { PageContent, PageShell, ShowcaseShell, labCatalog } from "@moritzbrantner/ui/shell";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { benchmarksPage, route, topics } from "@/lib/pages";

/** Leads through all pages in the suggested order. */
function PageSteps({ path }: { path: string }) {
  const index = route.findIndex((page) => page.path === path);
  if (index < 0) return null;
  const step = (label: string, page: (typeof route)[number] | undefined, side: string) =>
    page ? (
      <Link
        href={page.path}
        className={`grid min-h-10 min-w-0 content-center gap-0.5 rounded-md border bg-background px-3 py-2 hover:border-foreground/40 ${side}`}
      >
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="text-sm font-medium">{page.title}</span>
      </Link>
    ) : null;
  return (
    <nav aria-label="Previous and next page" className="grid grid-cols-2 gap-3 border-t pt-4">
      <p className="col-span-2 text-sm text-muted-foreground">
        Page {index + 1} of {route.length} in the suggested order
      </p>
      {step("Previous", route[index - 1], "")}
      {step("Next", route[index + 1], "col-start-2 text-right")}
    </nav>
  );
}

export function LabShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const current = topics.find((topic) => topic.pages.some(({ path }) => path === pathname));
  return (
    <ShowcaseShell
      projects={labCatalog}
      currentId="server-lab"
      homeHref="/"
      linkComponent={Link}
      familyLabel="Labs"
      nav={[
        ...topics.map((topic) => ({
          label: topic.name,
          href: topic.pages[0].path,
          active: topic === current,
        })),
        {
          label: benchmarksPage.label,
          href: benchmarksPage.path,
          active: pathname === benchmarksPage.path,
        },
      ]}
      builtWith={[
        {
          label: "ui",
          href: "https://github.com/moritzbrantner/ui",
          description: "Components, theme and this page frame.",
        },
        {
          label: "charts",
          href: "https://github.com/moritzbrantner/charts",
          description: "The charts of the benchmarks.",
        },
        {
          label: "tables",
          href: "https://github.com/moritzbrantner/tables",
          description: "The table of all counts.",
        },
        {
          label: "crdt-lab",
          href: "https://github.com/moritzbrantner/crdt-lab",
          description: "Merges the edits of two regions. Rust, compiled to WebAssembly.",
        },
      ]}
    >
      <PageShell background="none" maxWidth="wide">
        <PageContent>
          {current && current.pages.length > 1 ? (
            <nav aria-label={current.name} className="flex flex-wrap gap-x-5 gap-y-1 border-b">
              {current.pages.map(({ path, label }) => (
                <Link
                  key={path}
                  href={path}
                  aria-current={path === pathname ? "page" : undefined}
                  className="-mb-px flex min-h-10 items-center border-b-2 border-transparent text-sm text-muted-foreground hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-foreground"
                >
                  {label}
                </Link>
              ))}
            </nav>
          ) : null}
          {children}
          <PageSteps path={pathname} />
        </PageContent>
      </PageShell>
    </ShowcaseShell>
  );
}
