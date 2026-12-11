import {
  ITEM_NAME_MAX_LENGTH,
  ITEM_NOTE_MAX_LENGTH,
  ITEM_QUANTITY_MAX_LENGTH,
  validateItemName,
  validateItemNote,
  validateItemQuantity,
} from '@lists/shared';
import { useState } from 'react';
import { whenText } from './arrange';
import type { Item, ItemChanges } from './items';

const SOMEONE_GONE = 'a former member';

const TEXTS = [
  { field: 'name', check: validateItemName, max: ITEM_NAME_MAX_LENGTH },
  { field: 'quantity', check: validateItemQuantity, max: ITEM_QUANTITY_MAX_LENGTH },
  { field: 'note', check: validateItemNote, max: ITEM_NOTE_MAX_LENGTH },
] as const;

type TextField = (typeof TEXTS)[number]['field'];

interface ItemDetailProps {
  item: Item;
  /** Gives back whether it was saved. */
  onSave: (changes: ItemChanges) => Promise<boolean>;
  /** What went wrong the last time it was saved. */
  problem: string | undefined;
  onDelete: () => void;
  onClose: () => void;
}

/** Everything about one item (design/5-item-detail.png). */
export function ItemDetail({ item, onSave, problem, onDelete, onClose }: ItemDetailProps) {
  // As it was when it was opened, to tell what this person changed from what others did meanwhile.
  const [before] = useState(() => ({
    name: item.name?.value ?? '',
    quantity: item.quantity?.value ?? '',
    note: item.note?.value ?? '',
    starred: item.starred?.value ?? false,
  }));
  const [draft, setDraft] = useState(before);
  const [bad, setBad] = useState<{ field: TextField; text: string }>();
  const [saving, setSaving] = useState<'no' | 'now' | 'failed'>('no');
  const alert = bad?.text ?? (saving === 'failed' ? problem : undefined);

  const save = async () => {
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
    if (Object.keys(changes).length === 0) {
      onClose();
      return;
    }
    setSaving('now');
    if (await onSave(changes)) onClose();
    else setSaving('failed');
  };

  const textProps = (field: TextField) => ({
    id: `item-${field}`,
    value: draft[field],
    readOnly: saving === 'now',
    'aria-invalid': bad?.field === field,
    'aria-describedby': 'item-problem',
    onChange: (event: { target: { value: string } }) => {
      setDraft({ ...draft, [field]: event.target.value });
    },
  });

  return (
    <form
      className="item-detail"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (saving !== 'now') void save();
      }}
    >
      <header>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <h1>Item</h1>
        <button type="submit" className="done" disabled={saving === 'now'}>
          Done
        </button>
      </header>
      <main aria-busy={saving === 'now'}>
        {alert && (
          <p id="item-problem" role="alert" className="problem">
            {alert}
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
