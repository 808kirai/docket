import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import { signIn, signOut } from "@/app/staff/actions";
import type { StaffRole } from "@/lib/staff/guard";
import { t, type Lang, type MessageKey } from "@/lib/i18n";

const SIGN_IN_ERRORS: Record<string, MessageKey> = {
  invalid_credentials: "staff.error.invalid_credentials",
  not_staff: "staff.error.not_staff",
  session_ended: "staff.error.session_ended",
  auth_failed: "staff.error.auth_failed",
  rate_limited: "staff.error.rate_limited",
};

const ROLE_KEYS: Record<StaffRole, MessageKey> = {
  officer: "staff.role.officer",
  senior_officer: "staff.role.senior_officer",
  commissioner: "staff.role.commissioner",
  admin: "staff.role.admin",
  advocate: "staff.error.not_staff",
  complainant: "staff.error.not_staff",
};

function Frame({ lang, title, children }: { lang: Lang; title: string; children: React.ReactNode }) {
  return (
    <div lang={lang} className="flex flex-1 flex-col">
      <SiteHeader lang={lang} />
      <main className="mx-auto w-full max-w-md flex-1 px-6 pt-12 pb-24">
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
          {t(lang, SIGN_IN_ERRORS[error] ?? "staff.error.auth_failed")}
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
    <Frame lang={lang} title={t(lang, "staff.home.title")}>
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
