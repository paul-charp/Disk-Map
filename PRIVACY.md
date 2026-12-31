# Privacy policy

Last updated: 2026-12-31. Applies to Diskmap 0.2.0 and later, installed and portable.

Diskmap is a local desktop app. It has no account, telemetry, analytics, crash reporting or ads. The maintainer receives no scan data: file names, paths, sizes, snapshots, reports and logs are never uploaded.

## What it reads

A scan reads file and folder names, sizes, timestamps and attributes below the folder you choose, plus the size and free space of the volume. It does not open your files or use their contents.

## What it stores

Everything stays on your computer, unencrypted.

| Build | Settings | Data |
| --- | --- | --- |
| Installed | `%APPDATA%\diskmap\diskmap.toml` | `%LOCALAPPDATA%\diskmap\data\` |
| Portable | `diskmap.toml` next to the exe | `data\` next to the exe |

| Item | Contents | Default retention | Control |
| --- | --- | --- | --- |
| Settings (`diskmap.toml`) | Preferences, file classes, saved filters, pinned folders, scheduled folders, recent scans (path, size, time) | Until changed; the 8 most recent scans | Settings, or edit or delete the file |
| Snapshots (`snapshots\`) | Paths, sizes, timestamps and attributes of every scanned file and folder | Saved after each full scan; the newest 5 automatic ones per scanned root; those marked Keep or saved by hand until deleted | Settings, Scan: Auto snapshot, Keep snapshots. Settings, Snapshots: Delete, Delete unkept |
| Timeline (`timeline\`) | Paths, sizes and file counts of the main folders | Written after each full scan; one point per day for 90 days, one per week up to a year, then one per month without end | Delete the folder |
| Reports (`reports.jsonl`) | Scheduled runs: root, total size, folders that changed most | Until deleted | Delete the file |
| Log (`diskmap.log`, `diskmap.log.1`) | Scans, updates and errors; can contain paths | About 1 MB per file, 2 files | Delete the files; Clear in the Output panel empties the panel only |

- Colour tags are kept in memory and are gone when the tab or the app closes.
- Exports (CSV, JSON) are written only when you ask, where you choose.
- The WebView2 runtime that draws the window keeps its own cache in `%LOCALAPPDATA%\dev.diskmap.app\`.
- The registry (`HKCU\Software`) holds the install folder, the notification name and, from 0.3.0, the Explorer menu entries. No scan data.

### Deleting everything

- Installed: uninstall from Windows Settings, Apps, and tick "Delete the application data". Without it, settings and data are kept.
- Portable: delete the exe, `diskmap.toml`, `data\` and `%LOCALAPPDATA%\dev.diskmap.app\`.
- Turn off Settings, Schedule before removing the app: the uninstaller does not delete the scheduled task.

## Administrator rights and MFT scans

Diskmap runs without administrator rights. They are used only when you start it as administrator, choose Elevate, or apply an Elevated schedule, each after a Windows prompt. An Elevated schedule then runs with them each time without asking again.

With administrator rights it can read the NTFS master file table (MFT) directly. The volume is opened read-only and the same metadata is used: names, sizes, timestamps and attributes. NTFS keeps the contents of very small files inside these records; Diskmap discards them and never stores them. An MFT scan can list files your account could not list otherwise, including those of other users of the computer; their names and sizes are then in your snapshots and timeline. To avoid this, set Settings, Scan, Backend to Walk and run without administrator rights.

## Scheduled scans

Off by default. Settings, Schedule creates the Windows Task Scheduler task `diskmap\Snapshot`, which scans the folders you chose daily or weekly, writes a timeline point, a report and log lines, and shows a local notification that can contain a folder path. Turning the schedule off deletes the task. Scheduled runs do not use the network, unless a folder you chose is on a network drive.

## Network

| Connection | When | Control |
| --- | --- | --- |
| Update check: downloads a version file from GitHub releases | At startup, and on Check now | Settings, About: Auto check (on by default) |
| Update download, from GitHub releases | Only when you choose Install | Do not choose Install |
| WebView2 download, from Microsoft | During setup, only if the runtime is missing | Install WebView2 beforehand |

- These requests carry no scan data and no identifier made by Diskmap. As with any web request, GitHub or Microsoft sees your IP address and standard request headers. See the [GitHub privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement) and the [Microsoft privacy statement](https://privacy.microsoft.com/privacystatement).
- WebView2 is a Microsoft component with its own updates and diagnostics, governed by your Windows settings and Microsoft's privacy statement.
- Links (repository, issues, releases) open in your browser when you click them.
- Scanning a network drive exchanges file metadata with that server.

## Safeguards

- Installed builds store data in your Windows user profile, protected by its file permissions. Portable builds rely on the permissions of the folder you put them in.
- Updates are downloaded over HTTPS and installed only if their signature matches the key built into the app.
- The interface loads no remote content.
- The source code is public, so all of this can be checked: <https://github.com/paul-charp/Disk-Map>.

Snapshots, reports, exports and logs can reveal file names. Review them before you share them, for example in a bug report.

## Changes and contact

Changes to this policy are made in this file; its history is public in the repository. Questions: <https://github.com/paul-charp/Disk-Map/issues> (public, so leave out personal data).
