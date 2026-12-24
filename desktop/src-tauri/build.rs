fn main() {
    // Tauri 默认构建即会把 WebView2 loader 一并打包；本客户端采用
    // webviewInstallMode = downloadBootstrapper，目标机缺 WebView2 时自动下载，
    // 因此无需手动复制 WebView2Loader.dll。
    //
    // 声明应用自定义命令生成 __app-acl__ 权限清单：前端由远程 URL（http://127.0.0.1 动态端口）
    // 加载，Tauri 2.11+ 对非本地来源的自定义 command 强制校验 ACL，
    // 需在 capabilities/remote-ipc.json 显式授予 allow-check-update / allow-install-update。
    let attributes = tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["check_update", "install_update"]),
    );
    tauri_build::try_build(attributes).expect("failed to run tauri-build");
}
