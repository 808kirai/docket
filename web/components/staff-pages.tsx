import { Button } from "@/components/ui/button";
import { PendingSubmit } from "./pending-submit";
import { signIn, signOut } from "@/app/(en)/staff/actions";
import type { StaffRole } from "@/lib/staff/guard";
import { t, type Lang, type MessageKey } from "@/lib/i18n";
import { signInErrorKey } from "@/lib/staff/error-keys";
import { StaffNav } from "./staff-nav";
import { FIELD, PAGE_TITLE } from "@/lib/ui/type";

const ROLE_KEYS: Record<StaffRole, MessageKey> = {
  officer: "staff.role.officer",
  senior_officer: "staff.role.senior_officer",
  commissioner: "staff.role.commissioner",
  admin: "staff.role.admin",
  advocate: "staff.error.not_staff",
  complainant: "staff.error.not_staff",
};

function Frame({ lang, title, lead, role = null, children }: { lang: Lang; title: string; lead?: string; role?: string | null; children: React.ReactNode }) {
  return (
    <div lang={lang} className="flex flex-1 flex-col">
      <main className="page flex-1 pt-12 pb-24 md:pt-16">
        {role ? <div className="mb-10"><StaffNav lang={lang} role={role} /></div> : null}
        <div className="grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-4">
            <h1 className={PAGE_TITLE}>{title}</h1>
            {lead ? <p className="max-w-[60ch] text-lg leading-relaxed text-foreground/80">{lead}</p> : null}
          </div>
          <div>{children}</div>
        </div>
      </main>
    </div>
  );
}

export function StaffSignIn({ lang, error, next }: { lang: Lang; error: string | null; next: string }) {
  return (
    <Frame lang={lang} title={t(lang, "staff.signIn.title")} lead={t(lang, "staff.signIn.lead")}>
      {error ? (
        <p role="alert" className="mb-6 rounded-xl border border-destructive p-4 text-base text-destructive">
          {t(lang, signInErrorKey(error))}
        </p>
      ) : null}
      <form action={signIn} className="flex flex-col gap-5 rounded-lg border border-border bg-card p-6 shadow-[var(--card-shadow)] md:p-8">
        <input type="hidden" name="lang" value={lang} />
        <input type="hidden" name="next" value={next} />
        <label className="flex flex-col gap-2 font-medium">
          {t(lang, "staff.email")}
          <input name="email" type="email" autoComplete="username" required maxLength={254} className={FIELD} />
        </label>
        <label className="flex flex-col gap-2 font-medium">
          {t(lang, "staff.password")}
          <input name="password" type="password" autoComplete="current-password" required maxLength={512} className={FIELD} />
        </label>
        <div>
          <PendingSubmit idle={t(lang, "staff.submit")} pending={t(lang, "staff.signingIn")} />
        </div>
      </form>
    </Frame>
  );
}

export function StaffHome({ lang, result }: { lang: Lang; result: { status: "ok"; role: StaffRole } | { status: "forbidden"; role: string | null } }) {
  return (
    <Frame lang={lang} title={t(lang, "staff.home.title")} role={result.status === "ok" ? result.role : null}>
      {result.status === "ok" ? (
        <>
          <p className="text-lg">
            {t(lang, "staff.home.signedInAs")} <span className="font-semibold">{t(lang, ROLE_KEYS[result.role])}</span>
          </p>
        </>
      ) : (
        <>
          <p role="alert" className="rounded-xl border border-destructive p-4 text-base text-destructive">{t(lang, "staff.forbidden")}</p>
          <form action={signOut} className="mt-8">
            <input type="hidden" name="lang" value={lang} />
            <Button type="submit" variant="outline">{t(lang, "staff.signOut")}</Button>
          </form>
        </>
      )}
    </Frame>
  );
}
