/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_WALLETCONNECT_PROJECT_ID?: string;
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  /** "false" turns the Supabase reads off; anything else leaves them on when the two values above are set. */
  readonly VITE_USE_SUPABASE?: string;
}
