import clsx from "clsx";

export const PLATFORM_META: Record<string, { name: string; short: string; className: string }> = {
  youtube: { name: "YouTube Shorts", short: "YT", className: "bg-[#ff0033] text-white" },
  tiktok: { name: "TikTok", short: "TT", className: "bg-black text-white ring-1 ring-[#25f4ee]/60 shadow-[2px_2px_0_#fe2c55]" },
  instagram: {
    name: "Instagram Reels",
    short: "IG",
    className: "bg-[linear-gradient(45deg,#feda75,#fa7e1e,#d62976,#962fbf,#4f5bd5)] text-white",
  },
  facebook: { name: "Facebook Reels", short: "FB", className: "bg-[#1877f2] text-white" },
};

export function PlatformIcon({ platform, size = "md" }: { platform: string; size?: "sm" | "md" | "lg" }) {
  const m = PLATFORM_META[platform] ?? { short: "?", className: "bg-line" };
  return (
    <span
      className={clsx(
        "inline-flex shrink-0 items-center justify-center rounded-lg font-bold tracking-tight",
        size === "sm" && "size-5 text-[8px] rounded-md",
        size === "md" && "size-8 text-[11px]",
        size === "lg" && "size-11 text-sm rounded-xl",
        m.className,
      )}
    >
      {m.short}
    </span>
  );
}
