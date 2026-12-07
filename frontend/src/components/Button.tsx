// Buttons and link-buttons as the artboards draw them (buttons.module.css).
import type { ComponentPropsWithRef } from "react";
import { Link, type LinkProps } from "react-router";
import styles from "./buttons.module.css";

export type ButtonVariant = "primary" | "secondary" | "quiet" | "danger" | "icon";

/** The class of a button of this kind, for an element that is neither. */
export function buttonClass(variant: ButtonVariant = "secondary", extra?: string): string {
  return extra ? `${styles[variant]} ${extra}` : styles[variant]!;
}

export function Button({
  variant = "secondary",
  className,
  type = "button",
  ...rest
}: ComponentPropsWithRef<"button"> & { variant?: ButtonVariant }) {
  return <button type={type} className={buttonClass(variant, className)} {...rest} />;
}

/** A link to a page of the application, drawn as a button. */
export function LinkButton({
  variant = "secondary",
  className,
  ...rest
}: LinkProps & { variant?: ButtonVariant }) {
  return <Link className={buttonClass(variant, className)} {...rest} />;
}
