import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeTools, FAR_FACTS, GOOD_FACTS, type FakeTools } from '../../faces/test/fakes';
import { jsonResponse } from '../../members/test/fixtures';
import { createFakeSource, FakeSource } from '../test/fake-source';
import type { AccessCheck } from '../types/access';
import type { GreetingEvent } from '../types/greeting';
import { EntranceDisplay } from './EntranceDisplay';

const tools = vi.hoisted(() => ({ current: undefined as unknown as FakeTools }));
vi.mock('../../faces/services/face-tools', () => ({
  faceTools: {
    openCamera: () => tools.current.openCamera(),
    loadDetector: () => tools.current.loadDetector(),
  },
}));

const DNI = '30111222';
const TIMING = { scanIntervalMs: 5, stableScans: 2, pauseMs: 40 };
const lucia = { id: 'm1', memberNumber: '0101', fullName: 'Lucía Prueba', firstName: 'Lucía', disciplines: [] as string[] };
const upToDate: Partial<GreetingEvent> = { tone: 'welcome', kind: 'up_to_date', firstName: 'Lucía', member: lucia, paidThrough: '2026-08', method: 'dni' };
const greenCheck: AccessCheck = { result: 'green', reason: 'up_to_date', member: { memberNumber: '0101', name: 'Lucía Prueba', unpaidPeriodCount: 0, paidThrough: '2026-08' } };
const missingCheck: AccessCheck = { result: 'red', reason: 'not_found' };

let fetchMock: ReturnType<typeof vi.fn>;
let checkAnswer: () => Response | Promise<Response>;
const checkCalls = () => fetchMock.mock.calls.filter(([url]) => url === '/api/access/check');
const recognizeCalls = () => fetchMock.mock.calls.filter(([url]) => url === '/api/faces/recognize');

