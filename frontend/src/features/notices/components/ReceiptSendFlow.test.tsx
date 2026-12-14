import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));

import { toast } from 'sonner';
import { ReceiptSendFlow } from './ReceiptSendFlow';

const WHATSAPP_LINK = 'https://wa.me/5491155551234?text=hola';
const SEND_NAME = 'Enviar bienvenida por WhatsApp a Lucía Ríos';

function setup(onFinish?: () => void) {
  const user = userEvent.setup();
  render(<ReceiptSendFlow paymentId="pay-9" whatsappLink={WHATSAPP_LINK} recipientName="Lucía Ríos" onFinish={onFinish} />);
  return { user };
}

/** Click the links without letting jsdom try to navigate to them. */
function swallowNavigation() {
  const stop = (event: Event) => event.preventDefault();
  document.addEventListener('click', stop);
  return () => document.removeEventListener('click', stop);
}

describe('ReceiptSendFlow', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('starts with only the download enabled and explains why sending is locked', () => {
    setup();

    const download = screen.getByRole('link', { name: 'Descargar PDF' });
    expect(download).toHaveAttribute('href', '/api/payments/pay-9/receipt.pdf');
    expect(download).toHaveAttribute('download');

    const send = screen.getByRole('link', { name: SEND_NAME });
    expect(send).toHaveAttribute('aria-disabled', 'true');
    expect(send).not.toHaveAttribute('href');
    expect(send).toHaveAccessibleDescription('Primero descargá el PDF.');
    expect(screen.queryByRole('button', { name: /Finalizar/ })).not.toBeInTheDocument();

    const steps = within(screen.getByRole('list', { name: 'Pasos del envío del comprobante' })).getAllByRole('listitem');
    expect(steps.map((step) => step.textContent)).toEqual([
      '1Descargar el PDF (paso actual)',
      '2Enviar por WhatsApp (pendiente)',
      '3Finalizar (pendiente)',
    ]);
    expect(steps[0]).toHaveAttribute('aria-current', 'step');
  });

  it('does nothing when the locked WhatsApp link is clicked', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('link', { name: SEND_NAME }));

    expect(screen.getByRole('link', { name: SEND_NAME })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByRole('button', { name: /Finalizar/ })).not.toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('unlocks WhatsApp after the download click and keeps the download link working', async () => {
    const stop = swallowNavigation();
    try {
      const { user } = setup();
      const download = screen.getByRole('link', { name: 'Descargar PDF' });
      await user.click(download);

      const send = screen.getByRole('link', { name: SEND_NAME });
      expect(send).not.toHaveAttribute('aria-disabled');
      expect(send).toHaveAttribute('href', WHATSAPP_LINK);
      expect(send).toHaveAttribute('target', '_blank');
      expect(send).toHaveAttribute('rel', 'noopener noreferrer');
      expect(screen.getByRole('link', { name: 'Descargar PDF' })).toHaveAttribute('href', '/api/payments/pay-9/receipt.pdf');
      expect(screen.getAllByRole('listitem').map((step) => step.textContent)).toEqual([
        '✓Descargar el PDF (hecho)',
        '2Enviar por WhatsApp (paso actual)',
        '3Finalizar (pendiente)',
      ]);
      expect(toast.success).toHaveBeenCalledWith('PDF descargado. Ya podés enviarlo por WhatsApp.');
    } finally {
      stop();
    }
  });

  it('shows Finalizar only after the WhatsApp link was clicked', async () => {
    const stop = swallowNavigation();
    try {
      const { user } = setup();
      await user.click(screen.getByRole('link', { name: 'Descargar PDF' }));
      expect(screen.queryByRole('button', { name: /Finalizar/ })).not.toBeInTheDocument();

      await user.click(screen.getByRole('link', { name: SEND_NAME }));
      expect(screen.getByRole('button', { name: 'Finalizar envío por WhatsApp' })).toBeEnabled();
      expect(toast.success).toHaveBeenCalledWith('WhatsApp abierto. Adjuntá el PDF y enviá el mensaje.');
    } finally {
      stop();
    }
  });

  async function reachFinalizar() {
    const { user } = setup(onFinish);
    await user.click(screen.getByRole('link', { name: 'Descargar PDF' }));
    await user.click(screen.getByRole('link', { name: SEND_NAME }));
    await user.click(screen.getByRole('button', { name: 'Finalizar envío por WhatsApp' }));
    return user;
  }
  const onFinish = vi.fn();

  it('asks for confirmation, focuses the first answer and finishes on "Sí, lo envié"', async () => {
    const stop = swallowNavigation();
    try {
      const user = await reachFinalizar();

      const dialog = screen.getByRole('alertdialog', { name: '¿Enviaste el mensaje por WhatsApp?' });
      expect(within(dialog).getByRole('button', { name: 'Sí, lo envié' })).toHaveFocus();
      expect(onFinish).not.toHaveBeenCalled();

      await user.click(within(dialog).getByRole('button', { name: 'Sí, lo envié' }));

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Envío finalizado.');
      expect(screen.queryByRole('button', { name: /Finalizar/ })).not.toBeInTheDocument();
      expect(onFinish).toHaveBeenCalledTimes(1);
      expect(toast.success).toHaveBeenLastCalledWith('Envío finalizado.');
    } finally {
      stop();
    }
  });

  it('"Todavía no" closes the dialog and stays on step 3 so the message can be sent again', async () => {
    const stop = swallowNavigation();
    try {
      const user = await reachFinalizar();
      await user.click(screen.getByRole('button', { name: 'Todavía no' }));

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Finalizar envío por WhatsApp' })).toHaveFocus();
      expect(screen.getByRole('link', { name: SEND_NAME })).toHaveAttribute('href', WHATSAPP_LINK);
      expect(onFinish).not.toHaveBeenCalled();
      expect(toast.success).not.toHaveBeenCalledWith('Envío finalizado.');
    } finally {
      stop();
    }
  });

  it('Escape cancels the confirmation without finishing', async () => {
    const stop = swallowNavigation();
    try {
      const user = await reachFinalizar();
      await user.keyboard('{Escape}');

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Finalizar envío por WhatsApp' })).toBeInTheDocument();
      expect(onFinish).not.toHaveBeenCalled();
    } finally {
      stop();
    }
  });
});
