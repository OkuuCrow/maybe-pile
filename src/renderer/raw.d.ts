/** Vite `?raw` imports (the bundled CHANGELOG.md for What's new — no network). */
declare module '*.md?raw' {
  const text: string;
  export default text;
}
