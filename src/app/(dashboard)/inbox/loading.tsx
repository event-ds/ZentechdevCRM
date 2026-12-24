/**
 * Instant skeleton for /inbox: conversation list (full width on
 * mobile, left pane on desktop) + thread pane, shown immediately on
 * tab switch while the inbox chunk/data loads.
 */
export default function InboxLoading() {
  return (
    <div
      className="flex h-full animate-pulse motion-reduce:animate-none"
      aria-busy="true"
    >
      <div className="flex w-full flex-col gap-1 p-3 lg:w-80 lg:shrink-0 lg:border-r">
        <div className="bg-muted mb-2 h-10 rounded-xl" />
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={i}
            className="flex items-center gap-3 rounded-xl px-2 py-2.5"
          >
            <div className="bg-muted h-11 w-11 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="bg-muted h-3.5 w-2/5 rounded" />
              <div className="bg-muted h-3 w-4/5 rounded" />
            </div>
            <div className="bg-muted h-3 w-8 shrink-0 rounded" />
          </div>
        ))}
      </div>
      <div className="hidden min-w-0 flex-1 flex-col lg:flex">
        <div className="flex items-center gap-3 border-b p-3">
          <div className="bg-muted h-10 w-10 rounded-full" />
          <div className="space-y-2">
            <div className="bg-muted h-3.5 w-32 rounded" />
            <div className="bg-muted h-3 w-20 rounded" />
          </div>
        </div>
        <div className="flex-1 space-y-3 p-4">
          <div className="bg-muted h-12 w-3/5 rounded-2xl rounded-bl-md" />
          <div className="bg-muted ml-auto h-12 w-2/5 rounded-2xl rounded-br-md" />
          <div className="bg-muted h-16 w-1/2 rounded-2xl rounded-bl-md" />
          <div className="bg-muted ml-auto h-10 w-1/3 rounded-2xl rounded-br-md" />
        </div>
        <div className="border-t p-3">
          <div className="bg-muted h-11 rounded-full" />
        </div>
      </div>
    </div>
  );
}
