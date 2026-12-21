import { motion } from "framer-motion";
import { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface GlowCardProps {
  children: ReactNode;
  className?: string;
  glowColor?: "blue" | "violet" | "cyan" | "green" | "red";
  delay?: number;
  hoverable?: boolean;
}

const GlowCard = ({ children, className, delay = 0, hoverable = true }: GlowCardProps) => (
  <motion.div
    initial={{ opacity: 0, y: 8 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.25, delay, ease: "easeOut" }}
    className={cn(
      "rounded-lg border border-border bg-card p-6 transition-colors duration-150",
      hoverable && "hover:border-foreground/25 hover:bg-surface",
      className
    )}
  >
    {children}
  </motion.div>
);

export default GlowCard;
