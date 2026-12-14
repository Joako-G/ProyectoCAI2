import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { FALLBACK_FRAME } from '../utils/pane-geometry';
import type { KioskDniEntryView } from './DniKeypad';
import { KioskScreen, type KioskScreenProps } from './KioskScreen';

function entry(overrides: Partial<KioskDniEntryView> = {}): KioskDniEntryView {
  return { count: 0, canSubmit: false, locked: false, onDigit: vi.fn(), onBackspace: vi.fn(), onClear: vi.fn(), onSubmit: vi.fn(), onCancel: vi.fn(), ...overrides };
}

function setup(overrides: Partial<KioskScreenProps> = {}) {
  const props: KioskScreenProps = {
    phase: 'dni-entry',
    clock: '18:42:07',
    frame: FALLBACK_FRAME,
    camera: { phase: 'ready' },
    videoRef: createRef<HTMLVideoElement>(),
    connected: true,
    scale: 1,
    dniEntry: entry(),
    ...overrides,
  };
  return render(<KioskScreen {...props} />);
}

describe('KioskScreen idle keypad', () => {
  it('shows the keypad on the waiting screen, so touching a number is all it takes', async () => {
    const view = entry();
    setup({ phase: 'idle', dniEntry: view });
    expect(screen.getByRole('heading', { name: 'Bienvenido al club' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '7' }));
    expect(view.onDigit).toHaveBeenCalledWith('7');
    // Nothing to enable, nothing to cancel yet, and still no text field.
    expect(screen.queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('shows no keypad when the screen cannot take a DNI', () => {
    setup({ phase: 'idle', dniEntry: undefined });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByTestId('kiosk-dni-alternative')).toBeInTheDocument();
  });
});

describe('DniKeypad', () => {
  it('shows one dot per typed digit and never a digit, in the text, the labels or a live region', () => {
    const { container } = setup({ dniEntry: entry({ count: 3, canSubmit: false }) });
    const dots = screen.getByRole('img', { name: 'Se escribieron 3 dígitos' });
    expect(dots).toHaveAttribute('data-count', '3');
    expect(dots.querySelectorAll('.kiosk-dni__dot--filled')).toHaveLength(3);
    expect(dots.querySelectorAll('.kiosk-dni__dot')).toHaveLength(8);
    expect(dots).toHaveTextContent('');
    expect(container.querySelector('input')).toBeNull();
    // The entry is rendered outside the status region that announces the other screens.
    expect(container.querySelector('[aria-live], [role="status"]')).toBeNull();
    expect(screen.getByText('EL DNI NO SE MUESTRA EN PANTALLA')).toBeInTheDocument();
  });

  it('has the ten digits, Limpiar, Borrar, Cancelar and Ingresar', () => {
    setup();
    for (const digit of '0123456789') expect(screen.getByRole('button', { name: digit })).toBeInTheDocument();
    for (const name of ['Limpiar', 'Borrar', 'Cancelar', 'Ingresar']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Teclado numérico' })).toBeInTheDocument();
  });

  it('sends each key to its handler', async () => {
    const view = entry({ count: 7, canSubmit: true });
    setup({ dniEntry: view });
    await userEvent.click(screen.getByRole('button', { name: '7' }));
    await userEvent.click(screen.getByRole('button', { name: '0' }));
    await userEvent.click(screen.getByRole('button', { name: 'Borrar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Limpiar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(view.onDigit).toHaveBeenNthCalledWith(1, '7');
    expect(view.onDigit).toHaveBeenNthCalledWith(2, '0');
    expect(view.onBackspace).toHaveBeenCalledTimes(1);
    expect(view.onClear).toHaveBeenCalledTimes(1);
    expect(view.onSubmit).toHaveBeenCalledTimes(1);
    expect(view.onCancel).toHaveBeenCalledTimes(1);
  });

  it('enables Ingresar only when the entry can be sent', () => {
    const { rerender } = setup({ dniEntry: entry({ count: 6, canSubmit: false }) });
    expect(screen.getByRole('button', { name: 'Ingresar' })).toBeDisabled();
    rerender(<KioskScreen phase="dni-entry" clock="18:42:07" frame={FALLBACK_FRAME} camera={{ phase: 'ready' }} videoRef={createRef()} connected scale={1} dniEntry={entry({ count: 7, canSubmit: true })} />);
    expect(screen.getByRole('button', { name: 'Ingresar' })).toBeEnabled();
  });

  it('shows the lock message and disables the keypad, but still lets the person cancel', () => {
    setup({ dniEntry: entry({ locked: true }) });
    expect(screen.getByRole('alert')).toHaveTextContent('Demasiados intentos. Consultá en secretaría.');
    expect(screen.getByRole('button', { name: '5' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeEnabled();
  });

  it('shows a failure as an alert', () => {
    setup({ dniEntry: entry({ error: 'No hay conexión con el sistema. Consultá en secretaría.' }) });
    expect(screen.getByRole('alert')).toHaveTextContent('No hay conexión con el sistema. Consultá en secretaría.');
  });

  it('labels the frame for the entry', () => {
    setup();
    expect(screen.getAllByText('INGRESO POR DNI').length).toBeGreaterThan(0);
  });
});
