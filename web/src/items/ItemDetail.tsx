import {
  ITEM_NAME_MAX_LENGTH,
  ITEM_NOTE_MAX_LENGTH,
  ITEM_QUANTITY_MAX_LENGTH,
  validateItemName,
  validateItemNote,
  validateItemQuantity,
  type ListTheme,
} from '@lists/shared';
import { useState } from 'react';
import { PhotoField } from '../photos/PhotoField';
import type { PhotoLinks } from '../photos/use-photo-links';
import { themeAttribute } from '../theme/list-themes';
import { whenText } from './arrange';
import { photoOf, type Item, type ItemChanges } from './items';

const SOMEONE_GONE = 'a former member';

const TEXTS = [
  { field: 'name', check: validateItemName, max: ITEM_NAME_MAX_LENGTH },
  { field: 'quantity', check: validateItemQuantity, max: ITEM_QUANTITY_MAX_LENGTH },
  { field: 'note', check: validateItemNote, max: ITEM_NOTE_MAX_LENGTH },
] as const;

type TextField = (typeof TEXTS)[number]['field'];

interface ItemDetailProps {
  item: Item;
  /** The list's, for the color of the star. */
  theme?: ListTheme | null;
  links: PhotoLinks;
  /** Called only if something changed. A photo of null takes off the one there was. */
  onSave: (changes: ItemChanges, photo?: Blob | null) => void;
  onDelete: () => void;
  onClose: () => void;
}

/** Everything about one item (design/5-item-detail.png). */
export function ItemDetail({ item, theme, links, onSave, onDelete, onClose }: ItemDetailProps) {
  // As it was when it was opened, to tell what this person changed from what others did meanwhile.
  const [before] = useState(() => ({
    name: item.name?.value ?? '',
    quantity: item.quantity?.value ?? '',
    note: item.note?.value ?? '',
    starred: item.starred?.value ?? false,
  }));
  const [draft, setDraft] = useState(before);
  /** The photo they have chosen, null to take off the one there was, or undefined for neither. */
  const [photo, setPhoto] = useState<Blob | null>();
  const [preparing, setPreparing] = useState(false);
  const [photoProblem, setPhotoProblem] = useState<string>();
  const [bad, setBad] = useState<{ field: TextField; text: string }>();

  const save = () => {
    const changes: ItemChanges = {};
    for (const { field, check, max } of TEXTS) {
      const result = check(draft[field]);
      if (!result.ok) {
        const text =
          result.error === 'required' ? 'Enter a name.' : `Use ${String(max)} characters or fewer.`;
        setBad({ field, text });
        return;
      }
      if (result.name !== before[field]) changes[field] = result.name;
    }
    if (draft.starred !== before.starred) changes.starred = draft.starred;
    setBad(undefined);
    if (Object.keys(changes).length === 0 && photo === undefined) onClose();
    else onSave(changes, photo);
  };

  const textProps = (field: TextField) => ({
    id: `item-${field}`,
    value: draft[field],
    'aria-invalid': bad?.field === field,
    'aria-describedby': 'item-problem',
    onChange: (event: { target: { value: string } }) => {
      setDraft({ ...draft, [field]: event.target.value });
    },
  });

  return (
    <form
      className="item-detail"
      {...themeAttribute(theme)}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <header>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <h1>Item</h1>
        <button type="submit" className="done" disabled={preparing}>
          Done
        </button>
      </header>
      <main aria-busy={false}>
        {bad && (
          <p id="item-problem" role="alert" className="problem">
            {bad.text}
          </p>
        )}
        <label htmlFor="item-name">Name</label>
        <input {...textProps('name')} autoComplete="off" enterKeyHint="done" />
        <label htmlFor="item-quantity">Quantity</label>
        <div className="row">
          <input {...textProps('quantity')} autoComplete="off" enterKeyHint="done" />
          <button
            type="button"
            className="star"
            aria-pressed={draft.starred}
            onClick={() => {
              setDraft({ ...draft, starred: !draft.starred });
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 2.8l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9z" />
            </svg>
            Star
          </button>
        </div>
        <label htmlFor="item-note">Note</label>
        <textarea {...textProps('note')} rows={3} />
        <PhotoField
          photo={photo === undefined ? photoOf(item) : photo}
          links={links}
          itemName={before.name}
          preparing={preparing}
          onPreparing={setPreparing}
          onChange={(chosen) => {
            // Taking off a photo that was only just chosen leaves it as it was.
            setPhoto(chosen === null && photoOf(item) === null ? undefined : chosen);
          }}
          onProblem={setPhotoProblem}
        />
        {photoProblem !== undefined && (
          <p role="alert" className="problem">
            {photoProblem}
          </p>
        )}
        <p className="history">
          Added by {item.addedByName ?? SOMEONE_GONE} · {whenText(item.created.at)}
        </p>
        <p className="history">
          {item.checked?.value
            ? `Checked by ${item.checkedByName ?? SOMEONE_GONE} · ${whenText(item.checked.stamp.at)}`
            : 'Not checked off yet'}
        </p>
        <button type="button" className="remove" onClick={onDelete}>
          Delete item
        </button>
      </main>
    </form>
  );
}
