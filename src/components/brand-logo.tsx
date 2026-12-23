import { brand } from "@/lib/brand.config";
import { cn } from "@/lib/utils";

/**
 * White-label brand mark. Source comes from brand.config.ts /
 * NEXT_PUBLIC_BRAND_LOGO_MARK so client instances swap one env var.
 */
export function BrandLogo({
  className,
  imgClassName,
}: {
  className?: string;
  imgClassName?: string;
}) {
  return (
    <span
      className={cn(
        "flex items-center justify-center overflow-hidden rounded-lg bg-[#0B0F0D]",
        className,
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={brand.logo.mark}
        alt={brand.name}
        className={cn("h-full w-full object-cover", imgClassName)}
      />
    </span>
  );
}
