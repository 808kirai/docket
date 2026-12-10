import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import { signIn, signOut } from "@/app/(en)/staff/actions";
import type { StaffRole } from "@/lib/staff/guard";
import { t, type Lang, type MessageKey } from "@/lib/i18n";
import { signInErrorKey } from "@/lib/staff/error-keys";
import { StaffNav } from "./staff-nav";

const ROLE_KEYS: Record<StaffRole, MessageKey> = {
  officer: "staff.role.officer",
  senior_officer: "staff.role.senior_officer",
  commissioner: "staff.role.commissioner",
  admin: "staff.role.admin",
  advocate: "staff.error.not_staff",
  complainant: "staff.error.not_staff",
};

function Frame({ lang, title, role = null, children }: { lang: Lang; title: string; role?: string | null; children: React.ReactNode }) {
  return (
    <div lang={lang} className="flex flex-1 flex-col">
      <SiteHeader lang={lang} />
      <main className="mx-auto w-full max-w-md flex-1 px-6 pt-12 pb-24">
        {role ? <div className="mb-8"><StaffNav lang={lang} role={role} /></div> : null}
        <h1 className="text-3xl leading-[1.12] font-light tracking-[-0.02em]">{title}</h1>
        <div className="mt-8">{children}</div>
      </main>
    </div>
  );
}

export function StaffSignIn({ lang, error, next }: { lang: Lang; error: string | null; next: string }) {
  return (
    <Frame lang={lang} title={t(lang, "staff.signIn.title")}>
      <p className="text-base leading-relaxed text-muted-foreground">{t(lang, "staff.signIn.lead")}</p>
      {error ? (
        <p role="alert" className="mt-6 rounded-xl border border-destructive p-4 text-base text-destructive">
          {t(lang, signInErrorKey(error))}
        </p>
      ) : null}
      <form action={signIn} className="mt-6 flex flex-col gap-5">
        <input type="hidden" name="lang" value={lang} />
        <input type="hidden" name="next" value={next} />
        <label className="flex flex-col gap-2 text-base">
          {t(lang, "staff.email")}
          <input name="email" type="email" autoComplete="username" required maxLength={254} className="rounded-md border px-3 py-2" />
        </label>
        <label className="flex flex-col gap-2 text-base">
          {t(lang, "staff.password")}
          <input name="password" type="password" autoComplete="current-password" required maxLength={512} className="rounded-md border px-3 py-2" />
        </label>
        <div>
          <Button type="submit">{t(lang, "staff.submit")}</Button>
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
          <p className="text-base">
            {t(lang, "staff.home.signedInAs")} <span className="font-medium">{t(lang, ROLE_KEYS[result.role])}</span>
          </p>
          <form action={signOut} className="mt-8">
            <input type="hidden" name="lang" value={lang} />
            <Button type="submit" variant="outline">{t(lang, "staff.signOut")}</Button>
          </form>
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
