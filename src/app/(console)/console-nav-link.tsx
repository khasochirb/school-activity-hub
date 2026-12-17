"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { openFormSection } from "@/app/(admin)/_components/collapsible-form-section";

// Marks the page you are on. The overview sits at the root of every other
// console address, so it matches exactly.
// A link to a hidden form section ("/invite-codes#parent-codes") opens that
// section; it is not marked as the page you are on.
export function ConsoleNavLink({ children, href }: { children: ReactNode; href: string }) {
  const pathname = usePathname();
  const [path, sectionId] = href.split("#");
  const current = sectionId
    ? false
    : href === "/super-admin"
      ? pathname === href
      : pathname === href || pathname.startsWith(`${href}/`);

  // On the same page a link only changes the hash, which the section does
  // not hear, so open it directly.
  function onClick(event: React.MouseEvent<HTMLAnchorElement>) {
    if (sectionId && pathname === path && openFormSection(sectionId)) {
      event.preventDefault();
    }
  }

  return (
    <Link aria-current={current ? "page" : undefined} href={href} onClick={onClick} prefetch={false}>
      {children}
    </Link>
  );
}
