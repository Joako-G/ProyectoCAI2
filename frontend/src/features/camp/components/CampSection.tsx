import { useId, type ReactNode } from 'react';

interface CampSectionProps {
  title: string;
  hint?: ReactNode;
  disabled?: boolean;
  children: ReactNode;
}

/** One titled part of a camp form. A heading names the group: a `legend` sits on the border and cannot be laid out. */
export function CampSection({ title, hint, disabled, children }: CampSectionProps) {
  const id = useId();
  return (
    <fieldset className="camp-section" disabled={disabled} aria-labelledby={id}>
      <div className="camp-section__head">
        <h3 id={id} className="camp-section__title">{title}</h3>
        {hint ? <p className="camp-section__hint">{hint}</p> : null}
      </div>
      <div className="camp-section__body">{children}</div>
    </fieldset>
  );
}
