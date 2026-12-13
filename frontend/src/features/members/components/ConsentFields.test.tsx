import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { emptyConsentDraft, type ConsentDraft } from '../consent/consent-draft';
import { ConsentFields } from './ConsentFields';

const TODAY = '2026-10-05';

function Harness({ error, initial }: { error?: string; initial?: Partial<ConsentDraft> }) {
  const [value, setValue] = useState<ConsentDraft>({ ...emptyConsentDraft(TODAY), ...initial });
  return <ConsentFields value={value} today={TODAY} error={error} onChange={setValue} />;
}

describe('ConsentFields', () => {
  it('offers the two forms and shows neither the text nor the date until one is chosen', () => {
    render(<Harness />);

    expect(screen.getByRole('radio', { name: 'Consentimiento virtual' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Consentimiento en papel' })).not.toBeChecked();
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Fecha de firma')).not.toBeInTheDocument();
  });

  it('shows the whole text with the name and address of the club, and the acceptance, for a virtual consent', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('radio', { name: 'Consentimiento virtual' }));

    const text = screen.getByRole('region', { name: 'Consentimiento para el tratamiento de datos personales' });
    expect(text).toHaveTextContent('Finalidad.');
    expect(text).toHaveTextContent('Datos obligatorios.');
    expect(text).toHaveTextContent('Sus derechos.');
    expect(text).toHaveTextContent('Agencia de Acceso a la Información Pública');
    expect(text).toHaveTextContent('Av. Senador Pérez 178, San Salvador de Jujuy');
    expect(screen.getByRole('checkbox', { name: 'El socio leyó la información y presta su consentimiento' })).not.toBeChecked();
    expect(screen.queryByLabelText('Fecha de firma')).not.toBeInTheDocument();
  });

  it('asks for the signing date, today by default and never later, for a paper consent', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('radio', { name: 'Consentimiento en papel' }));

    const date = screen.getByLabelText('Fecha de firma');
    expect(date).toHaveValue(TODAY);
    expect(date).toHaveAttribute('max', TODAY);
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });

  it('reports an error on the options and keeps it described for assistive technology', () => {
    render(<Harness error="Elegí cómo se dio el consentimiento." />);

    expect(screen.getByRole('alert')).toHaveTextContent('Elegí cómo se dio el consentimiento.');
    expect(screen.getByRole('radio', { name: 'Consentimiento virtual' })).toHaveAccessibleDescription('Elegí cómo se dio el consentimiento.');
  });
});
