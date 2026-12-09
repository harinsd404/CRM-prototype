import type { ButtonHTMLAttributes } from "react";

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";
export type ButtonSize = "sm" | "md";

const VARIANT: Record<ButtonVariant, string> = {
  primary: "bg-primary font-semibold text-white hover:bg-primary-hover active:bg-primary-pressed",
  secondary: "border bg-white text-gray-700 hover:bg-gray-100",
  danger: "bg-danger-strong font-semibold text-white hover:bg-danger-hover",
  ghost: "text-gray-600 hover:bg-gray-100 hover:text-gray-900",
};

const SIZE: Record<ButtonSize, string> = {
  sm: "gap-1 px-3 py-1 text-xs",
  md: "gap-1.5 px-4 py-2 text-sm",
};

export function buttonClass(variant: ButtonVariant = "secondary", size: ButtonSize = "md", extra = "") {
  return `inline-flex items-center justify-center rounded-lg disabled:opacity-40 ${VARIANT[variant]} ${SIZE[size]} ${extra}`.trim();
}

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({ variant = "secondary", size = "md", className = "", type = "button", ...props }: Props) {
  return <button type={type} className={buttonClass(variant, size, className)} {...props} />;
}
