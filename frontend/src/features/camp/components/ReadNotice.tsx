interface ReadNoticeProps {
  state: { phase: 'loading' } | { phase: 'error'; message: string };
  loading: string;
  failed: string;
  onRetry: () => void;
}

/** What a camp screen shows while a read is in flight or after it failed. */
export function ReadNotice({ state, loading, failed, onRetry }: ReadNoticeProps) {
  if (state.phase === 'loading') return <p className="members-page__notice" role="status">{loading}</p>;
  return (
    <div className="members-page__notice members-page__notice--error" role="alert">
      <p><strong>{failed}</strong> {state.message}</p>
      <button type="button" className="button button--secondary" onClick={onRetry}>Reintentar</button>
    </div>
  );
}
