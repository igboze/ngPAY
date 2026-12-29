export default function Loading() {
  return (
    <div className="space-y-6 animate-pulse" aria-label="Loading ngPAY Orbit">
      <div className="h-10 w-2/3 max-w-md rounded-xl bg-white/[0.06]" />
      <div className="h-5 w-1/2 max-w-sm rounded-lg bg-white/[0.04]" />
      <div className="grid sm:grid-cols-3 gap-4">
        <div className="h-36 rounded-3xl bg-white/[0.05]" />
        <div className="h-36 rounded-3xl bg-white/[0.05]" />
        <div className="h-36 rounded-3xl bg-white/[0.05]" />
      </div>
      <p className="text-xs font-mono text-[#9FB3AA]">
        Loading… connecting to Stellar Testnet.
      </p>
    </div>
  );
}
