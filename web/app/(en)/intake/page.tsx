import type { Metadata } from "next";
import { IntakeForm } from "@/components/intake-form";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("en", "intake.title"),
  description: t("en", "intake.lead"),
};

export default function IntakeEn() {
  return <IntakeForm lang="en" />;
}
