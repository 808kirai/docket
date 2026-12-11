// Every staff page shows the site header and the "Synthetic data only" strip. It is set once here, not per page.
import type { ReactNode } from "react";
import { SiteHeader } from "../../../components/site-header";

export default function EnStaffLayout({ children }: { children: ReactNode }) {
  return (
    <div lang="en" className="flex flex-1 flex-col">
      <SiteHeader lang="en" staff />
      {children}
    </div>
  );
}
