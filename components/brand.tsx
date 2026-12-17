import { cn } from "cn";
import Image from "next/image";

export function BrandMark({ className }: { className?: string }) {
  return <Image src="/logo.svg" alt="" width={24} height={24} unoptimized className={cn("size-6", className)} />;
}

/** The mark with the app's name, and whose it is. */
export function Brand() {
  return (
    <span className="flex items-center gap-3">
      <BrandMark />
      <span>
        <span className="block font-medium">Attendance</span>
        <span className="block text-xs text-muted-foreground">Nasken AI</span>
      </span>
    </span>
  );
}
