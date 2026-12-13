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
.admin main h2 {
  margin: 24px 4px 8px;
  font-size: var(--font-size-footnote);
  font-weight: 600;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  color: var(--color-text-secondary);
}
.admin .person a {
  display: inline-block;
  margin-top: 8px;
  min-height: 24px;
}
.admin .log {
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--font-size-footnote);
}
.admin .log li {
  padding: 6px 4px;
  border-bottom: 1px solid var(--color-border);
  overflow-wrap: anywhere;
}
.admin .photos {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
}
.admin .photos img {
  display: block;
  width: 100%;
  border-radius: var(--radius-medium);
}
.admin .person .blocked {
  color: var(--color-danger);
  font-weight: 600;
}
.admin .actions {
  display: flex;
  gap: 8px;
  margin-top: 10px;
}
.admin .actions button {
  flex: 1;
  min-height: 44px;
  border: 1px solid var(--color-control);
  border-radius: var(--radius-medium);
  background: var(--color-surface);
  color: var(--color-text);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.admin .actions .danger {
  border-color: var(--color-danger);
  color: var(--color-danger);
}
.confirm-email {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 16px;
  text-align: left;
  font-size: var(--font-size-footnote);
}
.confirm-email input {
  min-height: 44px;
  padding: 0 10px;
  border: 1px solid var(--color-control);
  border-radius: var(--radius-medium);
  background: var(--color-background);
  color: var(--color-text);
  font: inherit;
}
.confirm button:disabled {
  opacity: 0.5;
  cursor: default;
}
`;
