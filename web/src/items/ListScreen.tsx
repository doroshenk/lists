import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { Avatars } from '../lists/Avatars';
import type { LiveClient } from '../live/live';
import { usePhotoLinks } from '../photos/use-photo-links';
import { StatusPill } from '../sync/StatusPill';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { themeAttribute } from '../theme/list-themes';
import { TopBar } from '../ui/TopBar';
import { AddItem } from './AddItem';
import { arrange } from './arrange';
import { ItemDetail } from './ItemDetail';
import { FROM_LIST, ItemRow } from './ItemRow';
import type { Item } from './items';
import { itemsCss } from './items-css';
import { useItems } from './use-items';

interface ListScreenProps {
  live: LiveClient;
}

/** A list, and an item on it. One route, so what is on the list stays loaded between them. */
export const LIST_PATH = '/lists/:listId/items?/:itemId?';

/** One list (design/4-list-view.png). */
export function ListScreen({ live }: ListScreenProps) {
  const { listId = '' } = useParams();
  // Going straight from one list to another starts afresh.
  return <OpenList key={listId} listId={listId} live={live} />;
}

function OpenList({ listId, live }: ListScreenProps & { listId: string }) {
  const { itemId } = useParams();
  const navigate = useNavigate();
  const state: unknown = useLocation().state;
  const listPath = `/lists/${listId}`;
  const open = useItems(listId, live);
  const { loaded, items } = open;
  const links = usePhotoLinks(listId, items);
  const [checkedOpen, setCheckedOpen] = useState(false);
  const [clearing, setClearing] = useState<string[]>();

  const item = items.find(({ id }) => id === itemId);
  if (loaded.is === 'ready' && item) {
    const close = () => {
      // Going back leaves the list in the history once, not twice.
      if ((state as typeof FROM_LIST | null)?.fromList) void navigate(-1);
      else void navigate(listPath, { replace: true });
    };
    return (
      <>
        <style>{itemsCss}</style>
        <ItemDetail
          key={item.id}
          item={item}
          theme={loaded.list.theme}
          links={links}
          onSave={(changes, photo) => {
            if (Object.keys(changes).length > 0) open.change(item, changes);
            if (photo !== undefined) void open.setPhoto(item, photo);
            close();
          }}
          onDelete={() => {
            open.remove(item);
            close();
          }}
          onClose={close}
        />
      </>
    );
  }
  if (loaded.is === 'ready' && itemId !== undefined)
    return (
      <div className="list-view">
        <style>{itemsCss}</style>
        <TopBar title="Item" backTo={listPath} backLabel="Back to the list" />
        <main aria-busy={false}>
          <p className="message">This item has been deleted.</p>
        </main>
      </div>
    );

  const { starred, others, checked } = arrange(items);
  const rows = (some: Item[]) => (
    <ul>
      {some.map((item) => (
        <ItemRow
          key={item.id}
          item={item}
          onChange={(changes) => {
            open.change(item, changes);
          }}
          onDelete={() => {
            open.remove(item);
          }}
          links={links}
          detailPath={`${listPath}/items/${item.id}`}
        />
      ))}
    </ul>
  );

  return (
    <div
      className="list-view"
      {...themeAttribute(loaded.is === 'ready' ? loaded.list.theme : null)}
    >
      <style>{itemsCss}</style>
      <TopBar
        title={loaded.is === 'ready' ? loaded.list.name : 'List'}
        backTo="/"
        backLabel="Back to My Lists"
        action={
          loaded.is === 'ready' && (
            <Link to={`${listPath}/settings`} aria-label="List settings">
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <circle cx="5" cy="12" r="2" />
                <circle cx="12" cy="12" r="2" />
                <circle cx="19" cy="12" r="2" />
              </svg>
            </Link>
          )
        }
      >
        {loaded.is === 'ready' && <Avatars members={loaded.list.members} />}
        <StatusPill />
      </TopBar>
      <main aria-busy={loaded.is === 'loading'}>
        {loaded.is === 'failed' && (
          <div className="message">
            <p role="alert">This list could not be loaded. Check your connection.</p>
            <button
              type="button"
              onClick={() => {
                open.retry();
              }}
            >
              Try again
            </button>
          </div>
        )}
        {loaded.is === 'gone' && (
          <p className="message">You are not on this list any more, or it has been deleted.</p>
        )}
        {loaded.is === 'ready' && (
          <>
            {items.length === 0 && <p className="message">Nothing on this list yet.</p>}
            {starred.length > 0 && (
              <section aria-labelledby="starred">
                <h2 id="starred">Starred</h2>
                {rows(starred)}
              </section>
            )}
            {others.length > 0 && (
              <section aria-labelledby="items">
                <h2 id="items">Items</h2>
                {rows(others)}
              </section>
            )}
            {checked.length > 0 && (
              <section aria-labelledby="checked" className="checked">
                <div className="checked-bar">
                  <button
                    type="button"
                    id="checked"
                    aria-expanded={checkedOpen}
                    onClick={() => {
                      setCheckedOpen(!checkedOpen);
                    }}
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d={checkedOpen ? 'M4 8l8 8 8-8' : 'M8 4l8 8-8 8'} />
                    </svg>
                    Checked ({checked.length})
                  </button>
                  <button
                    type="button"
                    className="clear"
                    onClick={() => {
                      setClearing(checked.map(({ id }) => id));
                    }}
                  >
                    Clear checked items
                  </button>
                </div>
                {checkedOpen && rows(checked)}
              </section>
            )}
          </>
        )}
      </main>
      {loaded.is === 'ready' && (
        <AddItem
          items={items}
          problem={open.problem}
          onProblem={open.explain}
          onAdd={(item) => {
            open.add(item);
          }}
        />
      )}
      {clearing && (
        <ConfirmDialog
          question={
            clearing.length === 1
              ? 'Delete 1 checked item?'
              : `Delete ${String(clearing.length)} checked items?`
          }
          detail="This can't be undone."
          confirmLabel="Delete"
          onConfirm={() => {
            setClearing(undefined);
            open.clearChecked(clearing);
          }}
          onCancel={() => {
            setClearing(undefined);
          }}
        />
      )}
    </div>
  );
}
