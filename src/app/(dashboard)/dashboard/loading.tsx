/**
 * Instant skeleton for /dashboard: shown immediately on tab switch
 * (and prefetched as the route shell) while the page chunk/data
 * loads, instead of holding the previous tab on screen.
 */
export default function DashboardTabLoading() {
  return (
    <div
      className="animate-pulse space-y-4 p-4 motion-reduce:animate-none sm:p-6"
      aria-busy="true"
    >
      <div className="space-y-2">
        <div className="bg-muted h-8 w-52 rounded-lg" />
        <div className="bg-muted h-4 w-72 max-w-full rounded" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="bg-muted h-28 rounded-2xl" />
        ))}
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        <div className="bg-muted h-64 rounded-2xl lg:col-span-2" />
        <div className="bg-muted h-64 rounded-2xl" />
      </div>
      <div className="space-y-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="bg-muted h-14 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
