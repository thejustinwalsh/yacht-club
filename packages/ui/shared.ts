export function mergeClassName(
  ...values: Array<string | undefined>
): string | undefined {
  const className = values.filter(Boolean).join(" ");
  return className || undefined;
}
