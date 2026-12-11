/** Styles for the screens shown before sign-in (design/1-sign-in.png). */
export const signInCss = `
body {
  background: var(--color-surface);
}
.sign-in main {
  box-sizing: border-box;
  min-height: 100dvh;
  padding: 24px 24px calc(40px + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: 12px;
}
.sign-in .welcome {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
}
.sign-in .welcome h1 {
  margin: 20px 0 8px;
}
.sign-in .welcome p {
  margin: 0;
  max-width: 270px;
  line-height: 24px;
  color: var(--color-text-secondary);
  overflow-wrap: anywhere;
}
.sign-in form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.sign-in label {
  font-size: var(--font-size-callout);
  font-weight: 600;
}
.sign-in input,
.sign-in button {
  box-sizing: border-box;
  width: 100%;
  min-height: 52px;
  border-radius: var(--radius-medium);
  font: inherit;
}
.sign-in input {
  padding: 0 14px;
  border: 1px solid var(--color-control);
  background: var(--color-surface-muted);
  color: var(--color-text);
}
.sign-in input::placeholder {
  color: var(--color-text-muted);
}
.sign-in input[aria-invalid='true'] {
  border-color: var(--color-danger);
}
.sign-in button {
  border: 1px solid var(--color-control);
  background: var(--color-surface);
  color: var(--color-text);
  font-weight: 600;
  cursor: pointer;
}
.sign-in button.primary {
  border-color: var(--color-accent);
  background: var(--color-accent);
  color: var(--color-on-accent);
}
.sign-in button.link {
  min-height: 44px;
  border: 0;
  background: none;
  color: var(--color-accent);
  font-size: var(--font-size-callout);
}
.sign-in button:disabled {
  opacity: 0.6;
  cursor: default;
}
.sign-in .or {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: var(--font-size-footnote);
  color: var(--color-text-secondary);
}
.sign-in .or::before,
.sign-in .or::after {
  content: '';
  flex: 1;
  border-top: 1px solid var(--color-border);
}
.sign-in .hint,
.sign-in .problem {
  margin: 0;
  text-align: center;
  font-size: var(--font-size-footnote);
  color: var(--color-text-secondary);
}
.sign-in .problem {
  font-size: var(--font-size-callout);
  color: var(--color-danger);
}
`;
