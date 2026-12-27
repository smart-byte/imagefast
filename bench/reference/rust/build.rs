use std::{env, fs, path::PathBuf};

// Emits `lock_version(name) -> &str` from Cargo.lock so each JSON line reports
// the version of the crate the root package actually resolved against.
fn main() {
    println!("cargo:rerun-if-changed=Cargo.lock");
    let lock = fs::read_to_string("Cargo.lock").unwrap_or_default();
    let mut packages: Vec<(String, String)> = Vec::new();
    let mut root_deps: Vec<String> = Vec::new();
    let (mut name, mut version, mut in_root, mut in_deps) = (None::<String>, None::<String>, false, false);
    for line in lock.lines() {
        if line == "[[package]]" {
            if let (Some(n), Some(v)) = (name.take(), version.take()) {
                packages.push((n, v));
            }
            in_root = false;
            in_deps = false;
        } else if let Some(v) = line.strip_prefix("name = \"") {
            let n = v.trim_end_matches('"').to_string();
            in_root = n == "refrs";
            name = Some(n);
        } else if let Some(v) = line.strip_prefix("version = \"") {
            version = Some(v.trim_end_matches('"').to_string());
        } else if in_root && line.starts_with("dependencies = [") {
            in_deps = true;
        } else if in_deps {
            if line.starts_with(']') {
                in_deps = false;
            } else {
                root_deps.push(line.trim().trim_end_matches(',').trim_matches('"').to_string());
            }
        }
    }
    if let (Some(n), Some(v)) = (name.take(), version.take()) {
        packages.push((n, v));
    }
    let mut arms = String::new();
    for dep in root_deps {
        let mut parts = dep.split_whitespace();
        let n = parts.next().unwrap_or_default().to_string();
        let v = match parts.next() {
            Some(v) => v.to_string(),
            None => packages.iter().find(|(pn, _)| *pn == n).map(|(_, v)| v.clone()).unwrap_or_default(),
        };
        arms.push_str(&format!("        \"{}\" => \"{}\",\n", n, v));
    }
    let src = format!(
        "pub fn lock_version(name: &str) -> &'static str {{\n    match name {{\n{}        _ => \"unknown\",\n    }}\n}}\n",
        arms
    );
    let out = PathBuf::from(env::var("OUT_DIR").unwrap()).join("versions.rs");
    fs::write(out, src).unwrap();
}
