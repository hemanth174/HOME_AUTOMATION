import { ArrowUpRight, Mail } from "lucide-react";
import PublicSitePage from "@/components/PublicSitePage";
import { CATEGORIES } from "@/lib/orderCategories";
import ContactSalesForm from "./ContactSalesForm";

const salesEmail = "vikatechcontrol@gmail.com";

export default async function ContactSalesPage({ searchParams }) {
  const { category } = await searchParams;
  const initialCategory = CATEGORIES.find(({ id }) => id === category)?.id ?? "home";

  return (
    <PublicSitePage
      label="Hardware and installation"
      title="Contact sales"
      intro="Tell us what you need. We’ll use your project details to prepare a quote."
      wide
      compactIntro
    >
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(15rem,19rem)] lg:gap-7">
        <ContactSalesForm key={initialCategory} initialCategory={initialCategory} />

        <aside
          aria-labelledby="sales-help-title"
          className="min-w-0 space-y-5 rounded-[1.5rem] bg-[#18283d] p-5 text-white [--text:#fff] sm:p-6"
        >
          <div>
            <h2 id="sales-help-title" className="text-lg font-bold">
              What happens next?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#d5e0ed]">
              After you submit, you’ll get a tracking link to follow your
              request.
            </p>
          </div>
          <div className="border-t border-white/20 pt-4">
            <h3 className="text-sm font-bold">Prefer email?</h3>
            <a
              href={
                "mailto:" + salesEmail + "?subject=VikaTech%20sales%20inquiry"
              }
              className="mt-1 inline-flex min-h-11 max-w-full items-center gap-2 rounded-sm text-[0.8125rem] font-semibold underline underline-offset-4 focus-visible:outline-white!"
            >
              <Mail size={16} aria-hidden="true" className="shrink-0" />
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {salesEmail}
              </span>
            </a>
          </div>
          <a
            href="/partner-program"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-sm text-sm font-bold hover:underline focus-visible:outline-white!"
          >
            Partner program <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        </aside>
      </div>
    </PublicSitePage>
  );
}
