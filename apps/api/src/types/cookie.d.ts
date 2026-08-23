declare module 'cookie' {
  export function parse(value: string): Record<string, string>;
}
