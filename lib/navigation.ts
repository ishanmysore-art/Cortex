export type NavItem = {
  href: string;
  label: string;
  /** For the narrow bar on phones. */
  shortLabel?: string;
  exact?: boolean;
};

export const dashboardNav: NavItem[] = [
  { href: "/dashboard", label: "Home", exact: true },
  { href: "/dashboard/notes", label: "Notes" },
  { href: "/dashboard/search", label: "Search" },
  { href: "/dashboard/ask", label: "Ask" },
  { href: "/dashboard/model", label: "Your model", shortLabel: "Model" },
];

export function isActiveNav(item: NavItem, pathname: string) {
  return item.exact ? pathname === item.href : pathname.startsWith(item.href);
}
