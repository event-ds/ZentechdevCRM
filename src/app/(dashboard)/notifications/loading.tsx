/**
 * Instant skeleton for /notifications: header + notification rows,
 * shown immediately on tab switch while the page chunk/data loads.
 */
export default function NotificationsLoading() {
  return (
    <div
      className="mx-auto w-full max-w-3xl animate-pulse space-y-4 p-4 motion-reduce:animate-none sm:p-6"
      aria-busy="true"
    >
      <div className="space-y-2">
        <div className="bg-muted h-8 w-48 rounded-lg" />
        <div className="bg-muted h-4 w-64 max-w-full rounded" />
      </div>
      <div className="bg-muted h-10 w-56 rounded-full" />
      <div className="space-y-2">
        {Array.from({ length: 7 }).map((_, i) => (
          <div
            key={i}
            className="flex items-start gap-3 rounded-2xl border p-4"
          >
            <div className="bg-muted h-10 w-10 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="bg-muted h-3.5 w-3/5 rounded" />
              <div className="bg-muted h-3 w-4/5 rounded" />
              <div className="bg-muted h-3 w-24 rounded" />
            </div>
            <div className="bg-muted h-2 w-2 shrink-0 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
