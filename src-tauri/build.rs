fn main() {
    // The tip page is baked in with option_env!; rebuild when it changes.
    println!("cargo:rerun-if-env-changed=CTY_TIP_URL");
    tauri_build::build()
}
