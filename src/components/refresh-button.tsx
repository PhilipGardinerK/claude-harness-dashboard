"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function RefreshButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={() =>
        start(() => {
          router.refresh();
          toast.success("Refreshed");
        })
      }
    >
      <RefreshCw className={pending ? "animate-spin" : ""} /> Refresh
    </Button>
  );
}
