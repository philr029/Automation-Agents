import Image from "next/image";
import { brand } from "@/lib/brand";

/** PR AI wordmark at its natural proportions, with the product name set in text beside it. */
export function Logo({ compact = false }: { compact?: boolean }) {
  const { logo } = brand;
  return (
    <span className="flex min-w-0 flex-col gap-1">
      <Image src={logo.light} alt={brand.parent} width={logo.width} height={logo.height} className="logo-light h-6 w-auto self-start" unoptimized priority />
      <Image src={logo.dark} alt={brand.parent} width={logo.width} height={logo.height} className="logo-dark h-6 w-auto self-start" unoptimized priority />
      {!compact && <span className="truncate text-xs font-medium text-ink-2">{brand.product}</span>}
    </span>
  );
}
