import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  variant?: "default" | "blocked";
}

interface ChatMessageListProps {
  messages: Message[];
  loading?: boolean;
}

const ChatMessageList: React.FC<ChatMessageListProps> = ({ messages, loading }) => {
  return (
    <div className="flex flex-col gap-4 py-2">
      <AnimatePresence initial={false}>
        {messages.map((message) => {
          const isUser = message.role === "user";
          const isBlocked = !isUser && message.variant === "blocked";
          return (
            <motion.div
              key={message.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18 }}
              className={cn("flex w-full", isUser ? "justify-end" : "justify-start")}
            >
              <div
                className={cn(
                  "flex items-start gap-3 max-w-[88%] md:max-w-[78%]",
                  isUser ? "flex-row-reverse" : "flex-row"
                )}
              >
                <div
                  className={cn(
                    "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded border text-[11px] font-mono font-medium",
                    isUser
                      ? "border-primary bg-primary text-primary-foreground"
                      : isBlocked
                        ? "border-warning/40 bg-warning-subtle text-warning"
                        : "border-border bg-secondary text-muted-foreground"
                  )}
                >
                  {isUser ? "U" : isBlocked ? <ShieldAlert className="h-3.5 w-3.5" /> : "PX"}
                </div>

                <div
                  className={cn(
                    "rounded-lg border px-4 py-2.5 text-sm leading-relaxed shadow-sm",
                    isUser
                      ? "border-accent/25 bg-info-subtle text-foreground"
                      : isBlocked
                        ? "border-warning/40 bg-warning-subtle text-foreground"
                        : "border-border bg-card text-foreground"
                  )}
                >
                  {isBlocked && (
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-warning">
                      Policy input required
                    </p>
                  )}
                  <p className="whitespace-pre-wrap">{message.content}</p>
                </div>
              </div>
            </motion.div>
          );
        })}

        {loading && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex items-start gap-3"
          >
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded border border-border bg-secondary text-[11px] font-mono font-medium text-muted-foreground">
              PX
            </div>
            <div className="rounded-lg border border-border bg-card px-4 py-3">
              <div className="flex items-center gap-1.5">
                {[0, 1, 2].map((i) => (
                  <motion.span
                    key={i}
                    animate={{ opacity: [0.25, 1, 0.25] }}
                    transition={{ duration: 1, repeat: Infinity, delay: i * 0.18 }}
                    className="h-1.5 w-1.5 rounded-full bg-muted-foreground"
                  />
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default ChatMessageList;
