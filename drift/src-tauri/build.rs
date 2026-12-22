fn main() {
    let built_at = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .expect("invalid build clock")
        .as_secs();
    println!("cargo:rustc-env=DRIFT_BUILD_TIMESTAMP={built_at}");
    tauri_build::build()
}
