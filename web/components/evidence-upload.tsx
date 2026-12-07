import { Button } from "@/components/ui/button";
import { t, type Lang, type MessageKey } from "@/lib/i18n";
import { FLAG_KEY, uploadErrorKey, type UploadStatus } from "@/lib/officer/upload";

/**
 * The statement upload on the officer's case page. The password field is sent to the server once, for the parser;
 * it is not kept, and the page never shows it back. `status` is the result of the last upload, from the query string.
 */
export function EvidenceUpload({ lang, caseId, status, action }: {
  lang: Lang;
  caseId: string;
  status: UploadStatus | null;
  action: (formData: FormData) => Promise<void>;
}) {
  let message: string | null = null;
  if (status?.kind === "done") {
    message = `${t(lang, FLAG_KEY[status.flag])} ${t(lang, "officer.upload.done").replace("{rows}", String(status.rows)).replace("{skipped}", String(status.skipped))}`;
  } else if (status?.kind === "error") {
    message = t(lang, uploadErrorKey(status.code) as MessageKey);
  }
  return (
    <section aria-labelledby="evidence-upload-title" className="space-y-3 border-t pt-8">
      <h2 id="evidence-upload-title" className="text-xl font-light">{t(lang, "officer.upload.title")}</h2>
      <p className="text-sm">{t(lang, "officer.upload.lead")}</p>
      {message ? <p role="status" className="text-sm">{message}</p> : null}
      <form action={action} className="grid gap-3 sm:max-w-md">
        <input type="hidden" name="lang" value={lang} />
        <input type="hidden" name="caseId" value={caseId} />
        <label className="flex flex-col gap-1 text-sm">
          {t(lang, "officer.upload.kind")}
          <select name="kind" defaultValue="bank" className="h-9 rounded-md border bg-background px-2">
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
