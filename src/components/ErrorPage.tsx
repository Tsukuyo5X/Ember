interface ErrorPageProps {
  message: string
  url: string
  canGoBack: boolean
  panelOpen: boolean
  panelWidth: number
  onRetry: () => void
  onBack: () => void
}

export function ErrorPage({ message, url, canGoBack, panelOpen, panelWidth, onRetry, onBack }: ErrorPageProps) {
  return (
    <div
      className="flex h-full items-center justify-center px-8"
      style={{ paddingRight: panelOpen ? panelWidth + 32 : undefined }}
    >
      <div className="w-full max-w-md text-center">
        <p className="kicker">Page unavailable</p>
        <h1 className="mt-3 font-semibold tracking-tight text-4xl leading-tight">This page didn't open</h1>
        <p className="mt-4 text-[var(--muted)]">{message}</p>
        {url && <p className="mt-3 break-all text-xs text-[var(--muted)]">{url}</p>}
        <div className="mt-6 flex justify-center gap-2">
          <button type="button" className="fire-btn" onClick={onRetry}>
            Try again
          </button>
          <button type="button" className="choice text-center" disabled={!canGoBack} onClick={onBack}>
            Go back
          </button>
        </div>
      </div>
    </div>
  )
}
