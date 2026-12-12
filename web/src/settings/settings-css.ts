/** Styles for the settings screen (design/8-settings.png). */
export const settingsCss = `
.settings {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
}
.settings main {
  box-sizing: border-box;
  width: 100%;
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 8px 16px calc(32px + env(safe-area-inset-bottom));
}
.settings h2 {
  margin: 12px 4px 8px;
  font-size: var(--font-size-footnote);
  font-weight: 600;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  color: var(--color-text-secondary);
}
.settings .card {
  margin: 0;
  padding: 14px;
  border-radius: var(--radius-large);
  background: var(--color-surface);
}
.settings .profile {
  display: flex;
  align-items: flex-end;
  gap: 12px;
}
.settings .avatar {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: var(--color-accent);
  color: var(--color-on-accent);
  font-weight: 600;
}
.settings .field {
  flex: 1;
  min-width: 0;
}
.settings label {
  display: block;
  margin-bottom: 6px;
  font-size: var(--font-size-footnote);
  font-weight: 600;
}
.settings input {
  box-sizing: border-box;
  width: 100%;
  min-height: 44px;
  padding: 0 12px;
  border: 1px solid var(--color-control);
  border-radius: var(--radius-medium);
  background: var(--color-surface-muted);
  color: var(--color-text);
  font: inherit;
}
.settings input[aria-invalid='true'] {
  border-color: var(--color-danger);
}
.settings .note {
  margin: 8px 4px 0;
  font-size: var(--font-size-footnote);
  color: var(--color-text-secondary);
}
.settings .note:empty {
  margin: 0;
}
.settings .note.problem {
  color: var(--color-danger);
}
.settings dl.card {
  padding-block: 0;
}
.settings dl > div {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 12px;
  padding: 14px 0;
}
.settings dl > div + div {
  border-top: 1px solid var(--color-border);
}
.settings dd {
  display: flex;
  align-items: center;
  gap: 16px;
  margin: 0;
  color: var(--color-text-secondary);
}
.settings dd.why {
  width: 100%;
  font-size: var(--font-size-footnote);
}
.settings dd.problem {
  color: var(--color-danger);
}
.settings .actions {
  margin-top: auto;
  padding-top: 24px;
}
.settings .actions .note {
  margin-block: 0;
}
.settings button {
  width: 100%;
  min-height: 50px;
  border: 1px solid var(--color-control);
  border-radius: var(--radius-medium);
  background: var(--color-surface);
  color: var(--color-text);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.settings dd button {
  width: auto;
  min-height: 44px;
  margin-block: -12px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-accent);
}
.settings .actions {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.settings .actions > .danger {
  border-color: var(--color-danger);
  color: var(--color-danger);
}
.settings .confirm h2 {
  margin: 0;
  font-size: var(--font-size-body);
  letter-spacing: normal;
  text-transform: none;
  color: var(--color-text);
}
.settings button:disabled {
  opacity: 0.6;
  cursor: default;
}
`;
