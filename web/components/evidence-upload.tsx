import { Button } from "@/components/ui/button";
import { t, type Lang, type MessageKey } from "@/lib/i18n";
import { FLAG_KEY, uploadErrorKey, type UploadCode } from "@/lib/officer/upload";
import type { StoredStatement } from "@/lib/officer/upload-state";

/**
 * The statement upload on the officer's case page. The password field is sent to the server once, for the parser;
 * it is not kept, and the page never shows it back. What is on file comes from the database (`stored`); only a
 * refusal comes from the address (`error`).
 */
export function EvidenceUpload({ lang, caseId, stored, error, action }: {
  lang: Lang;
  caseId: string;
  stored: StoredStatement | null;
  error: UploadCode | null;
  action: (formData: FormData) => Promise<void>;
}) {
  let message: string | null = null;
  if (error) {
    message = t(lang, uploadErrorKey(error) as MessageKey);
  } else if (stored) {
    const count = stored.rows > 0
      ? t(lang, "officer.upload.stored").replace("{rows}", String(stored.rows))
      : t(lang, "officer.upload.stored_no_rows");
    message = stored.check ? `${t(lang, FLAG_KEY[stored.check])} ${count}` : count;
  }
  return (
    <section aria-labelledby="evidence-upload-title" className="space-y-3 border-t pt-8">
      <h2 id="evidence-upload-title" className="text-xl leading-snug font-semibold tracking-[-0.01em]">{t(lang, "officer.upload.title")}</h2>
      <p className="text-sm">{t(lang, "officer.upload.lead")}</p>
      {message ? <p role="status" className="text-sm">{message}</p> : null}
      <form action={action} className="grid gap-3 sm:max-w-md">
        <input type="hidden" name="lang" value={lang} />
        <input type="hidden" name="caseId" value={caseId} />
        <label className="flex flex-col gap-1 text-sm">
          {t(lang, "officer.upload.kind")}
          <select name="kind" defaultValue="bank" className="h-9 max-w-full rounded-md border bg-background px-2">
            <option value="mpesa">{t(lang, "officer.upload.kind.mpesa")}</option>
            <option value="bank">{t(lang, "officer.upload.kind.bank")}</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t(lang, "officer.upload.file")}
          <input type="file" name="file" accept="application/pdf" required className="text-sm" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t(lang, "officer.upload.password")}
          <input type="password" name="password" autoComplete="off" className="h-9 rounded-md border bg-background px-2" />
        </label>
        <div>
          <Button type="submit" variant="outline">{t(lang, "officer.upload.submit")}</Button>
        </div>
      </form>
    </section>
  );
}
