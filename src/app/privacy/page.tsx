import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy Policy | KS Express — 80mm Driver Ticket Print",
  description:
    "Privacy policy for the KS Express 80mm Driver Ticket Print Chrome and Edge extension.",
};

export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-slate-950 px-4 py-12 text-slate-100">
      <div className="mx-auto max-w-3xl rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl sm:p-10">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-sky-400">
              Chrome &amp; Edge Extension Privacy Policy
            </p>
            <h1 className="mt-1 text-2xl font-bold text-white">
              KS Express — 80mm Driver Ticket Print
            </h1>
          </div>
          <span className="rounded-full border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-medium text-slate-300">
            Last Updated: 2026-12-21
          </span>
        </div>

        <div className="space-y-6 text-sm leading-6 text-slate-300">
          <section>
            <h2 className="mb-2 text-base font-semibold text-white">1. Overview</h2>
            <p>
              <strong>KS Express — 80mm Driver Ticket Print</strong> is an operational helper
              extension built for Kim Seng Express ticketing staff using{" "}
              <code className="rounded bg-slate-800 px-1.5 py-0.5 text-sky-300">
                https://kimsengexpress.bookmebus.com/*
              </code>
              . It provides an 80mm thermal receipt customization modal and a Khmer waiting-location
              autocomplete helper inside the BookMeBus admin interface, and also enables the Khmer
              waiting-location suggestion helper on KS AI (
              <code className="rounded bg-slate-800 px-1.5 py-0.5 text-sky-300">
                https://kimseng-ai.vercel.app/*
              </code>{" "}
              and local development origins).
            </p>
          </section>

          <section>
            <h2 className="mb-2 text-base font-semibold text-white">
              2. No Personal Data Collection or Transmission
            </h2>
            <p>
              This extension collects <strong>zero</strong> personal data, passenger information,
              phone numbers, financial details, authentication credentials, browsing history, or
              analytics. It does not make external network requests, does not transmit any page
              content to remote servers, and does not sell or share any data with third parties.
            </p>
          </section>

          <section>
            <h2 className="mb-2 text-base font-semibold text-white">
              3. Local Browser Storage Only
            </h2>
            <p>
              Custom top quick tags, Khmer waiting phrases, deleted-default markers, and your preferred
              80mm font size are stored exclusively on your own device inside browser{" "}
              <code className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-200">
                localStorage
              </code>{" "}
              (<code className="rounded bg-slate-800 px-1 py-0.5">ks_desc_pinned_tags_v1</code>,{" "}
              <code className="rounded bg-slate-800 px-1 py-0.5">ks_desc_phrases_v1</code>,{" "}
              <code className="rounded bg-slate-800 px-1 py-0.5">ks_desc_deleted_phrases_v1</code>,{" "}
              <code className="rounded bg-slate-800 px-1 py-0.5">ks_driver_print_presets_v1</code>,
              and{" "}
              <code className="rounded bg-slate-800 px-1 py-0.5">ks_driver_print_font_size_v2</code>
              ). This data never leaves your browser unless you clear your site data manually.
            </p>
          </section>

          <section>
            <h2 className="mb-2 text-base font-semibold text-white">
              4. Host Permissions &amp; Scope
            </h2>
            <p>
              The extension requests content script access strictly for{" "}
              <code className="rounded bg-slate-800 px-1.5 py-0.5 text-sky-300">
                https://kimsengexpress.bookmebus.com/*
              </code>{" "}
              (80mm receipt formatting and Khmer waiting-location suggestions) plus{" "}
              <code className="rounded bg-slate-800 px-1.5 py-0.5 text-sky-300">
                https://kimseng-ai.vercel.app/*
              </code>
              ,{" "}
              <code className="rounded bg-slate-800 px-1.5 py-0.5 text-sky-300">
                http://localhost/*
              </code>
              , and{" "}
              <code className="rounded bg-slate-800 px-1.5 py-0.5 text-sky-300">
                http://127.0.0.1/*
              </code>{" "}
              (Khmer waiting-location autocomplete on KS AI Boarding List and reservation description
              editors only; 80mm print interception remains restricted to BookMeBus). It is
              inactive on all other websites.
            </p>
          </section>

          <section>
            <h2 className="mb-2 text-base font-semibold text-white">5. Support &amp; Contact</h2>
            <p>
              For Kim Seng Express internal support or questions regarding this privacy policy,
              please contact your Kim Seng Express operations administrator or return to the{" "}
              <Link href="/" className="font-medium text-sky-400 underline hover:text-sky-300">
                KS AI Dashboard
              </Link>
              .
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
