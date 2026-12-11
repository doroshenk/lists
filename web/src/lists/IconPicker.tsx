import { LIST_ICONS } from './icons';

/** Chooses a list's icon. */
export function IconPicker({ icon, onPick }: { icon: string; onPick: (icon: string) => void }) {
  return (
    <fieldset className="icon-picker">
      <legend>Icon</legend>
      {LIST_ICONS.map((choice) => (
        <label key={choice.icon}>
          <input
            type="radio"
            name="icon"
            aria-label={choice.label}
            checked={choice.icon === icon}
            onChange={() => {
              onPick(choice.icon);
            }}
          />
          <span aria-hidden="true">{choice.icon}</span>
        </label>
      ))}
    </fieldset>
  );
}
