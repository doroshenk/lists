import { useState } from 'react';
import { useSync } from '../sync/sync-context';
import { PhotoButton } from './Photo';
import type { PhotoLinks } from './use-photo-links';

interface PhotoFieldProps {
  photo: string | Blob | null;
  links: PhotoLinks;
  itemName: string;
  /** Whether a photo is being got ready. */
  preparing: boolean;
  onPreparing: (preparing: boolean) => void;
  onChange: (photo: Blob | null) => void;
  onProblem: (text: string | undefined) => void;
}

/** The photo on an item's own screen, where it can be added, replaced or removed. */
export function PhotoField(props: PhotoFieldProps) {
  const { photo, links, itemName, preparing, onPreparing, onChange, onProblem } = props;
  const { photos } = useSync();
  const [replacing, setReplacing] = useState(false);

  const choose = async (file: File) => {
    onProblem(undefined);
    onPreparing(true);
    try {
      onChange(await photos.prepare(file));
      setReplacing(false);
    } catch (error) {
      onProblem(error instanceof Error ? error.message : 'This photo could not be used');
    }
    onPreparing(false);
  };
  // One to each, because some Android phones offer only the library unless the camera is asked for.
  const picker = (label: string, fromCamera: boolean) => (
    <label className="choose">
      {label}
      <input
        type="file"
        accept="image/*"
        capture={fromCamera ? 'environment' : undefined}
        disabled={preparing}
        onChange={({ target }) => {
          const [file] = target.files ?? [];
          if (file) void choose(file);
          // So that choosing the same one again counts as a change.
          target.value = '';
        }}
      />
    </label>
  );

  return (
    <div className="photo-field" role="group" aria-labelledby="item-photo">
      <p id="item-photo" className="label">
        Photo
      </p>
      {photo !== null && <PhotoButton photo={photo} links={links} itemName={itemName} />}
      {preparing ? (
        <p className="preparing" role="status">
          Preparing photo…
        </p>
      ) : (
        <div className="row">
          {photo === null || replacing ? (
            <>
              {picker('Take photo', true)}
              {picker('Choose photo', false)}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setReplacing(true);
                }}
              >
                Replace photo
              </button>
              <button
                type="button"
                onClick={() => {
                  onChange(null);
                }}
              >
                Remove photo
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
