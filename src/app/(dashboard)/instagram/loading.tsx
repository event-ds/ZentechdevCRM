/**
 * Instant skeleton for /instagram. This is a dynamic server page:
 * without a loading boundary Next skips prefetching it entirely and
 * holds the previous tab until the server responds. With it, the
 * shell prefetches (nav idle/intent warming) and this skeleton
 * paints instantly on switch while data streams in.
 */
export default function InstagramLoading() {
  return (
    <div
      className="animate-pulse space-y-4 p-4 motion-reduce:animate-none sm:p-6"
      aria-busy="true"
    >
      <div className="flex items-center gap-3">
        <div className="bg-muted h-12 w-12 shrink-0 rounded-full" />
        <div className="space-y-2">
          <div className="bg-muted h-6 w-44 rounded-lg" />
          <div className="bg-muted h-3.5 w-28 rounded" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="bg-muted h-24 rounded-2xl" />
        ))}
      </div>
      <div className="bg-muted h-11 w-full max-w-md rounded-full" />
      <div className="space-y-2">
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className="flex items-center gap-3 rounded-2xl border p-4"
          >
            <div className="bg-muted h-10 w-10 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="bg-muted h-3.5 w-2/5 rounded" />
              <div className="bg-muted h-3 w-3/5 rounded" />
            </div>
            <div className="bg-muted h-8 w-20 shrink-0 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
