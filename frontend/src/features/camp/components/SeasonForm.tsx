import { useEffect, useRef, useState, type FocusEvent, type FormEvent } from 'react';
import { digitsOnly, MONEY_INPUT_MAX_LENGTH, moneyChars } from '../../../utils/input-limits';
import type { SeasonSaveState } from '../hooks/useCampSeason';
import { useFocusFirstError } from '../hooks/useFocusFirstError';
import type { CampDiscountCondition, CampDiscountKind, CampRateUnit, CampSeason } from '../types/camp';
import {
  discountWarning,
  MAX_ENTRIES,
  MAX_ENTRY_NAME_LENGTH,
  newDiscount,
  newRate,
  toFormValues,
  validateSeasonForm,
  type DiscountValues,
  type RateValues,
} from '../utils/camp-validation';
import { CampField } from './CampField';
import { CampSection } from './CampSection';
import { CampSelect } from './CampSelect';

interface SeasonFormProps {
  season: CampSeason;
  canManage: boolean;
  save: SeasonSaveState;
  onSubmit: (season: CampSeason) => void;
}

type List = 'rates' | 'discounts';

const UNIT_LABEL: Record<CampRateUnit, string> = { daily: 'Por día', days: 'Días corridos', month: 'Mes calendario' };
const KIND_LABEL: Record<CampDiscountKind, string> = { amount: 'Pesos', percent: 'Porcentaje' };
const CONDITION_LABEL: Record<CampDiscountCondition, string> = { none: 'Cualquiera', member: 'Solo socios', cash: 'Solo en efectivo' };

/** `120000` as `120.000`; anything that is not a whole number is shown as it was typed. */
const thousands = (value: string) => (/^\d+$/.test(value) ? Number(value).toLocaleString('es-AR') : value);

