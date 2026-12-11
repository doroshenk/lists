/** Styles for the screens before the app itself: sign-in and first run (design/1 and 2). */
export const entryCss = `
body {
  background: var(--color-surface);
}
.entry main {
  box-sizing: border-box;
  min-height: 100dvh;
  padding: 24px 24px calc(40px + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: 12px;
}
.entry .welcome {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
}
.entry .welcome h1 {
  margin: 20px 0 8px;
}
.entry .welcome p {
  margin: 0;
  max-width: 270px;
  line-height: 24px;
  color: var(--color-text-secondary);
  overflow-wrap: anywhere;
}
.entry form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.entry label {
  font-size: var(--font-size-callout);
  font-weight: 600;
}
.entry input,
.entry button {
  box-sizing: border-box;
  width: 100%;
  min-height: 52px;
  border-radius: var(--radius-medium);
  font: inherit;
}
.entry input {
  padding: 0 14px;
  border: 1px solid var(--color-control);
  background: var(--color-surface-muted);
  color: var(--color-text);
}
.entry input::placeholder {
  color: var(--color-text-muted);
}
.entry input[aria-invalid='true'] {
  border-color: var(--color-danger);
}
.entry button {
  border: 1px solid var(--color-control);
  background: var(--color-surface);
  color: var(--color-text);
  font-weight: 600;
  cursor: pointer;
}
.entry button.primary {
  border-color: var(--color-accent);
  background: var(--color-accent);
  color: var(--color-on-accent);
}
.entry button.link {
  min-height: 44px;
  border: 0;
  background: none;
  color: var(--color-accent);
  font-size: var(--font-size-callout);
}
.entry button:disabled {
  opacity: 0.6;
  cursor: default;
}
.entry .or {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: var(--font-size-footnote);
  color: var(--color-text-secondary);
}
.entry .or::before,
.entry .or::after {
  content: '';
  flex: 1;
  border-top: 1px solid var(--color-border);
}
.entry .hint,
.entry .problem {
  margin: 0;
  text-align: center;
  font-size: var(--font-size-footnote);
  color: var(--color-text-secondary);
}
.entry .problem {
  font-size: var(--font-size-callout);
  color: var(--color-danger);
}
.entry main.step {
  justify-content: flex-start;
  padding-top: calc(48px + env(safe-area-inset-top));
}
.entry .step h1 {
  font-size: 28px;
  line-height: 34px;
}
.entry .step-label {
  margin: 0 0 4px;
  font-size: var(--font-size-footnote);
  font-weight: 600;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  color: var(--color-text-secondary);
}
.entry .intro {
  margin: 0 0 12px;
  line-height: 22px;
  color: var(--color-text-secondary);
}
.entry .step form {
  flex: 1;
}
.entry .step .hint {
  text-align: left;
}
.entry .step .last {
  margin-top: auto;
}
.entry .avatar-card {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-bottom: 12px;
  padding: 16px;
  border-radius: var(--radius-large);
  background: var(--color-background);
}
.entry .avatar-card p {
  margin: 0;
  font-size: var(--font-size-callout);
  line-height: 20px;
  color: var(--color-text-secondary);
}
.entry .avatar {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: var(--color-accent);
  color: var(--color-on-accent);
  font-size: var(--font-size-large);
  font-weight: 600;
}
.entry .choice {
  display: flex;
  padding: 4px;
  border-radius: var(--radius-large);
  background: var(--color-background);
}
.entry .choice button {
  min-height: 44px;
  border-color: transparent;
  background: none;
  color: var(--color-text-secondary);
  font-size: var(--font-size-callout);
}
.entry .choice button[aria-pressed='true'] {
  background: var(--color-surface);
  color: var(--color-text);
}
.entry ol {
  margin: 8px 0 24px;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.entry li {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-large);
  line-height: 22px;
}
.entry li .number {
  flex: none;
  width: 32px;
  line-height: 32px;
  border-radius: 50%;
  background: var(--color-accent);
  color: var(--color-on-accent);
  text-align: center;
  font-weight: 600;
}
.entry li .what {
  flex: 1;
}
.entry li svg {
  flex: none;
  color: var(--color-accent);
}
`;
