use std::path::{Path, PathBuf};
use std::process::Command;

/// The name Windows starts pnpm by is that of a script, and it has to be given in full.
const PNPM: &str = if cfg!(windows) { "pnpm.cmd" } else { "pnpm" };

fn main() {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let root = manifest_dir
        .parent()
        .expect("src-tauri must live inside the project root");

    println!("cargo:rerun-if-changed=../src");
    println!("cargo:rerun-if-changed=../index.html");
    println!("cargo:rerun-if-changed=../package.json");
    println!("cargo:rerun-if-changed=../pnpm-lock.yaml");
    println!("cargo:rerun-if-changed=../vite.config.ts");
    println!("cargo:rerun-if-changed=../tsconfig.json");
    println!("cargo:rerun-if-changed=../tsconfig.node.json");

    ensure_frontend_dependencies(root);
    build_frontend(root);

    let dist = root.join("dist/index.html");
    if !dist.exists() {
        panic!("frontend build did not produce {}", dist.display());
    }

    tauri_build::build();
}

fn ensure_frontend_dependencies(root: &Path) {
    let node_modules = root.join("node_modules");
    if node_modules.exists() {
        return;
    }

    let status = Command::new(PNPM)
        .arg("install")
        .current_dir(root)
        .status()
        .unwrap_or_else(|error| {
            panic!(
                "failed to run `pnpm install` from {}: {error}",
                root.display()
            )
        });

    if !status.success() {
        panic!("`pnpm install` failed while preparing the frontend");
    }
}

fn build_frontend(root: &Path) {
    let status = Command::new(PNPM)
        .arg("build")
        .current_dir(root)
        .status()
        .unwrap_or_else(|error| {
            panic!(
                "failed to run `pnpm build` from {}: {error}",
                root.display()
            )
        });

    if !status.success() {
        panic!("`pnpm build` failed while preparing the frontend");
    }
}
