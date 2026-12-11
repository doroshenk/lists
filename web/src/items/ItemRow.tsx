import { Link } from 'react-router';
import { PhotoButton } from '../photos/Photo';
import type { PhotoLinks } from '../photos/use-photo-links';
import { age } from './arrange';
import { photoOf, type Item, type ItemChanges } from './items';

/** Goes with a link to an item, so that closing the item can go back to the list. */
export const FROM_LIST = { fromList: true };

const SOMEONE_GONE = 'a former member';

interface ItemRowProps {
  item: Item;
  onChange: (changes: ItemChanges) => void;
  onDelete: () => void;
  /** The address of the screen with everything about it. */
  detailPath: string;
  links: PhotoLinks;
}

/** An item. The row scrolls sideways, so swiping it left uncovers Delete. */
export function ItemRow({ item, onChange, onDelete, detailPath, links }: ItemRowProps) {
  const name = item.name?.value ?? '';
  const checked = item.checked?.value ?? false;
  const photo = photoOf(item);
  const starred = item.starred?.value ?? false;

  return (
    <li className="item">
      <div className="face">
        <label className="check">
          <input
            type="checkbox"
            aria-label={name}
            checked={checked}
            onChange={() => {
              // Only Android phones can. The types say every browser does.
              if (!checked && 'vibrate' in navigator) navigator.vibrate(10);
              onChange({ checked: !checked });
            }}
          />
          <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="11" />
            <path d="M7.5 12.5l3 3 6-6.5" />
          </svg>
        </label>
        <Link to={detailPath} state={FROM_LIST} className="about">
          <p className="name">{name}</p>
          <p className="details">{checked ? checkedText(item) : detailsText(item)}</p>
        </Link>
        {photo !== null && <PhotoButton photo={photo} links={links} itemName={name} />}
        {!checked && (
          <button
            type="button"
            className="star"
            aria-label={`Star ${name}`}
            aria-pressed={starred}
            onClick={() => {
              onChange({ starred: !starred });
            }}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 2.8l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9z" />
            </svg>
          </button>
        )}
      </div>
      <button type="button" className="delete" aria-label={`Delete ${name}`} onClick={onDelete}>
        Delete
      </button>
    </li>
  );
}

const detailsText = ({ quantity, note, addedByName, created, unsynced }: Item): string =>
  [
    quantity?.value,
    note?.value,
    `Added by ${unsynced ? 'you' : (addedByName ?? SOMEONE_GONE)}`,
    unsynced ? 'not synced yet' : age(created.at, Date.now()),
  ]
    .filter((part) => part)
    .join(' · ');

const checkedText = ({ checkedByName }: Item): string =>
  `Checked by ${checkedByName ?? SOMEONE_GONE}`;
