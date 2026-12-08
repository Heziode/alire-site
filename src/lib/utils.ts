import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// Prop helper of the vendored shadcn-svelte components (src/lib/components/ui).
export type WithElementRef<T, U extends HTMLElement = HTMLElement> = T & { ref?: U | null };