/** The settings of the camp: dates, prices and discounts, which the club adds, changes and removes. */
export function SeasonForm({ season, canManage, save, onSubmit }: SeasonFormProps) {
  const [values, setValues] = useState(() => toFormValues(season));
  // Error keys on show: the fields the user already left, and all the wrong ones after trying to save.
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const { formRef, focusFirstError } = useFocusFirstError();
  const added = useRef<List>(undefined);

  // What the server stored is the new starting point.
  useEffect(() => {
    setValues(toFormValues(season));
    setChecked(new Set());
  }, [season]);

  const count = values.rates.length + values.discounts.length;
  useEffect(() => {
    if (!added.current) return;
    formRef.current?.querySelector<HTMLInputElement>(`[data-list="${added.current}"] > li:last-child input`)?.focus();
    added.current = undefined;
  }, [count, formRef]);

  const dirty = JSON.stringify(values) !== JSON.stringify(toFormValues(season));
  const validation = validateSeasonForm(values);
  const errorOf = (key: string) => (checked.has(key) ? validation.errors[key] : undefined);

  function leave(key: string, event: FocusEvent) {
    // An error that appears between pressing and releasing a button would move it away and lose the click.
    if (event.relatedTarget instanceof HTMLButtonElement) return;
    setChecked((current) => new Set([...current, key]));
  }

  const changeRate = (index: number, change: Partial<RateValues>) =>
    setValues((current) => ({ ...current, rates: current.rates.map((rate, position) => (position === index ? { ...rate, ...change } : rate)) }));
  const changeDiscount = (index: number, change: Partial<DiscountValues>) =>
    setValues((current) => ({ ...current, discounts: current.discounts.map((rule, position) => (position === index ? { ...rule, ...change } : rule)) }));

  function add(list: List) {
    added.current = list;
    setValues((current) => (list === 'rates' ? { ...current, rates: [...current.rates, newRate()] } : { ...current, discounts: [...current.discounts, newDiscount()] }));
  }

  function remove(list: List, index: number) {
    // The errors are keyed by row, so they are dropped when a row goes.
    setChecked((current) => new Set([...current].filter((key) => !key.startsWith(list))));
    setValues((current) => ({ ...current, [list]: (current[list] as unknown[]).filter((_, position) => position !== index) }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.saving) return;
    if (validation.season) {
      onSubmit(validation.season);
      return;
    }
    setChecked(new Set(Object.keys(validation.errors)));
    focusFirstError();
  }

  const removeButton = (list: List, index: number, name: string, disabled = false) =>
    canManage ? (
      <button type="button" className="button camp-link camp-link--danger" aria-label={`Quitar ${name.trim() || 'sin nombre'}`} disabled={disabled} onClick={() => remove(list, index)}>
        Quitar
      </button>
    ) : null;

  const locked = !canManage || save.saving;

  return (
    <form ref={formRef} className="member-form member-form--desk camp-form camp-settings" noValidate onSubmit={handleSubmit}>
      <CampSection title="Fechas de la temporada" hint="Nadie puede empezar antes ni terminar después de estas fechas." disabled={locked}>
        <div className="camp-settings__dates">
          <CampField label="Inicio" type="date" value={values.startDate} error={errorOf('startDate')} onBlur={(event) => leave('startDate', event)} onChange={(startDate) => setValues((current) => ({ ...current, startDate }))} />
          <CampField label="Fin" type="date" value={values.endDate} error={errorOf('endDate')} onBlur={(event) => leave('endDate', event)} onChange={(endDate) => setValues((current) => ({ ...current, endDate }))} />
        </div>
      </CampSection>

      <CampSection title="Precios" hint="Las opciones que se ofrecen al inscribir. Un cambio vale para los próximos cobros: lo ya cobrado no se modifica." disabled={locked}>
        <ul className="camp-rows camp-rows--rates" data-list="rates">
          {values.rates.map((rate, index) => {
            const suffix = `(precio ${index + 1})`;
            const key = (field: string) => `rates.${index}.${field}`;
            return (
              <li key={rate.id} className="camp-row">
                <CampField label="Nombre" labelSuffix={suffix} value={rate.name} maxLength={MAX_ENTRY_NAME_LENGTH} placeholder="Ej.: Día suelto" error={errorOf(key('name'))} onBlur={(event) => leave(key('name'), event)} onChange={(name) => changeRate(index, { name })} />
                <CampSelect label="Se cobra" labelSuffix={suffix} value={rate.unit} options={UNIT_LABEL} onChange={(unit) => changeRate(index, { unit })} />
                {rate.unit === 'days' ? (
                  <CampField label="Cantidad de días" labelSuffix={suffix} value={rate.days} inputMode="numeric" after="días" error={errorOf(key('days'))} onBlur={(event) => leave(key('days'), event)} onChange={(days) => changeRate(index, { days: digitsOnly(days, 3) })} />
                ) : (
                  <p className="camp-row__note">{rate.unit === 'month' ? 'Hasta el último día del mes' : 'Cada día, de lunes a viernes'}</p>
                )}
                <CampField label="Precio" labelSuffix={suffix} value={rate.price} inputMode="numeric" before="$" maxLength={MONEY_INPUT_MAX_LENGTH} format={thousands} error={errorOf(key('price'))} onBlur={(event) => leave(key('price'), event)} onChange={(price) => changeRate(index, { price: moneyChars(price) })} />
                {removeButton('rates', index, rate.name, values.rates.length === 1)}
              </li>
            );
          })}
        </ul>
        {canManage ? <button type="button" className="button camp-link" disabled={values.rates.length >= MAX_ENTRIES} onClick={() => add('rates')}>Agregar precio</button> : null}
      </CampSection>

      <CampSection title="Descuentos" hint="Se elige uno al cobrar: no se suman." disabled={locked}>
        {values.discounts.length === 0 ? <p className="camp-section__hint">No hay descuentos: se cobra siempre el precio completo.</p> : null}
        <ul className="camp-rows camp-rows--discounts" data-list="discounts">
          {values.discounts.map((rule, index) => {
            const suffix = `(descuento ${index + 1})`;
            const key = (field: string) => `discounts.${index}.${field}`;
            const percent = rule.kind === 'percent';
            const warning = discountWarning(rule, values.rates);
            return (
              <li key={rule.id} className="camp-row">
                <CampField label="Nombre" labelSuffix={suffix} value={rule.name} maxLength={MAX_ENTRY_NAME_LENGTH} placeholder="Ej.: Hermanos" error={errorOf(key('name'))} onBlur={(event) => leave(key('name'), event)} onChange={(name) => changeDiscount(index, { name })} />
                <CampSelect label="Para quién" labelSuffix={suffix} value={rule.condition} options={CONDITION_LABEL} onChange={(condition) => changeDiscount(index, { condition })} />
                <CampSelect label="Tipo" labelSuffix={suffix} value={rule.kind} options={KIND_LABEL} onChange={(kind) => changeDiscount(index, { kind })} />
                <CampField label="Valor" labelSuffix={suffix} value={rule.value} inputMode="numeric" before={percent ? undefined : '$'} after={percent ? '%' : undefined} maxLength={MONEY_INPUT_MAX_LENGTH} format={thousands} error={errorOf(key('value'))} onBlur={(event) => leave(key('value'), event)} onChange={(value) => changeDiscount(index, { value: moneyChars(value) })} />
                {removeButton('discounts', index, rule.name)}
                {warning ? <p className="camp-row__warning">{warning}</p> : null}
              </li>
            );
          })}
        </ul>
        {canManage ? <button type="button" className="button camp-link" disabled={values.discounts.length >= MAX_ENTRIES} onClick={() => add('discounts')}>Agregar descuento</button> : null}
      </CampSection>

      {canManage && dirty ? (
        <div className="camp-savebar">
          {save.error ? <p className="form-alert" role="alert">{save.error}</p> : null}
          <p className="camp-savebar__text">Cambios sin guardar</p>
          <button type="button" className="button button--secondary" disabled={save.saving} onClick={() => { setValues(toFormValues(season)); setChecked(new Set()); }}>Descartar</button>
          <button type="submit" className="button button--primary" disabled={save.saving}>{save.saving ? 'Guardando…' : 'Guardar cambios'}</button>
        </div>
      ) : null}
      {save.saved && !dirty ? <p className="camp-saved" role="status">Cambios guardados.</p> : null}
    </form>
  );
}
