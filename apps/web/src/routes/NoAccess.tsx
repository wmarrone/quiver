export function NoAccessRoute() {
  return (
    <div className="mx-auto flex min-h-[50vh] w-full max-w-lg flex-col justify-center gap-2 p-8">
      <h1 className="text-xl font-semibold">No available tools</h1>
      <p className="text-muted-foreground text-sm">
        Nothing is enabled for your account in this organization. Ask an administrator to grant
        access if you need a tool.
      </p>
    </div>
  )
}
