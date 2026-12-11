import type { ReactNode } from 'react';

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="page-header">
      <img src="/logo.svg" alt="Lists" width={44} height={44} />
      <h1>{title}</h1>
      {children}
    </header>
  );
}
