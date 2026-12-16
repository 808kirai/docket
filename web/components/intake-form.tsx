"use client";

// The intake page. The person types what happened; the assistant replies and offers suggested
// answers. Nothing is saved here: suggestions are used only when the person clicks "Use this",
// every name, date and amount is read back and confirmed, and the copy is a PDF they download.
import { useRef, useState, type ReactNode } from "react";
import { SiteHeader } from "@/components/site-header";
import { SavedHeading } from "@/components/intake-saved-heading";
import { t, type Lang, type MessageKey } from "@/lib/i18n";
import { FIELD_TYPE, NO_UNKNOWN, UNKNOWN } from "@/lib/intake/fields";
import type { FieldId } from "@/lib/intake/fields";
import { enumOptionsOf, parseIsoDate, parseKesToCents, requiredFields } from "@/lib/intake/schema";
import type { HelpForm } from "@/lib/intake/schema";
import { isConfirmed, readbackKey, readbackLines } from "@/lib/intake/readback";
import { pdfErrorKey, saveErrorKey, turnErrorKey } from "@/lib/rate-limit/messages";
import { buttonVariants } from "@/components/ui/button";
import { PAGE_TITLE, SECTION_TITLE } from "@/lib/ui/type";

type Suggestion = { field: FieldId; value: string };
type Message = { id: number; who: "you" | "assistant"; text: string };

// Questions the page asks in addition to the required list, when the person complains for someone else.
const ON_BEHALF_FIELDS: readonly FieldId[] = ["app_s7a_name", "app_s7a_address"];

// Asked on every record: who the complaint is against decides the screening (R14, R15). Saved only once answered.
const ALWAYS_ASKED: readonly FieldId[] = ["app_respondent_type"];

function fieldLabel(lang: Lang, id: FieldId): string {
  return t(lang, `intake.field.${id}` as MessageKey);
}

function optionLabel(lang: Lang, value: string): string {
  return t(lang, `intake.option.${value}` as MessageKey);
}

function questionsFor(form: HelpForm): FieldId[] {
  const extra = form.s6_on_behalf === true ? ON_BEHALF_FIELDS : [];
  return [...ALWAYS_ASKED, ...requiredFields(form), ...extra].filter(
    (id, i, all) => all.indexOf(id) === i && form[id] === undefined,
  );
}

