declare module "*.png" {
  const url: string;
  export default url;
}

interface ImportMetaEnv {
  /** Build-time vendor ID for official releases; never committed. */
  readonly VITE_HMRC_VENDOR_ID?: string;
  /** Vite/Vitest mode; "test" only under the test runner. */
  readonly MODE: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
