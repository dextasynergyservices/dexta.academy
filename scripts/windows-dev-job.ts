import { dlopen, ptr } from "bun:ffi";

// The launcher owns the only handle. Even abrupt terminal closure releases
// the job and stops its descendants, including orphaned Nest watch children.
export function containDevProcesses() {
	const { symbols: win } = dlopen("kernel32.dll", {
		SetConsoleCtrlHandler: { args: ["ptr", "i32"], returns: "i32" },
		CreateJobObjectW: { args: ["ptr", "ptr"], returns: "ptr" },
		SetInformationJobObject: {
			args: ["ptr", "u32", "ptr", "u32"],
			returns: "i32",
		},
		GetCurrentProcess: { args: [], returns: "i64" },
		AssignProcessToJobObject: { args: ["ptr", "i64"], returns: "i32" },
	});
	// A terminal or wrapper can pass its ignore-Ctrl+C flag to child processes.
	win.SetConsoleCtrlHandler(null, 0);
	const job = win.CreateJobObjectW(null, null);
	if (!job) throw Error("Cannot create the Windows development job.");
	// 64-bit JOBOBJECT_EXTENDED_LIMIT_INFORMATION.BasicLimitInformation.LimitFlags
	const limits = Buffer.alloc(144);
	limits.writeUInt32LE(0x2000, 16); // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
	if (
		!win.SetInformationJobObject(job, 9, ptr(limits), limits.length) ||
		!win.AssignProcessToJobObject(job, win.GetCurrentProcess())
	) {
		throw Error("Windows could not isolate the development processes.");
	}
}
