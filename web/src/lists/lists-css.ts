/** Styles for My Lists (design/3-my-lists.png), New list and list settings. */
export const listsCss = `
.my-lists {
  box-sizing: border-box;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  padding-top: calc(24px + env(safe-area-inset-top));
  padding-bottom: 0;
}
.my-lists ul {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.my-lists li a {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px;
  border-radius: var(--radius-large);
  background: var(--color-surface);
  color: inherit;
  text-decoration: none;
}
.my-lists .icon {
  flex: none;
  width: 48px;
  line-height: 48px;
  border-radius: var(--radius-medium);
  background: var(--color-icon-background);
  text-align: center;
  font-size: 24px;
}
.my-lists .about {
  flex: 1;
  min-width: 0;
}
.my-lists h2 {
  margin: 0;
  font-size: var(--font-size-body);
  font-weight: 600;
  overflow-wrap: anywhere;
}
.my-lists li p {
  margin: 2px 0 0;
  font-size: 14px;
  color: var(--color-text-secondary);
}
.my-lists .suggestion {
  margin-bottom: 16px;
  padding: 14px;
  border-radius: var(--radius-large);
  background: var(--color-icon-background);
}
.my-lists .suggestion p {
  margin: 0;
}
.my-lists .suggestion div {
  display: flex;
  align-items: center;
  gap: 20px;
}
.my-lists .suggestion a,
.my-lists .suggestion button {
  display: flex;
  align-items: center;
  min-height: 44px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-accent);
  font: inherit;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
}
.my-lists .message {
  margin: 24px 0;
  text-align: center;
  color: var(--color-text-secondary);
}
.my-lists .message button {
  min-height: 44px;
  padding: 0 20px;
  border: 1px solid var(--color-control);
  border-radius: var(--radius-medium);
  background: var(--color-surface);
  color: var(--color-text);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.my-lists .bottom,
.new-list .bottom {
  position: sticky;
  bottom: 0;
  margin-top: auto;
  padding: 16px 0 calc(32px + env(safe-area-inset-bottom));
  background: var(--color-background);
}
.my-lists .primary,
.new-list .primary {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  width: 100%;
  min-height: 52px;
  border: 0;
  border-radius: var(--radius-medium);
  background: var(--color-accent);
  color: var(--color-on-accent);
  font: inherit;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
}
.new-list .primary:disabled {
  opacity: 0.6;
  cursor: default;
}
.new-list {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
}
.new-list main,
.new-list form {
  box-sizing: border-box;
  width: 100%;
  flex: 1;
  display: flex;
  flex-direction: column;
}
.new-list main {
  padding-bottom: 0;
}
.new-list label[for],
.new-list legend {
  margin-bottom: 6px;
  padding: 0;
  font-size: var(--font-size-callout);
  font-weight: 600;
}
.new-list input:not([type='radio']) {
  box-sizing: border-box;
  width: 100%;
  min-height: 52px;
  padding: 0 14px;
  border: 1px solid var(--color-control);
  border-radius: var(--radius-medium);
  background: var(--color-surface);
  color: var(--color-text);
  font: inherit;
}
.new-list input[aria-invalid='true'] {
  border-color: var(--color-danger);
}
.new-list .problem {
  margin: 0 0 12px;
  text-align: center;
  font-size: var(--font-size-callout);
  color: var(--color-danger);
}
.list-settings form {
  margin-top: 12px;
}
.list-settings .icon-button {
  flex: none;
  width: 56px;
  min-height: 56px;
  padding: 0;
  border: 0;
  background: var(--color-icon-background);
  font-size: 28px;
}
.list-settings .field input {
  min-height: 48px;
  background: var(--color-surface);
}
.list-settings .invite {
  margin-top: 16px;
}
.list-settings .primary {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  border-color: var(--color-accent);
  background: var(--color-accent);
  color: var(--color-on-accent);
}
.list-settings .link {
  display: flex;
  align-items: flex-end;
  gap: 12px;
  margin-top: 12px;
}
.list-settings .link button {
  flex: none;
  width: auto;
  min-height: 48px;
  padding: 0 14px;
}
.list-settings .members {
  padding: 0;
  list-style: none;
}
.list-settings .members li {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 60px;
  padding: 0 14px;
}
.list-settings .members li + li {
  border-top: 1px solid var(--color-border);
}
.list-settings .members .avatar {
  width: 36px;
  height: 36px;
  font-size: 14px;
}
.list-settings .members li:nth-child(2) .avatar {
  background: var(--color-avatar-second);
}
.list-settings .members li:nth-child(3) .avatar {
  background: var(--color-avatar-third);
}
.list-settings .members li .link-icon {
  box-sizing: border-box;
  border: 2px dashed var(--color-control);
  background: none;
  color: var(--color-text-secondary);
}
.list-settings .members .about {
  flex: 1;
  min-width: 0;
  padding: 10px 0;
}
.list-settings .members p {
  margin: 0;
  overflow-wrap: anywhere;
}
.list-settings .members .detail {
  font-size: var(--font-size-footnote);
  color: var(--color-text-secondary);
}
.list-settings .members button {
  flex: none;
  width: auto;
  min-height: 44px;
  margin-right: -8px;
  padding: 0 8px;
  border: 0;
  background: none;
  color: var(--color-accent);
  font-size: var(--font-size-callout);
}
.list-settings .members button.danger {
  color: var(--color-danger);
}
.list-settings .pending-failed button {
  margin-top: 8px;
}
.list-settings .actions > .choice {
  border-style: dashed;
}
.icon-picker {
  min-width: 0;
  margin: 20px 0;
  padding: 0;
  border: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(48px, 1fr));
  gap: 8px;
}
.icon-picker legend {
  grid-column: 1 / -1;
}
.icon-picker label {
  margin: 0;
  position: relative;
  border: 2px solid transparent;
  border-radius: var(--radius-medium);
  background: var(--color-icon-background);
  text-align: center;
  font-size: 24px;
  line-height: 48px;
}
.icon-picker label:has(:checked) {
  border-color: var(--color-accent);
}
.icon-picker label:has(:focus-visible) {
  outline: 2px solid var(--color-accent);
  outline-offset: 2px;
}
.icon-picker input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
.theme-picker {
  min-width: 0;
  margin: 20px 0;
  padding: 0;
  border: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.theme-picker legend {
  width: 100%;
  margin-bottom: 6px;
}
.theme-picker label {
  position: relative;
  box-sizing: border-box;
  width: 40px;
  height: 40px;
  margin: 0;
  border: 2px solid var(--color-control);
  border-radius: 50%;
  background: var(--color-surface);
}
/* No theme: an empty circle with a line through it. */
.theme-picker label:not([data-list-theme])::after {
  content: '';
  position: absolute;
  top: 50%;
  left: 4px;
  right: 4px;
  border-top: 2px solid var(--color-control);
  transform: rotate(-45deg);
}
.theme-picker label[data-list-theme] {
  border-color: var(--color-list-ink);
  background: var(--color-list-ink);
}
.theme-picker label:has(:checked) {
  outline: 3px solid var(--color-text);
  outline-offset: 2px;
}
.theme-picker label:has(:focus-visible) {
  outline: 3px solid var(--color-accent);
  outline-offset: 2px;
}
.theme-picker input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
.my-lists [data-list-theme] .icon {
  background: var(--color-list-wash);
}
.my-lists [data-list-theme] h2 {
  color: var(--color-list-ink);
}
.list-settings .toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 0;
  font-size: var(--font-size-body);
  font-weight: 400;
  cursor: pointer;
}
.list-settings .toggle input {
  appearance: none;
  position: relative;
  flex: none;
  width: 52px;
  height: 32px;
  min-height: 0;
  margin: 0;
  padding: 0;
  border: 2px solid var(--color-control);
  border-radius: var(--radius-pill);
  background: var(--color-control);
  cursor: pointer;
}
.list-settings .toggle input::before {
  content: '';
  position: absolute;
  inset: 1px auto 1px 1px;
  width: 26px;
  border-radius: 50%;
  background: var(--color-surface);
}
.list-settings .toggle input:checked {
  border-color: var(--color-accent);
  background: var(--color-accent);
}
.list-settings .toggle input:checked::before {
  left: 21px;
}
`;
