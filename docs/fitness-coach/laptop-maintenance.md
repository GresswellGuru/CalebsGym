# Backup, recovery and maintenance

Run the commands from the CalebsGym checkout in Linux or Ubuntu under WSL. The instance at `~/.local/share/calebsgym` holds the configuration and upstream data directory. The upstream file-backed database, credentials, profile documents, integrations and uploaded media are all under `data/`. The AI provider runtime is disabled. Phone changes still waiting to sync live on the phone.

## Set up once

```sh
cd ~/CalebsGym
./scripts/laptop/gym backup
./scripts/laptop/gym verify /absolute/path/printed/by/backup.tar.gz.gpg
```

The backup briefly stops the API to take a consistent copy, starts it again, encrypts and reads back the archive before publishing it, and then removes archives for this instance older than 30 days. Keep free space for the uncompressed staging data and an encrypted copy. The temporary plaintext is created inside the private instance directory. Use BitLocker, LUKS or equivalent full-disk encryption, including the Windows disk hosting the WSL virtual disk. After sudden power loss, remove abandoned `staging.*` under the instance directory only after verifying that no backup or restore is running. An interrupted archive can leave a hidden `.partial` file in the backup destination.

Keep the generated `~/.local/share/calebsgym/backup.key` separately in a password manager or on an encrypted recovery drive. It opens every backup encrypted with it. Keep a second archive copy off the laptop. For a dedicated, continuously available external directory, create it first and then run `./scripts/laptop/gym backup-dir /absolute/path`. The destination must be available whenever the job runs. If using removable media, avoid a bare mountpoint as the target. Use a dedicated directory inside the mounted filesystem and confirm the mount before a manual backup. By default the job stores snapshots locally and relies on you to arrange an off-device copy. Keep plain phone exports and the recovery key out of sync folders and source control.

**Linux** — run `./scripts/laptop/gym schedule-linux`. The user timer checks once an hour and takes at most one scheduled backup per UTC day, including after a missed day once the user manager starts. For a laptop that should take backups even before sign-in, optionally run `sudo loginctl enable-linger "$USER"`. The backup can retry at the next hour if Docker or the destination was unavailable. Find the unit with `systemctl --user list-timers 'calebsgym-*'` and check errors with `journalctl --user -u 'calebsgym-*.service'`.

**Windows** — run this in PowerShell under the same Windows user who uses Docker Desktop. It creates a background task that checks hourly while that user is signed in. Confirm the WSL distribution name with `wsl --list --quiet`. Adjust only if yours differs.

```powershell
$action = New-ScheduledTaskAction -Execute wsl.exe -Argument '-d Ubuntu -- bash -lc "cd ~/CalebsGym && ./scripts/laptop/gym backup-due >> ~/.local/share/calebsgym/backup.log 2>&1"'
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(10) -RepetitionInterval (New-TimeSpan -Hours 1)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName 'CalebsGym Backup' -Action $action -Trigger $trigger -Settings $settings -User "$env:USERDOMAIN\$env:USERNAME"
```

Check the most recent verified backup date with `./scripts/laptop/gym status`. A sleeping or switched-off laptop cannot make a backup. The scheduled task catches up on its next successful run after Docker is available.

## Restore into a clean instance

1. With synthetic data only, stop the source on that laptop using `./scripts/laptop/gym stop`. On a replacement laptop install the prerequisites and clone the fork first. Check out the recorded backed-up commit before restoring if its images are absent. Record that commit and the listening port with your recovery instructions. Keep the same URL when possible so paired phones and browser passkeys can still find the instance.
2. Keep the archived instance and original credentials in place. Substitute absolute paths to the archive and key:

```sh
export CALEBS_HOME="$HOME/.local/share/calebsgym-recovery"
export CALEBS_KEY=/private/path/to/original/backup.key
./scripts/laptop/gym verify /private/path/to/backup.tar.gz.gpg
./scripts/laptop/gym restore /private/path/to/backup.tar.gz.gpg
./scripts/laptop/gym status
```

3. Enter the same origin in the browser. During a drill, keep Android and other writers offline to avoid accidentally syncing with the clone. Sign in and inspect the records listed in the [acceptance checklist](laptop-quick-start.md#physical-laptop-acceptance). Stop the restored clone before restarting the source. For permanent recovery, securely install the original key as `backup.key` in the recovery instance, and use that instance directory consistently when scheduling. Configure the backup destination and proxy again.
4. After suspected theft or exposure, revoke the lost device in the tailnet and rotate browser/paired sessions and integration credentials after recovery. Older backups can contain active credentials from before revocation. A stale snapshot can also resurrect old records or lose writes. Keep clients offline until you have exported unsynced work and reviewed the two copies. Reconnect one client at a time.

## Update and roll back

Try the selected commit with synthetic data first. For a normal update:

```sh
git pull --ff-only origin personal-hq/fitness-coach-kickoff
./scripts/laptop/gym update
./scripts/laptop/gym status
```

Save the pre-update archive path and the previous commit. The script captures a backup, builds the new commit locally and checks health. Keep old image tags and retain the archive. If the update reaches cutover and fails its startup check, the script attempts to restore the pre-update snapshot and keeps the displaced data in a private `before-restore-*` directory. Images are rebuilt from the corresponding Git commit if missing. The installed release remains fixed until you run an explicit update.

For an intentional rollback, pause phone sync and save any new records first. Then run:

```sh
./scripts/laptop/gym rollback /absolute/path/to/pre-update.tar.gz.gpg
./scripts/laptop/gym status
```

The rollback first archives the currently installed data, then switches both the data and the image release to the selected snapshot. Work after the snapshot’s timestamp stays in that safety archive and the displaced local copy. Restore and rollback inherit the snapshot’s app settings, including invite-only and MCP configuration. Disable any external proxy while changing versions or recovering from corruption. If an update changes the deployment configuration itself, use the matching checkout and restore the snapshot into a clean instance. Keep the backup key and archive even after recovery.
