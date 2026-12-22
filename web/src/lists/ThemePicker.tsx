import { LIST_THEMES, type ListTheme } from '@lists/shared';
import { LIST_THEME_COLORS, themeAttribute } from '../theme/list-themes';

/** Chooses a list's color, or none. */
export function ThemePicker({
  theme,
  onPick,
}: {
  theme: ListTheme | null;
  onPick: (theme: ListTheme | null) => void;
}) {
  const choices = [
    { theme: null, label: 'No theme' },
    ...LIST_THEMES.map((each) => ({ theme: each, label: LIST_THEME_COLORS[each].label })),
  ];
  return (
    <fieldset className="theme-picker">
      <legend>Theme</legend>
      {choices.map((choice) => (
        <label key={choice.label} {...themeAttribute(choice.theme)}>
          <input
            type="radio"
            name="theme"
            aria-label={choice.label}
            checked={choice.theme === theme}
            onChange={() => {
              onPick(choice.theme);
            }}
          />
        </label>
      ))}
    </fieldset>
  );
}
