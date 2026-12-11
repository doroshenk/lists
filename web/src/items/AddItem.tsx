import { ITEM_NAME_MAX_LENGTH, validateItemName } from '@lists/shared';
import { useState } from 'react';
import { findActive } from './arrange';
import type { Item, NewItem } from './items';

interface AddItemProps {
  items: Item[];
  /** What went wrong last, if anything did. */
  problem: string | undefined;
  onProblem: (problem: string | undefined) => void;
  onAdd: (item: NewItem) => void;
}

/** The bar at the bottom of a list for adding to it. */
export function AddItem({ items, problem, onProblem, onAdd }: AddItemProps) {
  const [name, setName] = useState('');
  const same = findActive(items, name);

  const add = () => {
    const result = validateItemName(name);
    if (!result.ok) {
      if (result.error === 'too-long')
        onProblem(`Use ${String(ITEM_NAME_MAX_LENGTH)} characters or fewer.`);
      return;
    }
    setName('');
    onAdd({ id: crypto.randomUUID(), name: result.name, at: Date.now() });
  };

  return (
    <form
      className="add-item"
      aria-label="New item"
      onSubmit={(event) => {
        event.preventDefault();
        add();
      }}
    >
      {problem && (
        <p role="alert" className="problem">
          {problem}
        </p>
      )}
      <p role="status" className="hint">
        {same ? `${same.name?.value ?? ''} is already on the list` : ''}
      </p>
      <div className="box">
        <input
          aria-label="Add an item"
          placeholder="Add an item"
          autoComplete="off"
          enterKeyHint="done"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        <button type="submit" aria-label="Add">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M12 4v16M4 12h16" />
          </svg>
        </button>
      </div>
    </form>
  );
}
