import type { Metadata } from "next";
import { HomePage } from "@/components/home-page";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("sw", "app.title"),
  description: t("sw", "app.description"),
};

export default function HomeSw() {
  return <HomePage lang="sw" />;
}
