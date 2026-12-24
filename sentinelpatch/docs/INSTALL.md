# Install and remove the agent

You need administrator rights and an enrolment code from **Add devices**. The agent asks for the code, because other people on the computer could see it on the command line. For scripts, use `--code-file FILE`.

## Windows 10, 11 and Server

```powershell
msiexec /i sentinelpatch-agent-windows-amd64.msi /qn
& "$env:ProgramFiles\SentinelPatch\sentinelpatch-agent.exe" enrol --server https://your-service
```

The agent is listed as **SentinelPatch Agent** in Installed apps. It has two services:

- **SentinelPatch Agent** runs as Local Service, not as an administrator. It is the only part that uses the network.
- **SentinelPatch Update Check** runs as the system, because Windows Update answers only administrators. It asks which updates are missing, every four hours, and saves the list under `HKLM\SOFTWARE\SentinelPatch`, which the agent can only read. It makes no connections of its own, takes no instructions and installs nothing.

 The log is `C:\ProgramData\SentinelPatch\agent.log`.

Remove it from Installed apps, or:

```powershell
msiexec /x sentinelpatch-agent-windows-amd64.msi /qn
```

There is no MSI for Windows on Arm yet, only the program.

## macOS

```
sudo installer -pkg sentinelpatch-agent-darwin-arm64.pkg -target /
sudo /usr/local/bin/sentinelpatch-agent enrol --server https://your-service
```

Use `darwin-amd64` on Intel Macs. Remove it with:

```
sudo /usr/local/sentinelpatch/uninstall.sh
```

## Linux

```
sudo apt install ./sentinelpatch-agent-linux-amd64.deb     # Debian, Ubuntu
sudo dnf install ./sentinelpatch-agent-linux-amd64.rpm     # Red Hat, Fedora
sudo sentinelpatch-agent enrol --server https://your-service
```

Remove it with `sudo apt purge sentinelpatch-agent` or `sudo rpm -e sentinelpatch-agent`.

## Commands

| Command | What it does |
|---|---|
| `status` | Shows the server, certificate and last check |
| `collect` | Prints what would be sent. Sends nothing. |
| `report` | Sends a check now |
| `update --check` | Looks for a newer signed version |
| `update` | Installs it after checking its signature |
| `rotate` | Renews the certificate now |
| `unenrol` | Ends this device's identity |

## Check a download

`release.json` lists the SHA-256 of each file, and `release.json.sig` is its signature. The agent checks both before it updates itself.

## Limited rights

Some settings can be read only by an administrator. The agent then reports **unknown**, which never counts as a pass. A person can record the answer in the readiness pages.
