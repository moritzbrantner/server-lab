"use client";

import { PageContent, PageShell, ShowcaseShell, labCatalog } from "@moritzbrantner/ui/shell";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { topics } from "@/lib/pages";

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
        { label: "Benchmarks", href: "/benchmarks/", active: pathname === "/benchmarks/" },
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
        </PageContent>
      </PageShell>
    </ShowcaseShell>
  );
}
