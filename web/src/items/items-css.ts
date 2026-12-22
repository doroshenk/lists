/** Styles for a list (design/4-list-view.png). */
export const itemsCss = `
.list-view {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
}
.list-view .top-bar {
  position: sticky;
  top: 0;
  z-index: 1;
}
.list-view main {
  box-sizing: border-box;
  width: 100%;
  flex: 1;
  padding: 0 0 24px;
}
.list-view h2 {
  margin: 0;
  padding: 20px 16px 8px;
  font-size: var(--font-size-footnote);
  font-weight: 600;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  color: var(--color-text-secondary);
}
.list-view ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.list-view .item {
  display: flex;
  overflow-x: auto;
  overflow-y: hidden;
  scroll-snap-type: x mandatory;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}
.list-view .item::-webkit-scrollbar {
  display: none;
}
.list-view .face {
  box-sizing: border-box;
  flex: none;
  width: 100%;
  min-height: 57px;
  display: flex;
  align-items: center;
  scroll-snap-align: start;
}
.list-view .checked .item {
  background: var(--color-surface-muted);
}
.list-view .check {
  position: relative;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 52px;
}
.list-view .check input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
.list-view .check svg {
  fill: none;
  stroke: var(--color-control);
  stroke-width: 2;
}
.list-view .check path {
  display: none;
}
.list-view .check :checked + svg {
  fill: var(--color-accent);
  stroke: var(--color-accent);
}
.list-view .check :checked + svg path {
  display: block;
  fill: none;
  stroke: var(--color-on-accent);
  stroke-linecap: round;
  stroke-linejoin: round;
}
.list-view .check :focus-visible + svg {
  outline: 2px solid var(--color-accent);
  outline-offset: 2px;
  border-radius: 50%;
}
.list-view .about {
  flex: 1;
  min-width: 0;
  padding: 8px 12px 8px 0;
}
.list-view .about {
  color: inherit;
  text-decoration: none;
}
.list-view .about p {
  margin: 0;
}
.list-view .name {
  overflow-wrap: anywhere;
}
.list-view section[aria-labelledby='starred'] .name {
  font-weight: 600;
}
.list-view .checked .name {
  text-decoration: line-through;
  color: var(--color-text-secondary);
}
.list-view .details {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: var(--font-size-footnote);
  overflow-wrap: anywhere;
  color: var(--color-text-secondary);
}
.list-view .photo {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  padding: 4px;
  border: 0;
  background: none;
  color: var(--color-text-secondary);
  cursor: pointer;
}
.list-view .photo > * {
  box-sizing: border-box;
  width: 40px;
  height: 40px;
  border-radius: var(--radius-small);
  background: var(--color-icon-background);
  object-fit: cover;
}
.list-view .photo svg {
  padding: 11px;
}
.photo-viewer {
  box-sizing: border-box;
  width: 100%;
  max-width: none;
  height: 100%;
  max-height: none;
  padding: 0;
  border: 0;
  background: #000;
  color: #fff;
}
.photo-viewer[open] {
  display: flex;
  align-items: center;
  justify-content: center;
}
.photo-viewer img {
  max-width: 100%;
  max-height: 100%;
}
.photo-viewer button {
  position: absolute;
  top: calc(8px + env(safe-area-inset-top));
  right: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: rgb(0 0 0 / 60%);
  color: #fff;
  cursor: pointer;
}
.list-view .star {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 52px;
  margin-right: 4px;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
}
.list-view .star svg {
  fill: none;
  stroke: var(--color-control);
  stroke-width: 2;
  stroke-linejoin: round;
}
.list-view .star[aria-pressed='true'] svg {
  fill: var(--color-accent);
  stroke: var(--color-accent);
}
/* A list's theme colors its name, its Starred and Items headings, and filled stars. */
.list-view[data-list-theme] .top-bar h1,
.list-view[data-list-theme] section:not(.checked) > h2 {
  color: var(--color-list-ink);
}
.list-view[data-list-theme] .star[aria-pressed='true'] svg {
  fill: var(--color-list-ink);
  stroke: var(--color-list-ink);
}
.list-view .delete {
  flex: none;
  width: 88px;
  border: 0;
  scroll-snap-align: end;
  background: var(--color-danger);
  color: var(--color-on-danger);
  font: inherit;
  font-size: var(--font-size-callout);
  font-weight: 600;
  cursor: pointer;
}
.list-view .checked-bar {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 4px 4px;
}
.list-view .checked-bar button {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 12px;
  border: 0;
  background: none;
  color: var(--color-text-secondary);
  font: inherit;
  font-size: var(--font-size-callout);
  font-weight: 600;
  cursor: pointer;
}
.list-view .checked-bar .clear {
  color: var(--color-accent);
}
.list-view .message {
  margin: 32px 16px;
  text-align: center;
  color: var(--color-text-secondary);
}
.list-view .message button {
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
.add-item {
  position: sticky;
  bottom: 0;
  z-index: 1;
  padding: 12px max(16px, calc(50% - 224px)) calc(16px + env(safe-area-inset-bottom));
  border-top: 1px solid var(--color-border);
  background: var(--color-surface);
}
.add-item .problem,
.add-item .hint {
  margin: 0 0 8px;
  font-size: var(--font-size-footnote);
  color: var(--color-text-secondary);
}
.add-item .hint:empty {
  margin: 0;
}
.add-item .problem {
  color: var(--color-danger);
}
.add-item .box {
  display: flex;
  gap: 8px;
}
.add-item input {
  box-sizing: border-box;
  flex: 1;
  min-width: 0;
  min-height: 48px;
  padding: 0 14px;
  border: 1px solid var(--color-control);
  border-radius: var(--radius-medium);
  background: var(--color-surface-muted);
  color: var(--color-text);
  font: inherit;
}
.add-item input::placeholder {
  color: var(--color-text-muted);
}
.add-item button {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-medium);
  background: var(--color-accent);
  color: var(--color-on-accent);
  cursor: pointer;
}
.item-detail {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  background: var(--color-surface);
}
.item-detail header {
  position: sticky;
  top: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: calc(8px + env(safe-area-inset-top)) max(4px, calc(50% - 236px)) 8px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}
.item-detail h1 {
  font-size: var(--font-size-body);
}
.item-detail header button {
  min-width: 88px;
  min-height: 48px;
  padding: 0 12px;
  border: 0;
  background: none;
  color: var(--color-accent);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.item-detail header .done:disabled {
  color: var(--color-text-muted);
}
.item-detail header .done {
  font-weight: 600;
  text-align: right;
}
.item-detail main {
  box-sizing: border-box;
  width: 100%;
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 16px 20px calc(32px + env(safe-area-inset-bottom));
}
.item-detail label {
  margin-bottom: 6px;
  font-size: 14px;
  font-weight: 600;
}
.item-detail input,
.item-detail textarea {
  box-sizing: border-box;
  width: 100%;
  min-height: 48px;
  margin-bottom: 16px;
  padding: 12px 14px;
  border: 1px solid var(--color-control);
  border-radius: var(--radius-medium);
  background: var(--color-surface-muted);
  color: var(--color-text);
  font: inherit;
  resize: vertical;
}
.item-detail [aria-invalid='true'] {
  border-color: var(--color-danger);
}
.item-detail .row {
  display: flex;
  gap: 12px;
}
.item-detail .row input {
  flex: 1;
  min-width: 0;
}
.item-detail .star,
.item-detail .remove {
  flex: none;
  min-height: 48px;
  border: 1px solid var(--color-control);
  border-radius: var(--radius-medium);
  background: var(--color-surface);
  color: var(--color-accent);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.item-detail .star {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 48px;
  padding: 0 16px;
}
.item-detail .star svg {
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linejoin: round;
}
.item-detail .star[aria-pressed='true'] svg {
  fill: currentColor;
}
.item-detail[data-list-theme] .star[aria-pressed='true'] svg {
  fill: var(--color-list-ink);
  stroke: var(--color-list-ink);
}
.item-detail .photo-field {
  margin-bottom: 16px;
}
.item-detail .photo-field .label {
  margin: 0 0 6px;
  font-size: 14px;
  font-weight: 600;
}
.item-detail .photo {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 140px;
  margin-bottom: 6px;
  padding: 0;
  overflow: hidden;
  border: 0;
  border-radius: var(--radius-medium);
  background: var(--color-icon-background);
  color: var(--color-text-secondary);
  cursor: pointer;
}
.item-detail .photo img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.item-detail .photo-field .row {
  gap: 8px;
}
.item-detail .photo-field .row > * {
  box-sizing: border-box;
  flex: 1;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  margin: 0;
  border: 1px solid var(--color-control);
  border-radius: var(--radius-medium);
  background: var(--color-surface);
  color: var(--color-accent);
  font: inherit;
  font-size: var(--font-size-callout);
  font-weight: 600;
  cursor: pointer;
}
.item-detail .choose input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  min-height: 0;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
.item-detail .choose:focus-within {
  outline: 2px solid var(--color-accent);
  outline-offset: 2px;
}
.item-detail .preparing {
  margin: 0;
  color: var(--color-text-secondary);
}
.item-detail .history {
  margin: 0 0 4px;
  font-size: 14px;
  color: var(--color-text-secondary);
}
.item-detail .problem {
  margin: 0 0 12px;
  font-size: var(--font-size-callout);
  color: var(--color-danger);
}
.item-detail .remove {
  margin-top: auto;
  border-color: var(--color-danger);
  color: var(--color-danger);
}
`;
