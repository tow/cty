fn main() {
    // The donation page is baked in with option_env!; rebuild when it changes.
    println!("cargo:rerun-if-env-changed=CTY_DONATION_URL");
    tauri_build::build()
}
