fn main() {
    // The exe embeds icons/icon.ico as a resource. Without this, replacing the icon files alone
    // does not rebuild the resource and the old icon stays in the exe.
    println!("cargo:rerun-if-changed=icons");
    tauri_build::build()
}