export function IntakeForm({ lang }: { lang: Lang }) {
  // One id per visit, made on first use (never during render: the page is prerendered).
  const scopeRef = useRef<string | null>(null);
  const [form, setForm] = useState<HelpForm>({});
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [turnError, setTurnError] = useState<MessageKey | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [confirmedKey, setConfirmedKey] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<MessageKey | null>(null);
  const [nextId, setNextId] = useState(1);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Shown once, here. Never stored in the page's state after the person leaves.
  const [saved, setSaved] = useState<{ fileRef: string; trackingPin: string } | null>(null);

  async function saveComplaint() {
    if (saving || saved) return;
    setSaving(true);
    setSaveError(null);
    try {
      const res = await fetch("/api/intake/save", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ form, confirmedKey, lang }),
      });
      const data = (await res.json()) as { fileRef?: string; trackingPin?: string; error?: { code: string } };
      if (!res.ok || !data.fileRef || !data.trackingPin) {
        setSaveError(data.error?.code ?? "unavailable");
        return;
      }
      setSaved({ fileRef: data.fileRef, trackingPin: data.trackingPin });
    } catch {
      setSaveError("unavailable");
    } finally {
      setSaving(false);
    }
  }

  const setField = (id: FieldId, value: string | number | boolean | undefined) =>
    setForm((prev) => {
      const next = { ...prev, [id]: value } as HelpForm;
      if (value === undefined) delete next[id];
      return next;
    });

  async function sendTurn() {
    const text = draft.trim();
    if (!text || busy) return;
    scopeRef.current ??= crypto.randomUUID();
    setBusy(true);
    setTurnError(null);
    const you: Message = { id: nextId, who: "you", text };
    setNextId((n) => n + 1);
    setMessages((m) => [...m, you]);
    setDraft("");
    try {
      const res = await fetch("/api/intake/turn", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scope: scopeRef.current, personText: text, form }),
      });
      if (!res.ok) {
        setTurnError(turnErrorKey(res.status));
        return;
      }
      const data = (await res.json()) as { reply: string; suggestions: Suggestion[] };
      setMessages((m) => [...m, { id: nextId + 1, who: "assistant", text: data.reply }]);
      setNextId((n) => n + 2);
      setSuggestions(data.suggestions);
    } catch {
      setTurnError(turnErrorKey(0));
    } finally {
      setBusy(false);
    }
  }

  function acceptSuggestion(s: Suggestion) {
    setField(s.field, s.value);
    setSuggestions((list) => list.filter((x) => x !== s));
  }

  async function downloadCopy() {
    setPdfError(null);
    try {
      const res = await fetch("/api/intake/pdf", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        setPdfError(pdfErrorKey(res.status));
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "complaint-working-copy.pdf";
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setPdfError(pdfErrorKey(0));
    }
  }

  const consent = form.app_consent_given === true;
  const lines = readbackLines(form);
  const confirmed = isConfirmed(form, confirmedKey);
  const changedAfterConfirm = confirmedKey !== null && !confirmed;
  const questions = questionsFor(form);

  return (
    <div lang={lang} className="flex flex-1 flex-col">
      <SiteHeader lang={lang} />
      <main className="page grid flex-1 content-start gap-x-16 gap-y-12 pt-12 pb-24 md:pt-16 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] xl:gap-x-24">
        <header className="space-y-3 lg:col-span-2">
          <h1 className={PAGE_TITLE}>
            {t(lang, "intake.title")}
          </h1>
          <p className="max-w-[75ch] text-lg leading-relaxed text-foreground/80">{t(lang, "intake.lead")}</p>
          <p className="max-w-[75ch] text-foreground/70">{t(lang, "intake.draftNote")}</p>
        </header>

        <section aria-labelledby="chat-heading" className="space-y-4 rounded-lg border border-border bg-card p-6 shadow-[var(--card-shadow)] lg:sticky lg:top-6 lg:col-start-1 lg:row-span-5 lg:row-start-2 lg:max-h-[calc(100vh-3rem)] lg:self-start lg:overflow-y-auto">
          <h2 id="chat-heading" className={SECTION_TITLE}>{t(lang, "intake.chatHeading")}</h2>
          <ol className="space-y-3" aria-live="polite">
            {messages.map((m) => (
              <li key={m.id} className="rounded-md border border-border bg-background p-3">
                <p className="text-sm font-medium">
                  {m.who === "you" ? t(lang, "intake.you") : t(lang, "intake.assistant")}
                </p>
                <p className="whitespace-pre-line">{m.text}</p>
              </li>
            ))}
          </ol>
          {turnError ? <p role="alert" className="text-sm">{t(lang, turnError)}</p> : null}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendTurn();
            }}
            className="space-y-2"
          >
            <label htmlFor="chat-input" className="block text-sm font-medium">
              {t(lang, "intake.chatLabel")}
            </label>
            <textarea
              id="chat-input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={t(lang, "intake.chatPlaceholder")}
              rows={3}
              maxLength={2000}
              className="w-full rounded-md border border-input bg-background p-3 text-base"
            />
            <button
              type="submit"
              disabled={busy || draft.trim() === ""}
              className={buttonVariants()}
            >
              {busy ? t(lang, "intake.sending") : t(lang, "intake.send")}
            </button>
          </form>

          {suggestions.length > 0 ? (
            <div className="space-y-2">
              <h3 className="font-medium">{t(lang, "intake.suggestionsHeading")}</h3>
              <p className="text-sm text-muted-foreground">{t(lang, "intake.suggestionsLead")}</p>
              <ul className="space-y-2">
                {suggestions.map((s) => (
                  <li key={`${s.field}:${s.value}`} className="flex flex-wrap items-center gap-3">
                    <span className="text-sm text-muted-foreground">{fieldLabel(lang, s.field)}:</span>
                    <span>{s.value}</span>
                    <button
                      type="button"
                      onClick={() => acceptSuggestion(s)}
                      className={buttonVariants({ variant: "outline", size: "sm" })}
                    >
                      {t(lang, "intake.useSuggestion")}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>

        <section aria-labelledby="questions-heading" className="space-y-6 lg:col-start-2">
          <h2 id="questions-heading" className={SECTION_TITLE}>{t(lang, "intake.questionsHeading")}</h2>
          {questions.length === 0 ? <p>{t(lang, "intake.questionsEmpty")}</p> : null}
          {questions.map((id) => (
            <Question key={id} lang={lang} id={id} onChange={(v) => setField(id, v)} />
          ))}
        </section>

        <section aria-labelledby="readback-heading" className="space-y-4 lg:col-start-2">
          <h2 id="readback-heading" className={SECTION_TITLE}>{t(lang, "intake.readbackHeading")}</h2>
          <p className="text-sm text-muted-foreground">{t(lang, "intake.readbackLead")}</p>
          {lines.length === 0 ? (
            <p>{t(lang, "intake.readbackEmpty")}</p>
          ) : (
            <dl className="divide-y divide-border rounded-lg border border-border bg-card">
              {lines.map((line) => (
                <div key={line.field} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 p-3">
                  <dt className="text-sm text-muted-foreground">{fieldLabel(lang, line.field)}</dt>
                  <dd className="break-words">{line.shown}</dd>
                </div>
              ))}
            </dl>
          )}
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setField("app_consent_given", e.target.checked ? true : undefined)}
              className="mt-1"
            />
            <span>{t(lang, "intake.consentLabel")}</span>
          </label>
          {!consent ? <p className="text-sm text-muted-foreground">{t(lang, "intake.consentNeeded")}</p> : null}
          <button
            type="button"
            disabled={!consent || lines.length === 0}
            onClick={() => setConfirmedKey(readbackKey(form))}
            className={buttonVariants()}
          >
            {t(lang, "intake.confirmButton")}
          </button>
          {confirmed ? <p role="status">{t(lang, "intake.confirmed")}</p> : null}
          {changedAfterConfirm ? <p role="status">{t(lang, "intake.changedAfterConfirm")}</p> : null}
        </section>

        <section aria-labelledby="declaration-heading" className="space-y-3 lg:col-start-2">
          <h2 id="declaration-heading" className={SECTION_TITLE}>{t(lang, "intake.declarationHeading")}</h2>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={form.decl_signed === true}
              onChange={(e) => setField("decl_signed", e.target.checked ? true : undefined)}
              className="mt-1"
            />
            <span>{t(lang, "intake.declarationLabel")}</span>
          </label>
          <p className="text-sm text-muted-foreground">{t(lang, "intake.declarationNote")}</p>
          <div className="space-y-2">
            <label htmlFor="decl-date" className="block font-medium">{t(lang, "intake.field.decl_date")}</label>
            <input
              id="decl-date"
              type="date"
              value={typeof form.decl_date === "string" ? form.decl_date : ""}
              onChange={(e) => setField("decl_date", parseIsoDate(e.target.value) ?? undefined)}
              className="h-11 rounded-md border border-input bg-background px-3 text-base"
            />
          </div>
        </section>

        <section aria-labelledby="save-heading" className="space-y-3 lg:col-start-2">
          <h2 id="save-heading" className={SECTION_TITLE}>{t(lang, "intake.saveHeading")}</h2>
          {saved ? (
            <div role="status" className="space-y-2 rounded-lg border border-border bg-card p-6">
              <SavedHeading lang={lang} />
              <p className="text-muted-foreground">{t(lang, "intake.savedLead")}</p>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                <dt className="text-sm text-muted-foreground">{t(lang, "intake.fileRefLabel")}</dt>
                <dd className="font-mono">{saved.fileRef}</dd>
                <dt className="text-sm text-muted-foreground">{t(lang, "intake.pinLabel")}</dt>
                <dd className="font-mono">{saved.trackingPin}</dd>
              </dl>
              <p className="text-sm">{t(lang, "intake.pinOnce")}</p>
            </div>
          ) : (
            <>
              <p className="text-muted-foreground">{t(lang, "intake.saveLead")}</p>
              <button
                type="button"
                disabled={saving || !consent || !confirmed || questions.length > 0 || form.decl_signed !== true}
                onClick={() => void saveComplaint()}
                className={buttonVariants()}
              >
                {saving ? t(lang, "intake.saving") : t(lang, "intake.saveButton")}
              </button>
              {saveError ? (
                <p role="alert" className="text-sm">
                  {t(lang, saveErrorKey(saveError))}
                </p>
              ) : null}
            </>
          )}
        </section>

        <section aria-labelledby="pdf-heading" className="space-y-3 lg:col-start-2">
          <h2 id="pdf-heading" className={SECTION_TITLE}>{t(lang, "intake.pdfHeading")}</h2>
          <p className="text-muted-foreground">{t(lang, "intake.pdfLead")}</p>
          <button
            type="button"
            onClick={() => void downloadCopy()}
            className={buttonVariants({ variant: "outline" })}
          >
            {t(lang, "intake.pdfButton")}
          </button>
          {pdfError ? <p role="alert" className="text-sm">{t(lang, pdfError)}</p> : null}
        </section>
      </main>
    </div>
  );
}

function Question({ lang, id, onChange }: { lang: Lang; id: FieldId; onChange: (v: string | number | boolean | undefined) => void }) {
  const type = FIELD_TYPE[id];
  const inputId = `q-${id}`;
  const label = fieldLabel(lang, id);
  const [money, setMoney] = useState("");
  const [moneyError, setMoneyError] = useState(false);
  const unknownButton = !NO_UNKNOWN.includes(id) ? (
    <button type="button" onClick={() => onChange(UNKNOWN)} className="text-sm font-medium underline underline-offset-4 hover:text-primary">
      {t(lang, "intake.dontKnow")}
    </button>
  ) : null;

  let control: ReactNode;
  switch (type) {
    case "text":
      control = <input id={inputId} type="text" maxLength={500} onBlur={(e) => onChange(e.target.value.trim() || undefined)} className="h-11 w-full rounded-md border border-input bg-background px-3 text-base" />;
      break;
    case "date":
      control = (
        <>
          <input
            id={inputId}
            type="date"
            aria-describedby={`${inputId}-hint`}
            onChange={(e) => onChange(parseIsoDate(e.target.value) ?? undefined)}
            className="h-11 rounded-md border border-input bg-background px-3 text-base"
          />
          <span id={`${inputId}-hint`} className="block text-sm text-muted-foreground">{t(lang, "intake.dateHint")}</span>
        </>
      );
      break;
    case "money":
      control = (
        <>
          <input
            id={inputId}
            type="text"
            inputMode="decimal"
            value={money}
            aria-describedby={`${inputId}-hint`}
            onChange={(e) => {
              setMoney(e.target.value);
              const cents = e.target.value.trim() === "" ? null : parseKesToCents(e.target.value);
              setMoneyError(e.target.value.trim() !== "" && cents === null);
              onChange(cents ?? undefined);
            }}
            className="h-11 rounded-md border border-input bg-background px-3 text-base"
          />
          <span id={`${inputId}-hint`} className="block text-sm text-muted-foreground">{t(lang, "intake.moneyHint")}</span>
          {moneyError ? <span role="alert" className="block text-sm">{t(lang, "intake.moneyInvalid")}</span> : null}
        </>
      );
      break;
    case "bool":
      control = (
        <div role="group" aria-label={label} className="flex flex-wrap gap-3">
          <button type="button" onClick={() => onChange(true)} className={buttonVariants({ variant: "outline", size: "sm" })}>
            {t(lang, "intake.yes")}
          </button>
          <button type="button" onClick={() => onChange(false)} className={buttonVariants({ variant: "outline", size: "sm" })}>
            {t(lang, "intake.no")}
          </button>
        </div>
      );
      break;
    case "checkbox":
      control = <input id={inputId} type="checkbox" onChange={(e) => onChange(e.target.checked)} />;
      break;
    case "enum":
      control = (
        <select id={inputId} defaultValue="" onChange={(e) => onChange(e.target.value || undefined)} className="block h-11 w-full rounded-md border border-input bg-background px-3 text-base">
          <option value="" disabled>—</option>
          {enumOptionsOf(id).map((o) => (
            <option key={o} value={o}>{optionLabel(lang, o)}</option>
          ))}
        </select>
      );
      break;
  }

  return (
    <div className="space-y-2">
      {type === "bool" ? (
        <p className="font-medium">{label}</p>
      ) : (
        <label htmlFor={inputId} className="block font-medium">{label}</label>
      )}
      {control}
      {unknownButton}
    </div>
  );
}
