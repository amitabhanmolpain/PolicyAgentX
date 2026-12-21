import { useLocation, Link } from "react-router-dom";
import { useEffect } from "react";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <div className="flex min-h-[calc(100vh-10rem)] items-center justify-center px-4">
      <div className="max-w-md text-center">
        <p className="metric-value text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          Error 404
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground">
          Page not found
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The route <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs">{location.pathname}</code> does not exist.
        </p>
        <Link to="/" className="premium-button-primary mt-6 text-xs">
          Back to Overview
        </Link>
      </div>
    </div>
  );
};

export default NotFound;
