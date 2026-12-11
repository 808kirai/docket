// Every staff page shows the site header and the "Synthetic data only" strip. It is set once here, not per page.
import type { ReactNode } from "react";
import { SiteHeader } from "../../../../components/site-header";

export default function SwStaffLayout({ children }: { children: ReactNode }) {
  return (
    <div lang="sw" className="flex flex-1 flex-col">
      <SiteHeader lang="sw" staff />
      {children}
    </div>
  );
}