beforeEach(() => {
  FakeSource.all = [];
  tools.current = createFakeTools();
  tools.current.detector.look.mockResolvedValue(FAR_FACTS);
  checkAnswer = () => jsonResponse(greenCheck);
  fetchMock = vi.fn(async (url: string) => {
    if (url === '/api/access/check') return checkAnswer();
    if (url === '/api/faces/recognize') return jsonResponse({ result: 'red', reason: 'not_recognized' });
    if (url === '/api/faces/summary') return jsonResponse({ enrolled: 312 });
    return jsonResponse({});
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  FakeSource.all = [];
  vi.unstubAllGlobals();
});

function show(holdMs = 5000) {
  return render(<EntranceDisplay createSource={createFakeSource} holdMs={holdMs} reconnectMs={20} streamGraceMs={5000} timing={TIMING} checkSession={async () => true} />);
}

// The keypad is on the waiting screen already: nobody has to enable it, the first touched number starts the entry.
const openEntry = async () => {
  expect(screen.getByTestId('kiosk-dni-entry')).toBeInTheDocument();
};
const keypad = () => screen.queryByTestId('kiosk-dni-entry');
const press = async (digits: string) => {
  for (const digit of digits) await userEvent.click(screen.getByRole('button', { name: digit }));
};
const dots = () => screen.getByRole('img', { name: /dígito/ });

describe('masked DNI entry on the public screen', () => {
  it('is on the waiting screen with no button to enable it, and the first touched number starts the entry', async () => {
    show();
    expect(keypad()).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Bienvenido al club' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '3' }));
    expect(screen.getByRole('heading', { name: 'Escribí tu DNI' })).toBeInTheDocument();
    expect(dots()).toHaveAttribute('data-count', '1');
    expect(window.location.pathname).toBe('/');
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('heading', { name: 'Bienvenido al club' })).toBeInTheDocument();
    expect(dots()).toHaveAttribute('data-count', '0');
  });

  it('shows only dots while typing with the keypad, and never the digits anywhere', async () => {
    const storageBefore = JSON.stringify({ ...localStorage });
    const { container } = show();
    await openEntry();
    await press(DNI);
    expect(dots()).toHaveAttribute('data-count', '8');
    expect(dots()).toHaveAccessibleName('Se escribieron 8 dígitos');
    expect(dots()).toHaveTextContent('');
    expect(container.querySelector('input')).toBeNull();
    expect(container.innerHTML).not.toContain(DNI);
    expect(document.title + location.href + JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(DNI);
    expect(JSON.stringify({ ...localStorage })).toBe(storageBefore);
  });

  it('types with the physical keyboard too: digits, Backspace, Enter', async () => {
    show();
    await press('3');
    await userEvent.keyboard('0111222');
    expect(dots()).toHaveAttribute('data-count', '8');
    await userEvent.keyboard('{Backspace}{Backspace}');
    expect(dots()).toHaveAttribute('data-count', '6');
    expect(screen.getByRole('button', { name: 'Ingresar' })).toBeDisabled();
    await userEvent.keyboard('{Enter}');
    expect(checkCalls()).toHaveLength(0);
    await userEvent.keyboard('12{Enter}');
    await waitFor(() => expect(checkCalls()).toHaveLength(1));
    expect(JSON.parse(String(checkCalls()[0]![1].body))).toEqual({ dni: '30111212', source: 'public-screen' });
  });

  it('Escape leaves the keypad and drops the number', async () => {
    show();
    await press('3');
    await userEvent.keyboard('011{Escape}');
    expect(screen.getByRole('heading', { name: 'Bienvenido al club' })).toBeInTheDocument();
    expect(dots()).toHaveAttribute('data-count', '0');
  });

  it('needs 7 or 8 digits to enter, accepts 7, and Limpiar and Borrar edit what was typed', async () => {
    show();
    await openEntry();
    const submit = () => screen.getByRole('button', { name: 'Ingresar' });
    await press('301112');
    expect(submit()).toBeDisabled();
    await press('2');
    expect(submit()).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Borrar' }));
    expect(dots()).toHaveAttribute('data-count', '6');
    await press('22');
    await userEvent.click(screen.getByRole('button', { name: 'Limpiar' }));
    expect(dots()).toHaveAttribute('data-count', '0');
    await press('3011122');
    await userEvent.click(submit());
    await waitFor(() => expect(checkCalls()).toHaveLength(1));
    expect(JSON.parse(String(checkCalls()[0]![1].body))).toEqual({ dni: '3011122', source: 'public-screen' });
  });

  it('sends the DNI with the public screen marker, says it is checking, and shows the same result card as the desk', async () => {
    let answer: (response: Response) => void = () => undefined;
    checkAnswer = () => new Promise<Response>((resolve) => (answer = resolve));
    show();
    await openEntry();
    await press(DNI);
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
    expect(await screen.findByRole('heading', { name: 'Controlando tu DNI…' })).toBeInTheDocument();
    expect(keypad()).not.toBeInTheDocument();
    expect(checkCalls()).toHaveLength(1);
    const [url, init] = checkCalls()[0]!;
    expect(url).toBe('/api/access/check');
    expect(init).toMatchObject({ method: 'POST' });
    expect(JSON.parse(String(init.body))).toEqual({ dni: DNI, source: 'public-screen' });
    answer(jsonResponse(greenCheck));
    FakeSource.latest().greet(upToDate);
    expect(await screen.findByRole('heading', { name: 'Pasá, Lucía' })).toBeInTheDocument();
    expect(screen.getByText('SOCIO IDENTIFICADO')).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(DNI);
  });

  it('answers from the HTTP result when the stream is down, still without the DNI', async () => {
    show();
    FakeSource.latest().fail(true);
    await openEntry();
    await press(DNI);
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
    expect(await screen.findByRole('heading', { name: 'Pasá, Lucía' })).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(DNI);
  });

  it('shows a clear message when the check fails and never echoes the DNI', async () => {
    checkAnswer = () => jsonResponse({ error: 'internal_error', message: `Unexpected error for ${DNI}` }, 500);
    show();
    await openEntry();
    await press(DNI);
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos controlar tu DNI. Probá de nuevo o consultá en secretaría.');
    expect(document.body.innerHTML).not.toContain(DNI);
    expect(dots()).toHaveAttribute('data-count', '0');
  });

  it('shows the generic message for an unknown DNI, with no card', async () => {
    checkAnswer = () => jsonResponse(missingCheck);
    show();
    await openEntry();
    await press(DNI);
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
    FakeSource.latest().greet({ tone: 'refused', kind: 'not_found', method: 'dni' });
    expect(await screen.findByRole('heading', { name: 'Consultá en secretaría' })).toBeInTheDocument();
    expect(screen.getByText('NO ENCONTRAMOS TUS DATOS')).toBeInTheDocument();
    expect(screen.queryByTestId('kiosk-card')).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(DNI);
  });

  it('locks the keypad after five unknown DNIs and says to ask at the desk', async () => {
    checkAnswer = () => jsonResponse(missingCheck);
    show(30);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await openEntry();
      await press(DNI);
      await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
      FakeSource.latest().greet({ tone: 'refused', kind: 'not_found', method: 'dni' });
      // The result stays a moment, then the waiting screen (with its keypad) is back.
      await screen.findByRole('heading', { name: 'Bienvenido al club' });
    }
    expect(checkCalls()).toHaveLength(5);
    await openEntry();
    expect(screen.getByRole('alert')).toHaveTextContent('Demasiados intentos. Consultá en secretaría.');
    expect(screen.getByRole('button', { name: '5' })).toBeDisabled();
    await userEvent.keyboard('30111222{Enter}');
    expect(checkCalls()).toHaveLength(5);
  });

  it('locks when the server answers 429, with the same message', async () => {
    checkAnswer = () => jsonResponse({ error: 'too_many_attempts', message: 'Too many attempts from the public screen', retryAfterSeconds: 60 }, 429);
    show();
    await openEntry();
    await press(DNI);
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Demasiados intentos. Consultá en secretaría.');
    expect(screen.getByRole('button', { name: '1' })).toBeDisabled();
  });

  it('is not taken over by the face recognition: nobody is recognized while the keypad is open', async () => {
    tools.current.detector.look.mockResolvedValue(GOOD_FACTS);
    show();
    await press('3');
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(recognizeCalls()).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(recognizeCalls().length).toBeGreaterThan(0));
  });

  it('gives way to a face enrollment: the keypad closes and what was typed is dropped', async () => {
    show();
    await openEntry();
    await press('3011');
    FakeSource.latest().enroll({ type: 'start', sessionId: 's1', firstName: 'Ana', expiresAt: new Date(Date.now() + 120_000).toISOString(), captures: 3 });
    expect(await screen.findByRole('heading', { name: 'Hola, Ana' })).toBeInTheDocument();
    expect(keypad()).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /dígito/ })).not.toBeInTheDocument();
  });

  it('gives way to a check made at the desk', async () => {
    show();
    await openEntry();
    await press('3011');
    FakeSource.latest().dniCheck('start');
    expect(await screen.findByRole('heading', { name: 'Controlando tu DNI…' })).toBeInTheDocument();
    expect(keypad()).not.toBeInTheDocument();
  });
});
