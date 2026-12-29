import { vi } from 'vitest';

export type Handler = (init?: RequestInit) => Response | Promise<Response>;

/** Routes every request by `METHOD url`; a request nobody expects fails the test loudly. */
export function stubCampApi(routes: Record<string, Handler>) {
  const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${String(url)}`;
    const handler = routes[key];
    if (!handler) throw new Error(`Unexpected request: ${key}`);
    return handler(init);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

export const callsTo = (fetchMock: ReturnType<typeof stubCampApi>, key: string) =>
  fetchMock.mock.calls.filter(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}` === key);

export const bodyOf = (fetchMock: ReturnType<typeof stubCampApi>, key: string, index = 0) =>
  JSON.parse(String(callsTo(fetchMock, key)[index]?.[1]?.body));
