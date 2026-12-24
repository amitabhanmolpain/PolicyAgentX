import { Link, useLocation } from "react-router-dom";
import { motion } from "framer-motion";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";

const navItems = [
  { path: "/", label: "Overview" },
  { path: "/simulate-policy", label: "Simulate" },
  { path: "/compare", label: "Compare" },
  { path: "/history", label: "History" },
];

const Header = () => {
  const location = useLocation();
  const { theme, toggleTheme } = useTheme();

  return (
    <header className="fixed top-0 left-0 right-0 z-50 h-14 border-b border-border bg-card/85 backdrop-blur-md">
      <div className="container mx-auto flex h-full items-center justify-between gap-4 px-4 sm:px-6">
        <Link
          to="/"
          className="flex items-center gap-2.5 text-sm font-semibold tracking-tight text-foreground hover:opacity-85 transition-opacity shrink-0"
        >
          <span
            aria-hidden="true"
            className="flex h-6 w-6 items-center justify-center rounded border border-border bg-card"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <rect x="1.5" y="7" width="3" height="5.5" rx="0.75" fill="currentColor" opacity="0.45" />
              <rect x="5.5" y="3.5" width="3" height="9" rx="0.75" fill="currentColor" />
              <rect x="9.5" y="1.5" width="3" height="11" rx="0.75" fill="hsl(var(--accent))" />
            </svg>
          </span>
          <span>PolicyAgentX</span>
        </Link>

        <nav className="flex items-center h-full gap-1 sm:gap-2 overflow-x-auto">
          {navItems.map((item) => {
            const isActive = location.pathname === item.path;
            return (
              <Link
                key={item.path}
                to={item.path}
                className={`relative flex h-full items-center px-2.5 sm:px-3.5 text-[13px] font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {item.label}
                {isActive && (
                  <motion.div
                    layoutId="activeNav"
                    className="absolute bottom-0 left-2 right-2 h-[2px] rounded-t-full bg-accent"
                    transition={{ type: "spring", stiffness: 500, damping: 38 }}
                  />
                )}
              </Link>
            );
          })}
        </nav>

        <button
          type="button"
          aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          onClick={toggleTheme}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary"
        >
          {theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          <span className="hidden sm:inline">{theme === "dark" ? "Light" : "Dark"}</span>
        </button>
      </div>
    </header>
  );
};

export default Header;
