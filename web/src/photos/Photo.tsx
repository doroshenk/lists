import { useEffect, useRef, useState } from 'react';
import type { PhotoLinks } from './use-photo-links';

interface PhotoProps {
  /** The id of one that has been uploaded, or one that has not been yet. */
  photo: string | Blob;
  links: PhotoLinks;
  alt: string;
}

/** A photo, or a space for it until it can be shown. */
function Photo({ photo, links, alt }: PhotoProps) {
  const local = useObjectUrl(typeof photo === 'string' ? undefined : photo);
  const src = typeof photo === 'string' ? links.linkTo(photo) : local;
  if (src !== undefined)
    return (
      <img
        src={src}
        alt={alt}
        onError={() => {
          if (typeof photo === 'string') links.onBroken(photo);
        }}
      />
    );
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
      role="img"
      aria-label={alt === '' ? undefined : 'This photo cannot be shown yet'}
      aria-hidden={alt === ''}
    >
      <path d="M3 8h4l2-3h6l2 3h4v11H3z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  );
}

function useObjectUrl(blob: Blob | undefined): string | undefined {
  const [made, setMade] = useState<{ blob: Blob; url: string }>();
  useEffect(() => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    setMade({ blob, url });
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [blob]);
  return made?.blob === blob ? made?.url : undefined;
}

interface PhotoButtonProps {
  photo: string | Blob;
  links: PhotoLinks;
  itemName: string;
}

/** An item's photo. Tapping it fills the screen with it. */
export function PhotoButton({ photo, links, itemName }: PhotoButtonProps) {
  const [viewing, setViewing] = useState(false);
  return (
    <>
      <button
        type="button"
        className="photo"
        aria-label={`View photo of ${itemName}`}
        onClick={() => {
          setViewing(true);
        }}
      >
        <Photo photo={photo} links={links} alt="" />
      </button>
      {viewing && (
        <PhotoViewer
          photo={photo}
          links={links}
          itemName={itemName}
          onClose={() => {
            setViewing(false);
          }}
        />
      )}
    </>
  );
}

function PhotoViewer({
  photo,
  links,
  itemName,
  onClose,
}: PhotoButtonProps & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (dialog.current?.open === false) dialog.current.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="photo-viewer"
      aria-label={`Photo of ${itemName}`}
      onCancel={onClose}
    >
      <Photo photo={photo} links={links} alt={itemName} />
      <button type="button" aria-label="Close" onClick={onClose}>
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M5 5l14 14M19 5L5 19" />
        </svg>
      </button>
    </dialog>
  );
}
