import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { ADMIN_FIELDS, ADMINS } from './admin';
import { FakeDb } from './fake-db';
import { FakePhotos } from './fake-photos';
import { makeHandler } from './handler';

const handler = makeHandler(new FakeDb(), {
  photos: new FakePhotos(),
  pushKey: 'key',
  tell: vi.fn(),
  deleteUser: vi.fn(),
  directory: {
    accounts: () => Promise.resolve([]),
    signIns: () => Promise.resolve([]),
    forgetSignIns: vi.fn(),
    block: vi.fn(),
    unblock: vi.fn(),
  },
});

const ask = (field: string, groups?: string[] | null, args: object = {}) =>
  handler({
    info: {
      parentTypeName: field.includes('.') ? (field.split('.')[0] ?? '') : 'Query',
      fieldName: field.split('.').at(-1) ?? '',
    },
    arguments: args,
    identity: { sub: 'u1', username: 'name-u1', groups },
  });

describe('admin operations', () => {
  it('answer someone in the admins group', async () => {
    expect(await ask('adminPeople', ['admins'])).toEqual([]);
    expect(await ask('adminLog', ['admins'])).toEqual([]);
    await expect(ask('adminPhotos', ['admins'], { userId: 'nobody' })).rejects.toThrow(
      'PERSON_NOT_FOUND',
    );
  });

  it.each([
    ['no groups', undefined],
    ['a null group list', null],
    ['other groups', ['admins-not', 'Admins']],
  ])('refuse someone with %s', async (_, groups) => {
    expect(ADMIN_FIELDS.size).toBe(6);
    for (const field of ADMIN_FIELDS)
      await expect(ask(field, groups, { userId: 'u2', email: 'x' }), field).rejects.toThrow(
        'NOT_ALLOWED',
      );
  });

  it('are exactly the fields the schema keeps for admins, so AppSync checks them too', () => {
    const schema = readFileSync(new URL('../../schema.graphql', import.meta.url), 'utf8');
    const marked = [
      ...schema.matchAll(
        /^ {2}(\w+)(?:\([^)]*\))?:[^\n]*(?:\n\s+)?@aws_cognito_user_pools\(cognito_groups: \["admins"\]\)/gm,
      ),
    ].map(([, name]) => name);
    const named = [...schema.matchAll(/^ {2}(admin\w*)/gm)].map(([, name]) => name);

    expect(ADMINS).toBe('admins');
    expect(marked.length).toBeGreaterThan(0);
    expect([...ADMIN_FIELDS].map((field) => field.split('.')[1]).sort()).toEqual(marked.sort());
    // Every admin field is named so, and the nightly test finds them by that name.
    expect(named.sort()).toEqual(marked.sort());
  });
});
