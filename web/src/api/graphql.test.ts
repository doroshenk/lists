import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProblem, graphql } from './graphql';

const send = vi.hoisted(() => vi.fn());
vi.mock('aws-amplify/api', () => ({ generateClient: () => ({ graphql: send }) }));

beforeEach(() => {
  vi.resetAllMocks();
});

const named = (name: string) => Object.assign(new Error(name), { name });

describe('graphql', () => {
  it('gives back the data', async () => {
    send.mockResolvedValue({ data: { me: { id: 'u1' } } });

    expect(await graphql('query { me { id } }', { a: 1 })).toEqual({ me: { id: 'u1' } });
    expect(send).toHaveBeenCalledWith({ query: 'query { me { id } }', variables: { a: 1 } });
  });

  it.each([
    ['an API error', { errors: [{ message: 'DISPLAY_NAME_TOO_LONG' }] }, 'DISPLAY_NAME_TOO_LONG'],
    ['no signal', { errors: [{ message: 'x', originalError: named('NetworkError') }] }, 'OFFLINE'],
    ['no signal to renew the session', named('NetworkError'), 'OFFLINE'],
    ['anything else', new Error('odd'), 'UNKNOWN'],
    ['an error list that is empty', { errors: [] }, 'UNKNOWN'],
  ])('reports %s', async (_, error, code) => {
    send.mockRejectedValue(error);

    const problem = await graphql('query { me { id } }').catch((e: unknown) => e);
    expect(problem).toBeInstanceOf(ApiProblem);
    expect(problem).toMatchObject({ code });
  });
});
