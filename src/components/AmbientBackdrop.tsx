export function AmbientBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      {/* Top-left soft lime wash (#B6E21E at 25%) */}
      <div className="absolute -top-24 -left-24 h-[440px] w-[440px] rounded-full bg-[radial-gradient(circle,rgba(182,226,30,0.25)_0%,rgba(182,226,30,0)_70%)] blur-[80px] dark:opacity-35" />

      {/* Top-right soft sky blue wash (#8EC5FF at 30%) */}
      <div className="absolute top-[10%] -right-24 h-[460px] w-[460px] rounded-full bg-[radial-gradient(circle,rgba(142,197,255,0.3)_0%,rgba(142,197,255,0)_70%)] blur-[80px] dark:opacity-30" />

      {/* Lower-center soft lavender wash (#CFC8F7 at 30%) */}
      <div className="absolute -bottom-28 left-[18%] h-[480px] w-[520px] rounded-full bg-[radial-gradient(circle,rgba(207,200,247,0.3)_0%,rgba(207,200,247,0)_70%)] blur-[80px] dark:opacity-30" />

      {/* Bottom-right soft lime/blue refraction behind dock */}
      <div className="absolute right-[8%] bottom-6 h-[320px] w-[340px] rounded-full bg-[radial-gradient(circle,rgba(182,226,30,0.22)_0%,rgba(142,197,255,0.16)_48%,rgba(182,226,30,0)_72%)] blur-[80px] dark:opacity-25" />
    </div>
  );
}
