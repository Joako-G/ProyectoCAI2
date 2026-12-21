import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { retiredClubCategories } from '../../categories/test/fixtures';
import { buildDiscipline } from '../../disciplines/test/fixtures';
import { buildMember } from '../test/fixtures';
import { emptyMemberForm, memberToFormValues } from '../utils/member-validation';
import { MemberForm } from './MemberForm';

const TODAY = '2026-10-05';
const basket = buildDiscipline();
const volley = buildDiscipline({ id: 'disc-2', name: 'Vóley', status: 'inactive' });
const futbol = buildDiscipline({ id: 'disc-3', name: 'Fútbol' });
const CATALOG = [basket, volley, futbol];

function renderForm(overrides: Partial<React.ComponentProps<typeof MemberForm>> = {}) {
  const props = {
    mode: 'create' as const,
    initialValues: emptyMemberForm(TODAY),
    today: TODAY,
    disciplines: CATALOG,
    categories: retiredClubCategories,
    saving: false,
    onSubmit: vi.fn(),
    onCancel: vi.fn(),
    ...overrides,
  };
  const user = userEvent.setup({ delay: null });
  render(<MemberForm {...props} />);
  return { user, ...props };
}

async function fillAdult(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Nombre'), 'Lucía');
  await user.type(screen.getByLabelText('Apellido'), 'Ríos');
  await user.type(screen.getByLabelText('DNI'), '30123456');
  await user.type(screen.getByLabelText('Fecha de nacimiento (opcional)'), '1990-03-15');
  await user.selectOptions(screen.getByLabelText('Categoría'), 'Mayor');
  await user.type(screen.getByLabelText('WhatsApp'), '1155551234');
  await user.click(screen.getByRole('checkbox', { name: 'Básquet' }));
}

