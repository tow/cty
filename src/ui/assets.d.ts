declare module "*.png" {
  const url: string;
  export default url;
}

interface ImportMetaEnv {
  /** Build-time vendor ID for official releases; never committed. */
  readonly VITE_HMRC_VENDOR_ID?: string;
  /** Vite/Vitest mode; "test" only under the test runner. */
  readonly MODE: string;
  /** True in `vite` dev (and `tauri dev`), false in release builds. */
  readonly DEV: boolean;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** A file's text, bundled as a string (the licence shown in About). */
declare module "*?raw" {
  const text: string;
  export default text;
}
