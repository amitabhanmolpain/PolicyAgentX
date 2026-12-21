import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { ArrowRight, BarChart2, Clock, GitCompare, ShieldAlert } from "lucide-react";

const metrics = [
  { label: "Simulations run", value: "12,847", note: "Historical scenarios" },
  { label: "Policies analyzed", value: "3,291", note: "Central & state drafts" },
  { label: "Regions modeled", value: "142", note: "Districts & metros" },
  { label: "Model agreement", value: "97.3%", note: "Cross-agent consistency" },
];

const workflows = [
  {
    to: "/simulate-policy",
    icon: BarChart2,
    title: "Policy Simulator",
    description:
      "Draft or paste an Indian policy proposal and receive structured economic, social, business, and government impact projections.",
    action: "Open simulator",
  },
  {
    to: "/compare",
    icon: GitCompare,
    title: "Revision Comparison",
    description:
      "Compare your baseline proposal against an improved revision side by side across GDP, employment, inflation, and sentiment.",
    action: "Compare policies",
  },
  {
    to: "/history",
    icon: Clock,
    title: "Simulation Archive",
    description:
      "Inspect past analyses, review protest risk indicators and recommendations, and manage stored policy runs.",
    action: "Browse archive",
  },
];

const HomePage = () => (
  <div className="relative bg-background">
    <div className="bg-subtle-grid pointer-events-none absolute inset-x-0 top-0 h-[440px]" />

    <section className="relative container mx-auto max-w-6xl px-4 pb-16 pt-20 sm:px-6 md:pt-28 md:pb-24">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: "easeOut" }}
        className="max-w-3xl"
      >
        <div className="mb-6 inline-flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground">
          <span className="h-1.5 w-1.5 rounded-full bg-success" />
          India Policy Intelligence Engine
        </div>

        <h1 className="text-4xl font-semibold tracking-tight text-foreground sm:text-5xl md:text-[3.5rem] md:leading-[1.08]">
          Model economic and social impact before a policy ships.
        </h1>

        <p className="mt-5 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
          PolicyAgentX runs multi-agent impact simulations on Indian fiscal, regulatory, and welfare proposals—surfacing macroeconomic trade-offs, affected groups, and protest risk in one structured report.
        </p>

        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Link to="/simulate-policy" className="premium-button-primary">
            Start simulation
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link to="/compare" className="premium-button-secondary">
            Compare revisions
          </Link>
        </div>
      </motion.div>

      {/* Hairline-divided KPI strip */}
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, delay: 0.1, ease: "easeOut" }}
        className="mt-16 overflow-hidden rounded-lg border border-border bg-card"
      >
        <div className="grid grid-cols-2 divide-y divide-border md:grid-cols-4 md:divide-x md:divide-y-0">
          {metrics.map((m, idx) => (
            <div
              key={m.label}
              className={`p-5 sm:p-6 ${idx % 2 === 1 ? "border-l border-border md:border-l-0" : ""}`}
            >
              <p className="text-xs font-medium text-muted-foreground">{m.label}</p>
              <p className="metric-value mt-2 text-2xl font-semibold text-foreground sm:text-3xl">
                {m.value}
              </p>
              <p className="mt-1 text-xs text-muted-foreground/80">{m.note}</p>
            </div>
          ))}
        </div>
      </motion.div>
    </section>

    {/* Workflow capabilities */}
    <section className="border-t border-border bg-surface-subtle">
      <div className="container mx-auto max-w-6xl px-4 py-16 sm:px-6 md:py-20">
        <div className="mb-10 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="section-eyebrow">Workflow</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Built for repeatable policy review
            </h2>
          </div>
          <p className="max-w-sm text-sm text-muted-foreground">
            From initial drafting to comparative impact checks and risk screening.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {workflows.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="group flex flex-col justify-between rounded-lg border border-border bg-card p-6 transition-colors duration-150 hover:border-foreground/30 hover:bg-surface"
            >
              <div>
                <div className="mb-4 flex h-9 w-9 items-center justify-center rounded-md border border-border bg-secondary text-foreground">
                  <item.icon className="h-4 w-4" />
                </div>
                <h3 className="text-base font-semibold text-foreground">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {item.description}
                </p>
              </div>
              <span className="mt-6 inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                {item.action}
                <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
              </span>
            </Link>
          ))}
        </div>

        <div className="mt-8 flex items-start gap-3 rounded-lg border border-border bg-card px-5 py-4">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <p className="text-xs leading-relaxed text-muted-foreground">
            <span className="font-semibold text-foreground">Scope notice:</span> PolicyAgentX is calibrated for Indian national and state policy proposals. Automated outputs include conflict and protest-risk screening to flag sensitive language early.
          </p>
        </div>
      </div>
    </section>
  </div>
);

export default HomePage;