describe('MemberForm', () => {
  it('renders the personal data fields with the member-since date defaulting to today', () => {
    renderForm();

    for (const label of ['Nombre', 'Apellido', 'DNI', 'Categoría', 'WhatsApp']) {
      expect(screen.getByLabelText(label)).toBeRequired();
    }
    // The birth date is optional while the club loads members whose date nobody has.
    for (const label of ['Fecha de nacimiento (opcional)', 'Email (opcional)']) {
      expect(screen.getByLabelText(label)).not.toBeRequired();
    }
    expect(screen.getByLabelText('Socio desde')).toHaveValue(TODAY);
    expect(screen.getByRole('button', { name: 'Crear socio' })).toBeEnabled();
  });

  it('submits the validated payload', async () => {
    const { user, onSubmit } = renderForm();

    await fillAdult(user);
    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({
      firstName: 'Lucía',
      lastName: 'Ríos',
      dni: '30123456',
      birthDate: '1990-03-15',
      category: 'Mayor',
      memberSince: TODAY,
      whatsapp: '1155551234',
      disciplineIds: ['disc-1'],
    });
  });

  it('blocks the submit, shows the errors and focuses the first invalid field', async () => {
    const { user, onSubmit } = renderForm();

    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    expect(onSubmit).not.toHaveBeenCalled();
    const firstName = screen.getByLabelText('Nombre');
    expect(firstName).toBeInvalid();
    expect(firstName).toHaveAccessibleDescription('Ingresá el nombre.');
    expect(screen.getByLabelText('DNI')).toHaveAccessibleDescription('El DNI debe tener 7 u 8 dígitos.');
    expect(firstName).toHaveFocus();
  });

  it('shows the phone and email errors and drops what a phone cannot contain', async () => {
    const { user, onSubmit } = renderForm();
    await fillAdult(user);
    await user.clear(screen.getByLabelText('WhatsApp'));
    await user.type(screen.getByLabelText('WhatsApp'), '+38846054981');
    await user.type(screen.getByLabelText('Email (opcional)'), 'a@b');

    expect(screen.getByLabelText('WhatsApp')).toHaveValue('38846054981');
    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByLabelText('WhatsApp')).toHaveAccessibleDescription(
      'Ingresá el WhatsApp con 10 dígitos, sin 0 ni 15 (ej.: 3884605498).',
    );
    expect(screen.getByLabelText('Email (opcional)')).toHaveAccessibleDescription('Ingresá un email válido.');
  });

  it('shows the guardian contact error for a minor and stores the compact ten digits', async () => {
    const { user, onSubmit } = renderForm();
    await user.type(screen.getByLabelText('Nombre'), 'Mateo');
    await user.type(screen.getByLabelText('Apellido'), 'Quiroga');
    await user.type(screen.getByLabelText('DNI'), '57201998');
    await user.type(screen.getByLabelText('Fecha de nacimiento (opcional)'), '2015-04-01');
    await user.selectOptions(screen.getByLabelText('Categoría'), 'Infantil');
    await user.type(screen.getByLabelText('WhatsApp'), '(381) 612-8874');
    await user.type(screen.getByLabelText('Nombre del tutor'), 'Darío Quiroga');
    await user.type(screen.getByLabelText('Contacto del tutor'), '0381 612 8874');
    await user.click(screen.getByRole('checkbox', { name: 'Fútbol' }));
    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Contacto del tutor')).toHaveAccessibleDescription(
      'Ingresá el contacto del tutor con 10 dígitos, sin 0 ni 15 (ej.: 3884605498).',
    );

    await user.clear(screen.getByLabelText('Contacto del tutor'));
    await user.type(screen.getByLabelText('Contacto del tutor'), '381 612-8874');
    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ whatsapp: '3816128874', guardian: { name: 'Darío Quiroga', contact: '3816128874' } }),
    );
  });

  it('clears a field error once the field is edited', async () => {
    const { user } = renderForm();
    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    await user.type(screen.getByLabelText('Nombre'), 'L');

    expect(screen.getByLabelText('Nombre')).toBeValid();
    expect(screen.queryByText('Ingresá el nombre.')).not.toBeInTheDocument();
  });

  it('shows the guardian fields only while the birth date makes the person a minor', async () => {
    const { user } = renderForm();
    const birthDate = screen.getByLabelText('Fecha de nacimiento (opcional)');
    expect(screen.queryByLabelText('Nombre del tutor')).not.toBeInTheDocument();

    await user.type(birthDate, '2015-04-01');
    expect(screen.getByLabelText('Nombre del tutor')).toBeRequired();
    expect(screen.getByLabelText('Contacto del tutor')).toBeRequired();

    await user.clear(birthDate);
    await user.type(birthDate, '1990-03-15');
    expect(screen.queryByLabelText('Nombre del tutor')).not.toBeInTheDocument();
  });

  describe('age and category', () => {
    const category = () => screen.getByLabelText('Categoría');
    // Each option reads "U13 (de 12 a 13 años)": the secretary needs the bracket next to the name.
    const optionState = (name: string) =>
      screen.getByRole('option', { name: new RegExp(`^${name} \\(`) }) as HTMLOptionElement;

    it('shows the age range of each category next to its name', () => {
      renderForm();

      expect(screen.getByRole('option', { name: 'Infantil (de 2 a 12 años)' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'Mayor (desde 18 años)' })).toBeInTheDocument();
    });

    it('says to load the categories in Configuración while the club has none, and offers nothing', () => {
      renderForm({ categories: [] });

      expect(screen.getByLabelText('Categoría')).toBeDisabled();
      expect(screen.getByText(/Cargalas en Configuración/)).toBeInTheDocument();
      expect(screen.queryByRole('option', { name: /años/ })).not.toBeInTheDocument();
    });

    it('keeps offering the retired category a member already holds, marked as inactive', () => {
      const retired = [{ ...retiredClubCategories[1]!, status: 'inactive' as const }, retiredClubCategories[2]!];
      renderForm({ categories: retired, initialValues: { ...emptyMemberForm(TODAY), category: 'Cadete' } });

      expect(screen.getByRole('option', { name: /^Cadete .* — inactiva$/ })).toBeInTheDocument();
    });

    it('offers every category until the birth date is known', () => {
      renderForm();

      for (const name of ['Infantil', 'Cadete', 'Mayor', 'Vitalicia']) expect(optionState(name).disabled).toBe(false);
    });

    it.each([
      ['2015-04-01', ['Infantil']],
      ['2012-04-01', ['Cadete']],
      ['1990-03-15', ['Mayor']],
      ['1950-03-15', ['Mayor', 'Vitalicia']],
    ])('only enables the categories that fit a birth date of %s', async (birthDate, enabled) => {
      const { user } = renderForm();

      await user.type(screen.getByLabelText('Fecha de nacimiento (opcional)'), birthDate);

      for (const name of ['Infantil', 'Cadete', 'Mayor', 'Vitalicia']) {
        expect(optionState(name).disabled).toBe(!enabled.includes(name));
      }
    });

    it('resets a category that no longer fits and explains why', async () => {
      const { user } = renderForm();
      await user.type(screen.getByLabelText('Fecha de nacimiento (opcional)'), '2015-04-01');
      await user.selectOptions(category(), 'Infantil');

      await user.clear(screen.getByLabelText('Fecha de nacimiento (opcional)'));
      await user.type(screen.getByLabelText('Fecha de nacimiento (opcional)'), '1990-03-15');

      expect(category()).toHaveValue('');
      expect(category()).toHaveAccessibleDescription('La categoría no corresponde a la edad.');
    });

    it('keeps a category that still fits when the birth date changes', async () => {
      const { user } = renderForm();
      await user.type(screen.getByLabelText('Fecha de nacimiento (opcional)'), '1950-03-15');
      await user.selectOptions(category(), 'Vitalicia');

      await user.clear(screen.getByLabelText('Fecha de nacimiento (opcional)'));
      await user.type(screen.getByLabelText('Fecha de nacimiento (opcional)'), '1940-03-15');

      expect(category()).toHaveValue('Vitalicia');
      expect(screen.queryByText('La categoría no corresponde a la edad.')).not.toBeInTheDocument();
    });

    it('shows an inline error and offers no category under the minimum age', async () => {
      const { user, onSubmit } = renderForm();

      await user.type(screen.getByLabelText('Fecha de nacimiento (opcional)'), '2025-10-05');

      expect(screen.getByLabelText('Fecha de nacimiento (opcional)')).toHaveAccessibleDescription('El socio debe tener al menos 2 años.');
      for (const name of ['Infantil', 'Cadete', 'Mayor', 'Vitalicia']) expect(optionState(name).disabled).toBe(true);
      await user.click(screen.getByRole('button', { name: 'Crear socio' }));
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it('flags a legacy member whose stored category does not fit the age when saving', async () => {
      const member = buildMember({ birthDate: '1990-03-15', category: 'Infantil' });
      const { user, onSubmit } = renderForm({ mode: 'edit', initialValues: memberToFormValues(member) });

      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      expect(onSubmit).not.toHaveBeenCalled();
      expect(category()).toHaveAccessibleDescription('La categoría no corresponde a la edad.');
    });
  });

  it('requires the guardian for a minor and submits it', async () => {
    const { user, onSubmit } = renderForm();
    await user.type(screen.getByLabelText('Nombre'), 'Mateo');
    await user.type(screen.getByLabelText('Apellido'), 'Quiroga');
    await user.type(screen.getByLabelText('DNI'), '57201998');
    await user.type(screen.getByLabelText('Fecha de nacimiento (opcional)'), '2015-04-01');
    await user.selectOptions(screen.getByLabelText('Categoría'), 'Infantil');
    await user.type(screen.getByLabelText('WhatsApp'), '3816128874');

    await user.click(screen.getByRole('button', { name: 'Crear socio' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Nombre del tutor')).toHaveAccessibleDescription('Ingresá el nombre del tutor.');

    await user.type(screen.getByLabelText('Nombre del tutor'), 'Darío Quiroga');
    await user.type(screen.getByLabelText('Contacto del tutor'), '3816128874');
    await user.click(screen.getByRole('checkbox', { name: 'Fútbol' }));
    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        guardian: { name: 'Darío Quiroga', contact: '3816128874' },
        disciplineIds: ['disc-3'],
      }),
    );
  });

  it('prefills an existing member in edit mode', () => {
    const member = buildMember({ email: 'lucia@club.test' });
    renderForm({ mode: 'edit', initialValues: memberToFormValues(member) });

    expect(screen.getByLabelText('Nombre')).toHaveValue('Lucía');
    expect(screen.getByLabelText('Email (opcional)')).toHaveValue('lucia@club.test');
    expect(screen.getByLabelText('Categoría')).toHaveValue('Mayor');
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeInTheDocument();
  });

  it('shows backend field errors, including dotted guardian keys', () => {
    renderForm({
      initialValues: { ...emptyMemberForm(TODAY), birthDate: '2015-04-01' },
      fieldErrors: { dni: 'Este DNI ya está registrado.', 'guardian.name': 'Falta el tutor.' },
    });

    expect(screen.getByLabelText('DNI')).toBeInvalid();
    expect(screen.getByLabelText('DNI')).toHaveAccessibleDescription('Este DNI ya está registrado.');
    expect(screen.getByLabelText('Nombre del tutor')).toHaveAccessibleDescription('Falta el tutor.');
  });

  it('announces a general submit error', () => {
    renderForm({ submitError: 'No se pudo conectar con el servidor.' });

    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo conectar con el servidor.');
  });

  it('keeps the main action last in the footer, after the way out', () => {
    renderForm({ onBack: vi.fn() });

    const names = screen.getAllByRole('button').map((button) => button.textContent);
    expect(names).toEqual(['Cancelar', 'Volver', 'Crear socio']);
  });

  it('disables the submit and Cancelar buttons while saving', async () => {
    const { user, onCancel } = renderForm({ saving: true });

    expect(screen.getByRole('button', { name: 'Guardando…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('calls onCancel from the Cancelar button', async () => {
    const { user, onCancel } = renderForm();

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  describe('disciplines', () => {
    it('offers the active disciplines and hides inactive ones nobody has', () => {
      renderForm();

      expect(screen.getByRole('group', { name: 'Disciplinas' })).toBeInTheDocument();
      expect(screen.getByRole('checkbox', { name: 'Básquet' })).not.toBeChecked();
      expect(screen.getByRole('checkbox', { name: 'Fútbol' })).not.toBeChecked();
      expect(screen.queryByRole('checkbox', { name: /Vóley/ })).not.toBeInTheDocument();
    });

    it('keeps an assigned inactive discipline checked, labeled as inactive, and lets it be unchecked', async () => {
      const member = buildMember({ disciplineIds: ['disc-1', 'disc-2'] });
      const { user, onSubmit } = renderForm({ mode: 'edit', initialValues: memberToFormValues(member) });

      const inactive = screen.getByRole('checkbox', { name: 'Vóley (inactiva)' });
      expect(inactive).toBeChecked();
      expect(screen.getByRole('checkbox', { name: 'Básquet' })).toBeChecked();

      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      expect(onSubmit).toHaveBeenLastCalledWith(expect.objectContaining({ disciplineIds: ['disc-1', 'disc-2'] }));

      await user.click(inactive);
      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      expect(onSubmit).toHaveBeenLastCalledWith(expect.objectContaining({ disciplineIds: ['disc-1'] }));
    });

    it('shows an assigned id missing from the catalog so it can be unchecked', async () => {
      const member = buildMember({ disciplineIds: ['disc-9'] });
      const { user } = renderForm({ mode: 'edit', initialValues: memberToFormValues(member) });

      const unknown = screen.getByRole('checkbox', { name: 'disc-9 (desconocida)' });
      expect(unknown).toBeChecked();
      await user.click(unknown);
      expect(unknown).not.toBeChecked();
    });

    it('opens a legacy member with nothing checked and requires a choice', async () => {
      const member = buildMember({ disciplineIds: [] });
      const { user, onSubmit } = renderForm({ mode: 'edit', initialValues: memberToFormValues(member) });

      for (const checkbox of screen.getAllByRole('checkbox')) expect(checkbox).not.toBeChecked();
      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      expect(onSubmit).not.toHaveBeenCalled();
      expect(screen.getByRole('checkbox', { name: 'Básquet' })).toHaveAccessibleDescription(
        'Elegí al menos una disciplina.',
      );
    });

    it('shows the required error on the field, focuses it and clears it on choosing', async () => {
      const { user } = renderForm({ initialValues: { ...memberToFormValues(buildMember()), disciplineIds: [] } });

      await user.click(screen.getByRole('button', { name: 'Crear socio' }));
      expect(screen.getByRole('checkbox', { name: 'Básquet' })).toBeInvalid();

      await user.click(screen.getByRole('checkbox', { name: 'Básquet' }));
      expect(screen.getByRole('checkbox', { name: 'Básquet' })).toBeValid();
      expect(screen.queryByText('Elegí al menos una disciplina.')).not.toBeInTheDocument();
    });

    it('shows the backend error for disciplineIds', () => {
      renderForm({ fieldErrors: { disciplineIds: 'Unknown discipline: disc-9' } });

      expect(screen.getByRole('checkbox', { name: 'Básquet' })).toHaveAccessibleDescription(
        'Unknown discipline: disc-9',
      );
      expect(screen.getByRole('checkbox', { name: 'Básquet' })).toHaveFocus();
    });

    it('explains when there are no disciplines to choose from', () => {
      renderForm({ disciplines: [volley] });

      expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
      expect(screen.getByText(/No hay disciplinas activas/)).toBeInTheDocument();
    });
  });

  describe('fee warning when editing', () => {
    const editing = () => ({ mode: 'edit' as const, initialValues: memberToFormValues(buildMember()) });

    it('warns, once a discipline is ticked, that its fee is charged for the whole month', async () => {
      const { user } = renderForm(editing());
      expect(screen.queryByText(/por el mes completo/)).not.toBeInTheDocument();

      await user.click(screen.getByRole('checkbox', { name: 'Fútbol' }));

      const notice = screen.getByRole('status');
      expect(notice).toHaveTextContent('Fútbol');
      expect(notice).toHaveTextContent(/por el mes completo/);
      expect(notice).toHaveTextContent(/Si después la quitás/);
    });

    it('takes the warning back when the discipline is unticked again', async () => {
      const { user } = renderForm(editing());

      await user.click(screen.getByRole('checkbox', { name: 'Fútbol' }));
      await user.click(screen.getByRole('checkbox', { name: 'Fútbol' }));

      expect(screen.queryByText(/por el mes completo/)).not.toBeInTheDocument();
    });

    it('does not warn when a discipline the member already had is only removed', async () => {
      const { user } = renderForm(editing());

      await user.click(screen.getByRole('checkbox', { name: 'Básquet' }));

      expect(screen.queryByText(/por el mes completo/)).not.toBeInTheDocument();
    });

    it('does not warn on a new member: the enrollment collects the fees in its own step', async () => {
      const { user } = renderForm();

      await user.click(screen.getByRole('checkbox', { name: 'Fútbol' }));

      expect(screen.queryByText(/por el mes completo/)).not.toBeInTheDocument();
    });
  });
});
