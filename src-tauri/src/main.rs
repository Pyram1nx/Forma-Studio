// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::webview::{PageLoadEvent, PermissionKind, PermissionResponse};

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Trace uses the camera (live view, Shaper Trace lens calibration). The app only ever
        // shows its own pages, so the webview may use it without a second prompt; the
        // operating system still asks the user once (macOS, Windows privacy settings).
        .on_permission_request(|_, kind| match kind {
            PermissionKind::Camera => PermissionResponse::Allow,
            _ => PermissionResponse::Default,
        })
        .on_page_load(|webview, payload| {
            if payload.event() == PageLoadEvent::Started {
                enable_camera(webview);
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Forma Studio");
}

/// WebKitGTK ships with getUserMedia switched off; turn it on so Trace can use the camera.
#[cfg(target_os = "linux")]
fn enable_camera<R: tauri::Runtime>(webview: &tauri::Webview<R>) {
    let _ = webview.with_webview(|platform| {
        use webkit2gtk::{SettingsExt, WebViewExt};
        if let Some(settings) = WebViewExt::settings(&platform.inner()) {
            settings.set_enable_media_stream(true);
        }
    });
}

/// The other platforms' webviews allow the camera already.
#[cfg(not(target_os = "linux"))]
fn enable_camera<R: tauri::Runtime>(_webview: &tauri::Webview<R>) {}
