import { graphql } from '../api/graphql';
import type { Item, ItemsClient } from './items';

/** Most items the API clears in one request. */
const CLEAR_MAX = 500;

const STAMP = 'stamp { at by }';
const ITEM_FIELDS = `
  id
  created { at by }
  name { value ${STAMP} }
  quantity { value ${STAMP} }
  note { value ${STAMP} }
  starred { value ${STAMP} }
  checked { value ${STAMP} }
  addedByName
  checkedByName
`;

/** The items on a list, from the API. */
export const amplifyItems: ItemsClient = {
  async load(listId) {
    const { items } = await graphql<{ items: Item[] }>(
      `query Items($listId: ID!) { items(listId: $listId) { ${ITEM_FIELDS} } }`,
      { listId },
    );
    return items;
  },

  async add(listId, { id, name, at }) {
    const { addItem } = await graphql<{ addItem: Item }>(
      `
        mutation AddItem($listId: ID!, $id: ID!, $name: String!, $at: Float!) {
          addItem(listId: $listId, id: $id, name: $name, at: $at) { ${ITEM_FIELDS} }
        }
      `,
      { listId, id, name, at },
    );
    return addItem;
  },

  async edit(listId, itemId, changes, at) {
    const { editItem } = await graphql<{ editItem: Item }>(
      `
        mutation EditItem($listId: ID!, $itemId: ID!, $changes: ItemChanges!, $at: Float!) {
          editItem(listId: $listId, itemId: $itemId, changes: $changes, at: $at) { ${ITEM_FIELDS} }
        }
      `,
      { listId, itemId, changes, at },
    );
    return editItem;
  },

  async remove(listId, itemId) {
    await graphql(
      `
        mutation DeleteItem($listId: ID!, $itemId: ID!) {
          deleteItem(listId: $listId, itemId: $itemId)
        }
      `,
      { listId, itemId },
    );
  },

  async clearChecked(listId, itemIds) {
    const gone: string[] = [];
    for (let start = 0; start < itemIds.length; start += CLEAR_MAX) {
      const { clearChecked } = await graphql<{ clearChecked: string[] }>(
        `
          mutation ClearChecked($listId: ID!, $itemIds: [ID!]!) {
            clearChecked(listId: $listId, itemIds: $itemIds)
          }
        `,
        { listId, itemIds: itemIds.slice(start, start + CLEAR_MAX) },
      );
      gone.push(...clearChecked);
    }
    return gone;
  },
};
