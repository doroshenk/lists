/** Styles for an invite (design/7-accept-invite.png), on top of entryCss. */
export const invitesCss = `
.entry.invite .icon {
  width: 88px;
  line-height: 88px;
  margin-bottom: 20px;
  border-radius: 24px;
  background: var(--color-icon-background);
  font-size: 44px;
}
.entry.invite .welcome h1 {
  margin: 4px 0 12px;
  font-size: 34px;
  overflow-wrap: anywhere;
}
.entry.invite .about {
  display: flex;
  align-items: center;
  gap: 12px;
}
.entry.invite a.primary {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 52px;
  border-radius: var(--radius-medium);
  background: var(--color-accent);
  color: var(--color-on-accent);
  font-weight: 600;
  text-decoration: none;
}
`;
