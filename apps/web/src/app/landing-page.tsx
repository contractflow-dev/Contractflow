import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AlertTriangle, FileText } from "lucide-react";
import Link from "next/dist/client/link";

const navLinks = [
  "Workspaces",
  "Lifecycle",
  "Features",
  "Security",
  "Case Studies",
];

const stages = [
  { n: "01", name: "Bid", note: "Q1 Done", state: "done" },
  { n: "02", name: "Mobilization", note: "Done", state: "done" },
  { n: "03", name: "Groundbreak", note: "Pending", state: "pending" },
  { n: "04", name: "Interim Claim", note: "Queue", state: "queued" },
] as const;

const stageStyles = {
  done: "border-emerald-400 text-emerald-400",
  pending: "border-amber-400 text-amber-400",
  queued: "border-slate-600 text-slate-500",
};

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[#070b14] text-slate-100">
      {/* Header */}
      <header className="relative z-20 border-b border-white/5 bg-[#0a0f1a]/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-6">
          <Link href="/" className="flex items-center gap-2 font-semibold">
            <span className="flex size-7 items-center justify-center rounded bg-[#b4490f]">
              <FileText className="size-4 text-white" />
            </span>
            ContractFlow
          </Link>

          <nav className="hidden gap-8 text-xs text-slate-400 md:flex">
            {navLinks.map((l) => (
              <a
                key={l}
                href={`#${l.toLowerCase().replace(" ", "-")}`}
                className="transition-colors hover:text-white"
              >
                {l}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-4">
            <a
              href="/sign-in"
              className="text-xs font-medium text-slate-200 hover:text-white"
            >
              Sign In
            </a>
            <Button
              size="sm"
              className="bg-[#b4490f] text-white hover:bg-[#c9540f]"
            >
              Request Demo
            </Button>
          </div>
        </div>
      </header>

      {/* Hero */}
      <main className="relative overflow-hidden">
        {/* Background: put your photo at /public/hero-rig.jpg */}
        <div
          aria-hidden
          className="absolute inset-0 bg-cover bg-center"
          style={{
            backgroundImage:
              "linear-gradient(to right, rgba(7,11,20,.92) 0%, rgba(7,11,20,.55) 55%, rgba(7,11,20,.8) 100%), linear-gradient(to bottom, rgba(7,11,20,.3), #070b14), url('/hero-rig.jpg')",
          }}
        />

        <section className="relative z-10 mx-auto grid max-w-6xl items-center gap-12 px-6 py-20 lg:grid-cols-[1.1fr_1fr] lg:py-28">
          {/* Left: copy */}
          <div className="max-w-xl">
            <div className="mb-6 flex items-center gap-3 text-xs text-slate-400">
              <Badge className="rounded border border-[#b4490f]/50 bg-[#b4490f]/20 text-[10px] font-semibold text-[#e0763a]">
                Enterprise grade
              </Badge>
              Pre-certified to ISO 29001 standard
            </div>

            <h1 className="text-4xl font-bold leading-[1.1] tracking-tight sm:text-5xl">
              Heavy Infrastructure Contract Lifecycle Engine
            </h1>

            <p className="mt-6 max-w-md text-sm leading-relaxed text-slate-400">
              Replace fragmented emails, compliance blindspots, and payment
              delays with a unified, role-scoped tracking platform built
              specifically for Energy capital projects.
            </p>

            <div className="mt-8 flex flex-wrap gap-3">
              <Button className="bg-[#b4490f] text-white hover:bg-[#c9540f]">
                Schedule Capital Assessment →
              </Button>
              <Button
                variant="outline"
                className="border-white/15 bg-transparent text-slate-200 hover:bg-white/5"
              >
                Explore Architecture
              </Button>
            </div>

            <div className="mt-10 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
              <span className="text-[10px] text-slate-500">
                Trusted by asset owners across:
              </span>
              {["Permian Basin", "Gulf of Mexico", "North Sea"].map((r) => (
                <span key={r} className="font-medium text-slate-300">
                  {r}
                </span>
              ))}
            </div>
          </div>

          {/* Right: module card */}
          <div className="rounded-lg border border-white/10 bg-[#0d1424]/90 p-5 shadow-2xl backdrop-blur">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">
                  Capital Construction Module — #TX-9024
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Active Milestone Pipeline (EPC Phase 3B)
                </p>
              </div>
              <Badge
                variant="outline"
                className="shrink-0 rounded border-amber-500/60 bg-amber-500/10 text-[10px] text-amber-400"
              >
                HSE Hold (Approval Pending)
              </Badge>
            </div>

            {/* Stepper */}
            <ol className="mt-6 grid grid-cols-4 text-center">
              {stages.map((s, i) => (
                <li key={s.n} className="relative flex flex-col items-center">
                  {i < stages.length - 1 && (
                    <span
                      aria-hidden
                      className={`absolute left-1/2 top-4 h-px w-full ${
                        s.state === "done"
                          ? "bg-emerald-400/70"
                          : "bg-slate-700"
                      }`}
                    />
                  )}
                  <span
                    className={`relative z-10 flex size-8 items-center justify-center rounded-full border bg-[#0d1424] text-[10px] font-semibold ${stageStyles[s.state]}`}
                  >
                    {s.n}
                  </span>
                  <span className="mt-2 text-[11px] font-medium text-slate-200">
                    {s.name}
                  </span>
                  <span className="text-[10px] text-slate-500">{s.note}</span>
                </li>
              ))}
            </ol>

            {/* Alert */}
            <div
              role="alert"
              className="mt-6 flex gap-3 rounded-md border border-red-500/40 bg-red-500/10 p-3"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-400" />
              <div>
                <p className="text-xs font-semibold text-red-300">
                  Critical Bottleneck Identified: Welding Certificate Expired
                </p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  HSE clearance holding up $1.2M Mobilization claim. Alert sent
                  to Contractor.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
