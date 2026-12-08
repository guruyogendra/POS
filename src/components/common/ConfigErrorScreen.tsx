/**
 * Rendered when required environment variables are missing.
 * Intentionally has no dependency on the Supabase client.
 */
export function ConfigErrorScreen({ issues }: { issues: string[] }) {
  return (
    <div className="flex min-h-svh items-center justify-center p-6">
      <div className="w-full max-w-lg rounded-xl border bg-card p-6 shadow-sm">
        <h1 className="text-lg font-semibold">Configuration required</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The app cannot connect to Supabase. Copy <code>.env.example</code> to{' '}
          <code>.env.local</code>, fill in the values, and restart the dev server.
        </p>
        <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-destructive">
          {issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      </div>
    </div>
  )
}
