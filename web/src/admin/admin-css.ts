/** Styles for the admin panel. There is no mockup: it follows Settings' cards. */
export const adminCss = `
.admin main {
  padding: 8px 16px calc(32px + env(safe-area-inset-bottom));
}
.admin .people {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.admin .person {
  padding: 14px;
  border-radius: var(--radius-large);
  background: var(--color-surface);
}
.admin .person h2 {
  margin: 0 0 2px;
  font-size: var(--font-size-body);
  overflow-wrap: anywhere;
}
.admin .person p {
  margin: 2px 0 0;
  color: var(--color-text-secondary);
  font-size: var(--font-size-footnote);
  overflow-wrap: anywhere;
}
.admin .flags {
  margin: 6px 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.admin .flags li {
  padding: 4px 10px;
  border-left: 3px solid var(--color-danger);
  border-radius: var(--radius-medium);
  background: var(--color-surface-muted);
  font-size: var(--font-size-footnote);
}
.admin .person .email {
  color: var(--color-text);
}
`;
