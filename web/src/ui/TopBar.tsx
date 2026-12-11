import type { ReactNode } from 'react';
import { Link } from 'react-router';

/** The bar across the top of a screen, with a way back. */
export function TopBar({
  title,
  backTo,
  backLabel,
  action,
  children,
}: {
  title: string;
  backTo: string;
  backLabel: string;
  /** Goes at the end, in place of the logo. */
  action?: ReactNode;
  /** Goes under the title. */
  children?: ReactNode;
}) {
  return (
    <header className="top-bar">
      <Link to={backTo} aria-label={backLabel}>
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M15 5l-7 7 7 7" />
        </svg>
      </Link>
      <div className="title">
        <h1>{title}</h1>
        {children && <div className="under">{children}</div>}
      </div>
      {action ?? <img src="/logo.svg" alt="Lists" width={32} height={32} />}
    </header>
  );
}
