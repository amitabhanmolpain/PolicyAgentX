import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Clock, MapPin, X, Trash2, CheckCircle2, ChevronRight, FileText } from "lucide-react";
import { Link } from "react-router-dom";
import { getHistory, deletePolicy } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";

interface HistoryItem {
  _id?: string;
  id?: number;
  text?: string;
  policy_text?: string;
  region?: string;
  date?: string;
  timestamp?: string;
  economic_impact?: string;
  social_impact?: string;
  business_impact?: string;
  government_impact?: string;
  protest_risk?: string;
  risk_confidence?: string;
  explanation?: string;
  recommendation?: string;
}

const HistoryPage = () => {
  const [historyData, setHistoryData] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<HistoryItem | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const { toast } = useToast();

  const handleDeletePolicy = async (policyId: string) => {
    setDeleting(true);
    try {
      await deletePolicy(policyId);
      setHistoryData((prev) => prev.filter((item) => item._id !== policyId));
      setDeleteConfirm(null);
      if (selected?._id === policyId) {
        setSelected(null);
      }
      toast({
        title: "Policy deleted",
        description: "The simulation record has been removed.",
      });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Failed to delete policy";
      toast({
        variant: "destructive",
        title: "Delete failed",
        description: errorMessage,
      });
    } finally {
      setDeleting(false);
    }
  };

  useEffect(() => {
    const fetchHistory = async () => {
      try {
        const data = await getHistory();
        const filteredData = data.filter((item) => item.region === "India" || !item.region);
        setHistoryData(filteredData);
      } catch (error) {
        console.error("Failed to fetch history:", error);
        const errorMessage = error instanceof Error ? error.message : "Failed to load history";
        toast({
          variant: "destructive",
          title: "Error",
          description: errorMessage,
        });
        setHistoryData([]);
      } finally {
        setLoading(false);
      }
    };

    fetchHistory();
  }, [toast]);

  return (
    <div className="container mx-auto max-w-5xl px-4 py-12 sm:px-6 md:py-16">
      <div className="mb-8 flex flex-col justify-between gap-4 border-b border-border pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="section-eyebrow">Archive</p>
          <h1 className="mt-1.5 text-3xl font-semibold tracking-tight text-foreground">
            Simulation History
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Chronological log of completed policy simulations and analyzed outcomes.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {!loading && (
            <span className="status-badge-neutral metric-value">
              {historyData.length} {historyData.length === 1 ? "run" : "runs"}
            </span>
          )}
          <Link to="/simulate-policy" className="premium-button-primary py-2 px-4 text-xs">
            New simulation
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="overflow-hidden rounded-lg border border-border bg-card divide-y divide-border">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="p-5 flex items-center justify-between gap-4">
              <div className="space-y-2 flex-1">
                <div className="h-4 w-3/4 rounded bg-secondary animate-pulse" />
                <div className="h-3 w-1/3 rounded bg-secondary animate-pulse" />
              </div>
              <div className="h-6 w-20 rounded bg-secondary animate-pulse" />
            </div>
          ))}
        </div>
      ) : historyData.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card px-6 py-16 text-center">
          <FileText className="mx-auto mb-3 h-8 w-8 text-muted-foreground/60" />
          <p className="text-sm font-medium text-foreground">No simulations recorded yet</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Run a policy simulation to store and review it here.
          </p>
          <Link to="/simulate-policy" className="premium-button-secondary mt-5 text-xs">
            Open simulator
          </Link>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-border bg-card divide-y divide-border">
          {historyData.map((item, i) => (
            <div
              key={item._id || i}
              onClick={() => setSelected(item)}
              className="group flex flex-col gap-4 p-5 transition-colors hover:bg-surface cursor-pointer sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-sm font-medium text-foreground line-clamp-2 leading-snug">
                  {item.policy_text || "Policy simulation"}
                </p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  {item.region && (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5" />
                      {item.region}
                    </span>
                  )}
                  {item.timestamp && (
                    <span className="inline-flex items-center gap-1.5 metric-value">
                      <Clock className="h-3.5 w-3.5" />
                      {new Date(item.timestamp).toLocaleDateString()}{" "}
                      {new Date(item.timestamp).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <span className="status-badge-positive">
                  <CheckCircle2 className="h-3 w-3" />
                  Analyzed
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDeleteConfirm(item._id || "");
                  }}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-transparent text-muted-foreground transition-colors hover:border-destructive/30 hover:bg-danger-subtle hover:text-destructive"
                  title="Delete policy"
                  aria-label="Delete policy"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
                <ChevronRight className="h-4 w-4 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 hidden sm:block" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Detail Modal */}
      <AnimatePresence>
        {selected && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
            onClick={() => setSelected(null)}
          >
            <motion.div
              initial={{ scale: 0.98, opacity: 0, y: 8 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.98, opacity: 0, y: 8 }}
              transition={{ duration: 0.18 }}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-border bg-card shadow-xl"
            >
              <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-border bg-card px-6 py-4">
                <div>
                  <h2 className="text-lg font-semibold text-foreground">Simulation Details</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground metric-value">
                    {selected.region || "India"}
                    {selected.timestamp
                      ? ` · ${new Date(selected.timestamp).toLocaleString()}`
                      : selected.date
                        ? ` · ${selected.date}`
                        : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteConfirm(selected._id || "");
                    }}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-danger-subtle hover:text-destructive"
                    title="Delete policy"
                    aria-label="Delete policy"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelected(null)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                    aria-label="Close modal"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="space-y-5 p-6">
                {selected.policy_text && (
                  <div className="rounded-md border border-border bg-surface-subtle p-4">
                    <p className="section-eyebrow mb-1.5">Policy Prompt</p>
                    <p className="text-sm text-foreground leading-relaxed">{selected.policy_text}</p>
                  </div>
                )}

                <div className="overflow-hidden rounded-md border border-border divide-y divide-border">
                  {[
                    { label: "Economic Impact", value: selected.economic_impact },
                    { label: "Social Impact", value: selected.social_impact },
                    { label: "Business Impact", value: selected.business_impact },
                    { label: "Government Impact", value: selected.government_impact },
                    { label: "Protest Risk", value: selected.protest_risk },
                    { label: "Risk Confidence", value: selected.risk_confidence },
                  ].map(
                    (r) =>
                      r.value && (
                        <div
                          key={r.label}
                          className="grid grid-cols-1 gap-1.5 px-4 py-3 sm:grid-cols-[160px_1fr] sm:gap-4"
                        >
                          <span className="text-xs font-medium text-muted-foreground">{r.label}</span>
                          <span className="text-xs leading-relaxed text-foreground">{r.value}</span>
                        </div>
                      )
                  )}
                </div>

                {selected.explanation && (
                  <div>
                    <p className="section-eyebrow mb-1.5">Explanation</p>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      {selected.explanation}
                    </p>
                  </div>
                )}

                {selected.recommendation && (
                  <div>
                    <p className="section-eyebrow mb-1.5">Recommendation</p>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      {selected.recommendation}
                    </p>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Delete Confirmation Dialog */}
      <AnimatePresence>
        {deleteConfirm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-[101] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
            onClick={() => setDeleteConfirm(null)}
          >
            <motion.div
              initial={{ scale: 0.98, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.98, opacity: 0 }}
              transition={{ duration: 0.15 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-lg border border-border bg-card p-6 shadow-xl"
            >
              <h3 className="text-base font-semibold text-foreground">Delete simulation?</h3>
              <p className="mt-2 text-sm text-muted-foreground">
                This will permanently remove this policy record from your history.
              </p>

              <div className="mt-6 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setDeleteConfirm(null)}
                  disabled={deleting}
                  className="premium-button-secondary py-2 px-3.5 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleDeletePolicy(deleteConfirm)}
                  disabled={deleting}
                  className="inline-flex items-center justify-center rounded-md bg-destructive px-3.5 py-2 text-xs font-medium text-destructive-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  {deleting ? "Deleting..." : "Delete"}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default HistoryPage;
