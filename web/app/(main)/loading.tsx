import { Spinner } from "@/shared/ui";

export default function Loading() {
  return (
    <div className="flex justify-center py-24">
      <Spinner className="h-6 w-6 text-gray-400" />
    </div>
  );
}
