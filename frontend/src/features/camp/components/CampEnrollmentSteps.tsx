const STEPS = ['Datos', 'Ficha médica'] as const;

/** The two steps of a new enrollment, drawn like the ones of the member enrollment and announced once in words. */
export function CampEnrollmentSteps({ current }: { current: 1 | 2 }) {
  return (
    <>
      <ol className="stepper" aria-hidden="true">
        {STEPS.map((name, index) => (
          <li key={name} className="stepper__item" aria-current={index + 1 === current ? 'step' : undefined} data-done={index + 1 < current ? 'true' : undefined}>
            <span className="stepper__marker">
              <span className="stepper__number">{index + 1}</span>
            </span>
            <span className="stepper__name">{name}</span>
          </li>
        ))}
      </ol>
      <p className="visually-hidden">{`Paso ${current} de ${STEPS.length} · ${STEPS[current - 1]}`}</p>
    </>
  );
}
