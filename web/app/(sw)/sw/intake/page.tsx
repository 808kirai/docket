import type { Metadata } from "next";
import { IntakeForm } from "@/components/intake-form";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("sw", "intake.title"),
  description: t("sw", "intake.lead"),
};

export default function IntakeSw() {
  return <IntakeForm lang="sw" />;
}
