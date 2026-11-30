import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../members/test/fixtures';
import { buildTrialClass } from '../test/fixtures';
import { annulTrialClass, chargeTrialClass, fetchTrialClasses, trialClassReceiptPdfUrl } from './trial-classes-api';

afterEach(() => vi.unstubAllGlobals());

function stubFetch(response: Response) {
  // A fresh clone per call: a Response body can be read only once.
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => response.clone());
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('trial classes api', () => {
  it('lists with no query, or with only the filters that are set', async () => {
    const fetchMock = stubFetch(jsonResponse([buildTrialClass()]));
    expect(await fetchTrialClasses({ dni: '', disciplineId: '' })).toEqual([buildTrialClass()]);
    await fetchTrialClasses({ dni: '28123456', disciplineId: '' });
    await fetchTrialClasses({ dni: '28123456', disciplineId: 'disc 1' });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/payments/trial-classes',
      '/api/payments/trial-classes?dni=28123456',
      '/api/payments/trial-classes?dni=28123456&disciplineId=disc+1',
    ]);
  });

  it('charges with POST and the request id, and annuls with the reason, encoding the id', async () => {
    const body = { dni: '28123456', firstName: 'Nora', lastName: 'Díaz', disciplineId: 'disc-1', method: 'qr' as const, requestId: 'request-0001' };
    const charged = stubFetch(jsonResponse(buildTrialClass(), 201));
    expect(await chargeTrialClass(body)).toEqual(buildTrialClass());
    expect(charged).toHaveBeenCalledWith('/api/payments/trial-classes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

    const annulled = stubFetch(jsonResponse(buildTrialClass()));
    await annulTrialClass('a/b', 'Cobro duplicado');
    expect(annulled).toHaveBeenCalledWith('/api/payments/trial-classes/a%2Fb/annul', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: 'Cobro duplicado' }) });
  });

  it('builds the receipt PDF address', () => {
    expect(trialClassReceiptPdfUrl('a/b')).toBe('/api/payments/trial-classes/a%2Fb/receipt.pdf');
  });
});
