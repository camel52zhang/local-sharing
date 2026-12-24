// Windows Job Object：把主进程自身加入带 KILL_ON_JOB_CLOSE 的 Job。
//
// 机理：主进程加入 Job 后，它派生的所有子进程（node sidecar 及其任何孙进程）
// 会自动继承 Job 成员身份。Job 句柄保持打开直到主进程终止；无论正常退出、
// taskkill /F 强杀还是崩溃，OS 关闭最后一个句柄时会自动终止 Job 内全部进程，
// 从而根治「主进程被强杀后孤儿 node.exe 锁住安装目录文件与 38080 端口」的问题
// （覆盖安装 / updater 自动更新覆盖 node.exe 时尤为关键）。
//
// 注意：绑定的是主进程本身，而非只绑定子进程句柄——后者无法覆盖孙进程，
// 且主进程被强杀时仍需依赖外部清理。

#[cfg(windows)]
pub fn bind_current_process_to_job() {
    use std::mem::{size_of, zeroed};
    use std::sync::OnceLock;
    use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, HANDLE};
    use windows_sys::Win32::System::Threading::GetCurrentProcess;
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, SetInformationJobObject,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        JobObjectExtendedLimitInformation,
    };

    // 必须保持打开直到进程终止：静态持有，绝不 CloseHandle（见文件头机理说明）
    static JOB_HANDLE: OnceLock<HANDLE> = OnceLock::new();

    unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if job == 0 {
            eprintln!(
                "[job] 警告: CreateJobObjectW 失败 (GetLastError={})，跳过 Job 绑定",
                GetLastError()
            );
            return;
        }

        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = zeroed();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            std::ptr::addr_of!(info).cast(),
            size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        ) == 0
        {
            eprintln!(
                "[job] 警告: SetInformationJobObject(KILL_ON_JOB_CLOSE) 失败 (GetLastError={})，跳过 Job 绑定",
                GetLastError()
            );
            let _ = CloseHandle(job);
            return;
        }

        // 把主进程自身加入 Job；此后 spawn 的 sidecar 自动继承成员身份
        if AssignProcessToJobObject(job, GetCurrentProcess()) == 0 {
            eprintln!(
                "[job] 警告: AssignProcessToJobObject 失败 (GetLastError={})，跳过 Job 绑定（宿主可能已限制嵌套 Job）",
                GetLastError()
            );
            let _ = CloseHandle(job);
            return;
        }

        let _ = JOB_HANDLE.set(job); // 保持句柄打开直到进程结束；失败也仅表示已存在句柄
    }
}

#[cfg(not(windows))]
#[allow(dead_code)]
pub fn bind_current_process_to_job() {
    // 非 Windows 目标无需 Job Object，空实现
}
