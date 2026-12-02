import { toast } from "sonner";

/** Copy text to the clipboard and say so (or say it could not be done). */
export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`Copied ${text}`);
  } catch {
    toast.error("Could not copy; select the text instead");
  }
}
