import { Link } from "react-router-dom";

const Footer = () => (
  <footer className="mt-auto border-t border-border bg-background">
    <div className="container mx-auto flex flex-col items-center justify-between gap-3 px-4 py-6 text-xs text-muted-foreground sm:flex-row sm:px-6">
      <div className="flex items-center gap-3">
        <span className="font-semibold text-foreground">PolicyAgentX</span>
        <span className="text-border">|</span>
        <span>Policy simulation &amp; impact analysis for India</span>
      </div>
      <div className="flex items-center gap-5">
        <Link to="/simulate-policy" className="hover:text-foreground transition-colors">
          Simulate
        </Link>
        <Link to="/compare" className="hover:text-foreground transition-colors">
          Compare
        </Link>
        <Link to="/history" className="hover:text-foreground transition-colors">
          History
        </Link>
        <span className="text-muted-foreground/70">&copy; {new Date().getFullYear()}</span>
      </div>
    </div>
  </footer>
);

export default Footer;
