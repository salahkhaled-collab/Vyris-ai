import { cn } from "@/lib/utils";

export function ErrorState({
  message,
  onRetry,
  className,
}: {
  message: string;
  onRetry: () => void;
  className?: string;
}) {
  return (
    <p role="alert" className={cn("text-xs text-red-600", className)}>
      {message}{" "}
      <button onClick={onRetry} className="text-brass font-medium hover:underline">
        Retry
      </button>
    </p>
  );
}
