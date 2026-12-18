# CalebsGym on your laptop

Budget **$0 in additional recurring fees** for the local stack and a qualifying Tailscale Personal account. Use an existing encrypted drive for off-laptop copies. Docker Desktop is free for personal use subject to its license. [Docker Desktop terms](https://www.docker.com/legal/docker-subscription-service-agreement/) · [Tailscale pricing](https://tailscale.com/pricing)

## 1. Install

- **Linux** — Install Docker Engine and the Compose plugin (2.24.4 or newer). Enable the Docker service with `sudo systemctl enable --now docker` on systemd. Follow Docker’s instructions for running as your normal user. Docker group membership grants root-equivalent access. [Docker Engine](https://docs.docker.com/engine/install/) · [Linux post-install](https://docs.docker.com/engine/install/linux-postinstall/)
- **Windows** — In administrator PowerShell run `wsl --install -d Ubuntu` and restart if prompted. Install Docker Desktop with its WSL 2 engine. Enable **Start Docker Desktop when you sign in** and **Settings → Resources → WSL Integration → Ubuntu**. Run the commands below in the Ubuntu terminal and keep the checkout and data on the Ubuntu filesystem. Docker Desktop starts after Windows sign-in. [Docker WSL 2 setup](https://docs.docker.com/desktop/features/wsl/)

On Ubuntu or Debian install the command-line prerequisites. Other Linux distributions can use their package manager for the same tools.

```sh
sudo apt update && sudo apt install git curl openssl gnupg util-linux
cd ~
umask 022
git clone --branch personal-hq/fitness-coach-kickoff https://github.com/GresswellGuru/CalebsGym.git
cd CalebsGym
git log -1 --oneline
```

Use a reviewed branch commit. The installer builds the fork from that checkout, tags the images by commit and checks the web proxy and writable API store. The first build downloads dependencies. Repeat the same install command to recover an interrupted installation. The default HTTP listener is laptop loopback on port 8741. On a current Docker Engine, other devices reach it only through an explicitly configured proxy. Use Docker Engine 28 or newer for its corrected loopback isolation.

**For Android sync**, install Tailscale on the laptop and phone and sign both in to your own tailnet. Confirm its access policy allows only your intended devices to reach this laptop. On Windows run Tailscale on the Windows host. If you already configured CalebsGym's private Serve endpoint, run only `tailscale serve status` to read its URL. For a new endpoint when port 443 is free, run this in the laptop host terminal:

```sh
tailscale serve --bg http://127.0.0.1:8741
tailscale serve status
```

HTTPS and MagicDNS may require one-time confirmation. Copy the exact HTTPS URL Serve displays, without its trailing slash. The certificate name may be visible in public certificate transparency logs, so choose a generic laptop name. Serve is tailnet-only. Keep Funnel off. Run this in Linux or Ubuntu WSL, substituting the copied URL:

```sh
CALEBS_ORIGIN=https://your-laptop.your-tailnet.ts.net ./scripts/laptop/gym install
```

If CalebsGym already has a private Serve endpoint on a non-default HTTPS port, keep that port in the URL. For example, for port 8444 run:

```sh
CALEBS_ORIGIN=https://your-laptop.your-tailnet.ts.net:8444 ./scripts/laptop/gym install
```

Use the same URL in the browser and when pairing Android. The installer saves the full origin in `ORIGIN` and only the DNS hostname in `RP_ID`. An explicit port 443 is omitted from the saved origin, as it is in browsers. The external HTTPS port is independent of the Docker loopback port, which defaults to 8741.

If the installer rejected your URL before setup, pull the fix with `git pull --ff-only origin personal-hq/fitness-coach-kickoff` from that branch and rerun the install command with the same private URL. Reuse the same `CALEBS_HOME` and `CALEBS_PORT` if you set them originally. Leave the existing Serve endpoint and instance directory in place. If an earlier attempt already saved `app.env`, retry uses that configuration and preserves the data and backup key.

For a laptop-only trial, run `./scripts/laptop/gym install` and open `http://localhost:8741` on the laptop. Choose the eventual HTTPS origin before creating a real account because passkeys bind to the hostname. [Tailscale Serve](https://tailscale.com/kb/1312/serve)

## 2. Create the account

1. Open the configured URL on the laptop, create the owner account with a passkey and verify you can sign back in. Keep a second passkey on a recovery device or configure an independent recovery method before adding personal records. The first account is the administrator. Bootstrap allows signup, so do this on laptop loopback or the owner-only tailnet.
2. Run `./scripts/laptop/gym seal` immediately. New signups now require an invitation and guest mode is off. For passkey-only operation set `PASSWORD_LOGIN=0` in `~/.local/share/calebsgym/app.env` and run `./scripts/laptop/gym install` after proving the recovery method.
3. Check `./scripts/laptop/gym status`. Use `./scripts/laptop/gym logs` locally if startup fails. Keep the logs private.

## 3. Connect Android and verify sync

1. Keep the acceptance profile on its current installation until you have exported it through **Settings → Data & backup** and checked the file can be read. Use **Export with photos & videos** if it contains attachments. Use a fresh Android user profile or a fresh separately packaged CalebsGym build for the clean profile if available. Keep the established test app and its data intact. If only the existing installed APK is available and it already contains records, rehearse the change with a separate synthetic profile first. A never-paired local profile can seed an empty account with its existing data. A fresh server account alone therefore does not guarantee a clean phone transition.
2. Open CalebsGym in the laptop browser and choose **Settings → Account → Pair the mobile app**. Confirm your identity, then on Android open **Connect to my server** under **Settings → Account** (or the first-launch choice). Enter the tailnet HTTPS URL and the one-time five-minute pairing code. Pairing installs a session credential for that account. If you see an import/merge prompt during a clean transition, cancel and confirm the state of both profiles before continuing.
3. Keep Tailscale connected on the phone and log a synthetic record. Under **Settings → Account → Server & sync**, check sync status, then view the same record in the browser. Test Wi-Fi to mobile data with the same URL. A change of Wi-Fi or laptop IP does not require a new pairing while the tailnet hostname, account and session remain valid.
4. Put the laptop to sleep, add a synthetic record offline, force-stop and reopen the app, and verify the record is still present. Wake the laptop and bring the app to the foreground. Check that pending sync clears and the browser receives exactly one copy. Leave the phone paired during ordinary outages. If the token has expired or was revoked, pair to the same account to merge kept changes.
5. For a clean personal start, confirm both the new Android profile and the personal server account are empty before testing Health Connect permissions. Keep a privately stored copy of the test export. Avoid Android **Clear storage**, uninstall, **Reset everything**, or importing a file over an existing profile during the transition. The [Android trial](android-acceptance.md) has the exact test fixture and APK identifiers. [Upstream pairing and durability](../MOBILE.md#connecting-to-a-server)

## 4. Back up and prove recovery

See [Backup, recovery and maintenance](laptop-maintenance.md) for automatic scheduling on each OS, a clean restore drill, and update/rollback commands. Enable phone auto-backups separately if desired. Laptop snapshots include the last synced phone data.

## 5. Personal HQ

Use the [connector preparation and acceptance guide](personal-hq-connection.md) after private Android sync and recovery are proven. The laptop stack starts without a tunnel or public connector.

## Physical laptop acceptance

- [ ] Verify the configured URL in a normal laptop browser, reject signup without an invitation, and test account recovery.
- [ ] Reboot and sign in where applicable. Verify the containers and private HTTPS proxy resume without opening a terminal.
- [ ] Confirm the server is inaccessible from a device outside the tailnet. Check phone Wi-Fi, cellular, airplane mode, force-stop, sleep/wake, one-copy reconciliation, and a revoked pairing.
- [ ] Verify an isolated clean personal profile can be prepared while the acceptance app and its export remain readable.
- [ ] Verify a scheduled backup after a missed day and restore the latest encrypted archive into an isolated instance. Check account, workouts, activity, custom media, goals, clinic rules, check-ins and history. Verify latest phone-only work remains identifiable as pending.
- [ ] Rehearse an update and rollback with synthetic data. Verify old reads and account access, then reconcile phone edits under owner control.
- [ ] Health Connect daily health reads are owner-confirmed. Check actual sport mapping, times and deduplication when suitable records exist. Live ChatGPT, Project OAuth, scope and approvals remain separate gates.
