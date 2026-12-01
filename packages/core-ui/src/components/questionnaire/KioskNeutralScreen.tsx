/** No answers, names, or document text. */
export function KioskNeutralScreen() {
  return (
    <main className="mx-auto max-w-lg p-8">
      <h1 className="text-h1">Session ended</h1>
      <p className="text-muted-foreground mt-2 text-sm">
        This kiosk session is finished. Ask a staff member if you need to start again.
      </p>
    </main>
  )
}
