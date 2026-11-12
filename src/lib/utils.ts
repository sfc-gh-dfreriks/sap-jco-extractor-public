import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const fmt = (n: unknown) => (n === null || n === undefined || n === '' ? '-' : Number(n).toLocaleString());
