export const commandLimit = 32;

export function isDebuggerCommand(input: string): boolean {
  return input.length <= commandLimit && input.trimEnd().toLowerCase() === 'comdeb';
}
