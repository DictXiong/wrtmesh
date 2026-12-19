# wrtmesh

wrtmesh provides OpenWrt multi-AP roaming assistance, station inventory and
topology.

## Install or upgrade

On stock OpenWrt 25.12.0, upgrade to **v6.5.5 or later**. Its ucode
interpreter cannot load the Mesh service in the v6.5.4 release.

Use the signed noarch APK and matching public key from
[Releases](https://github.com/DictXiong/wrtmesh/releases) or build the
package from this tree with the SDK. On APK-based OpenWrt, install the
verified public key in `/etc/apk/keys` and use the downloaded filename.

```sh
apk add ./wrtmesh-6.5.6-r1.apk
ubus -t 20 wait_for wrtmesh
ubus call wrtmesh status
```

Package upgrades preserve local configuration in `/etc/config/wrtmesh` and
`/etc/config/wrtmesh_peers`. Firmware sysupgrade also preserves these files when
settings are retained.

The APK provides **Network → Mesh** and the **Mesh** section of **Status →
Overview**. The latter uses LuCI's status include loader and belongs to the
package. After installing or removing the APK, reload any already-open LuCI
tabs. To remove an installation that replaced the legacy roaming package,
run `apk del wrtmesh xr-roaming` to clear both possible APK world entries.
Firmware that shipped the former Overview patch needs a firmware upgrade to
remove that embedded integration.

For firmware or SDK builds, add this repository as an OpenWrt feed, install
the `wrtmesh` feed entry and select `CONFIG_PACKAGE_wrtmesh=y` (image) or `=m`
(APK). The package depends on `luci-mod-status` for the Overview loader.
The Mesh pages use LuCI's native host hints, including DHCP reservations.
On stock LuCI, unnamed clients show an IP address or `?`. Firmware with
vendor hints can also show the manufacturer. Neither MaoFan nor a separate
client naming package is required.

The roaming worker uses shell and jq. `hostapd-utils` supplies the standard
`/usr/sbin/hostapd_cli`; no private binary or historical binary hash is carried
in this package. Use a matched, tested firmware/package set. The supported
server is the C7 hostapd implementation with one ubus object per MLD and
per-link control sockets. A successful APK installation alone does not prove
compatibility with another hostapd or firmware version. Runtime collection
strictly validates socket status, link identity and neighbor-report contents.

## LuCI Mesh

Open **Network → Mesh** to discover, add, edit or remove peers. Discovery uses
OpenWrt's `umdns` on the management LAN. A node can also be entered manually by
LAN IPv4 address and bridge MAC. Verify that identity before saving.
Enroll peers on both devices to exchange station and topology snapshots.

In each peer, select the SSIDs allowed to use roaming assistance. Required local
workers are prepared automatically. The UI needs neither profile IDs nor BSSID
lists. Leave every SSID unchecked to exchange only station and topology data.
BSSIDs and MLO links are learned from the peer and refreshed automatically.
Only exact SSID matches with compatible reported wireless security are used.
SSID names preserve case, Unicode and whitespace; they are not normalized.
Multiple radios using the same local network and security can share an SSID.
Conflicting same-name configurations are reported as ambiguous.

The list includes previously provisioned peers. LuCI stores additions and
per-peer SSID selections in `/etc/config/wrtmesh_peers`; local collector settings
are stored in `/etc/config/wrtmesh`. Internal UCI worker names are generated or
reused automatically and do not need to match between nodes. A peer removal
also masks an older provisioned entry with the same bridge MAC.

The observer samples associated, authorized Wi-Fi stations via hostapd and
uses netifd, ARP and bridge forwarding tables for topology. When possible, the
map labels the bridge, local port and peer-side port. Forwarding data can point
through a switch, and entries age out. The map shows unknown ports when the
available evidence is incomplete. PPP dial-up next hops are omitted.

On stock OpenWrt the observer gets client addresses from the neighbour
table and names and addresses from local DHCP leases. On firmware with
`client-hints`, it also reads LuCI's cached host hints once per sample
with connected clients. It shares the preferred hostname and one address
per family for each associated station with configured peers. This lets a
bridged AP report a guest's current address even when an old LAN neighbour
entry remains. Missing hints fall back to the usual local sources. MaoFan
device labels stay local.

The **Mesh** section in Overview shows the topology and a compact remote
client table ordered by access node. Host/IP, SSID/node, client MAC, signal and
link rates are visible without opening client details. The host column uses the station
name or a LuCI hostname found through the MLD, station or link MACs. It falls
back to a vendor hint when available, then IPv4, IPv6 or `?`. The MAC stays
visible. Node snapshot freshness and failure notices
are separate from the table. During roaming, overlapping fresh records are
shown once using the freshest observation when a reliable identity matches.
Links from different APs are never combined. The native wireless table continues
to show stations associated with the local AP.

**Network → Mesh** uses the same compact client table and adds the reported
wireless interface beside each SSID/node. Each client occupies one row, including
MLO clients. Signal bars accompany RSSI in dBm. The arrows show negotiated link
rates in Mbps from the client's perspective. ↓ means client download (AP TX)
and ↑ means client upload (AP RX). Actual throughput depends on traffic and
radio conditions. Missing or invalid measurements appear as `—`.

**Average traffic** uses the same arrows for measured traffic. Each AP compares
the station byte counters in two consecutive snapshots, normally 30 seconds
apart. Hover over a rate to see its sampling interval. The counters include
local transfers and link overhead. MLO links share one station total, and
devices behind a WDS peer share that peer's rate. A new association or a
counter reset needs another sample. Older peers can omit these rates. The
column stays hidden until at least one peer reports a valid measurement.

The dashboard, Overview and Mesh views use the active theme's palette and
adapt to the available width. On MaoFan, the dashboard fits the Mesh card to
the same column as the wireless networks. On narrow screens the topology
stacks vertically and each client keeps its signal and rates in view.

**SSID roaming assistance** groups the existing peer states by SSID. The local
radio summary appears once, with each peer's own summary beside its status.
Band and channel come from current AP neighbor reports, deduplicated by BSSID;
distinct BSSIDs on the same band/channel show a count. Expired or unavailable
reports are marked, and unknown operating classes do not imply a guessed band.
These reports do not identify MLO membership or remote interface/link IDs, so
the summary does not infer them from report counts or client observations.

The observer runs on a 30-second schedule. After 95 seconds without a new
revision, the last snapshot stops contributing station and topology data.
Overview shows when each node was last observed and distinguishes fresh
empty snapshots from stale data, unreachable nodes, and denied requests.
It caps the local inventory at 15 peers and each node snapshot at 256
stations. Discovery advertises only the service. The HTTP
identity response includes the bridge MAC, node name and available roaming
metadata. Station and topology responses require a registered source IPv4
address on the management LAN. Local peer edits go through LuCI's authenticated
RPC interface. Use the existing firewall policy to isolate the management LAN.

Under **Network → Mesh → Mesh transport**, **Force HTTPS for Mesh peers** sends
peer requests directly to HTTPS on port 443. It is off by default. In that mode
requests start with HTTP and can follow one HTTPS redirect to the same address
and resource on port 443. Both modes accept the peer's existing HTTPS certificate
without certificate validation. HTTPS encrypts the exchange against passive
observation. Peer IP/MAC checks on the management LAN remain in place.

## SSID roaming

Open **Network → Mesh**, add a peer and select its roaming SSIDs. The choices
come from actual local AP `wifi-iface` sections. There are no main/guest/IoT
presets. New peer settings automatically create or enable the necessary local
controllers. The local wireless list offers an optional settings dialog;
check/expiry timers are under **Advanced settings**. Wireless SSIDs, passwords,
VLANs and FT belong to LuCI's standard **Network → Wireless** settings.

The Mesh page shows one status per peer and selected SSID. **Roaming enabled**
means current neighbor information has been validated, synchronized and applied
to the local hostapd object. Status is derived from worker application evidence
matching the current report generation; a selected checkbox or an online peer
alone never produces this state. Pending, expired, identity mismatch, unavailable
AP, incompatible security and unsupported older-peer states have distinct
reasons and update times.

Automatic candidate acceptance requires the configured peer IP to match its
bridge MAC in the management LAN neighbor cache as well as its HTTP identity.
Missing/incomplete or conflicting ARP evidence keeps the relationship pending
or rejects it. The observer reuses its existing neighbor dump; it does not
flood the network with discovery probes. Matching IP/MAC is input validation,
not cryptographic authentication. Peer traffic remains plaintext and cannot
write local configuration. Passwords, keys and credential hashes are never
exchanged. Reported security metadata is a whitelist of nonsecret settings;
it cannot prove that credentials are identical.

Candidate reports ride the existing bounded Mesh snapshots. Radio/link changes
update the candidate list without new per-SSID HTTP polling or repeated full
local NR collection. Expired, disabled, conflicting or identity-mismatched
sources are withdrawn. Each source worker retains its own publication revision
and age so an active observer cannot keep a frozen publisher fresh. The
receiving worker independently validates reports, recomputes their digest and
rejects a changed payload under an unchanged publication revision.

At most seventeen local controllers and fifteen peers are supported. Each
peer/SSID can contribute at most three distinct link reports. Explicit local
interface mapping comes from netifd and hostapd; ambiguous mappings are
rejected. Historical typed `config roaming` sections remain supported, but
users no longer choose or coordinate their internal IDs. Unsupported older
peers retain station/topology display where possible; automatic SSID roaming
shows that a peer upgrade is needed. Migrated pinned legacy relationships
continue to use their earlier bounded protocol.

### Local readiness and wireless settings

The local AP cards separate the wrtmesh worker switch from wireless configuration,
available hostapd APIs, and confirmed runtime operation. Ready requires an enabled
worker and confirmed neighbor-report operation on its mapped interfaces. Missing
methods, old status fields, failed inspection or ambiguous mappings remain unknown;
a configured flag alone never proves that it is active. Missing APIs after a
successful method enumeration are shown as unsupported. Beacon measurement, BSS
Transition and FT are optional. wrtmesh does not send BTM steering requests or set
up FT keys or a Mobility Domain. Existing strict collector compatibility is checked
separately; this view does not extend a driver's or worker's capabilities.

**Recheck readiness** reads local configuration flag metadata and existing runtime
or fresh local report evidence. It does not call management-enable or neighbor-list
methods with side effects, and it is not added to the background polling cycle.
No package-name, board, interface suffix or EAP-feature guess determines k/v/r
support. Read-only configuration is marked when it can be identified; an ordinary
file is not proof that a configuration is outside declarative management.

**Enable neighbor reports** is available only with confirmed API support and normal
LuCI wireless read/write permission. It previews the exact local AP/SSID and stages
only `wireless.<section>.rrm_neighbor_report=1` through the normal session UCI API.
It preserves the k aggregate default, Beacon, BTM, FT, security, radios and network
membership. Existing pending or unsaved wireless edits block staging. Other local
edits are not flushed. Save does not commit configuration or reload wireless.
The standard LuCI changes dialog lists all pending session changes; applying is a
separate user action with the usual rollback flow and can briefly disconnect clients.
The UI does not implement its own apply, unchecked apply, confirmation, or revert.

FT and other wireless options stay in **Network → Wireless**. If wireless is managed
declaratively, change its configuration source; wrtmesh adds no Nix-specific protocol
or ownership override. Permission failures or unavailable inspection keep the rest of
the Mesh page usable and provide the standard wireless settings link.

### Declarative provisioning

Starting with 6.4.1, a provisioner can put automatic peer policy in
`/etc/config/wrtmesh`. Each peer needs its management LAN IPv4, bridge MAC,
`option ssid_mode 'auto'` and a `list roam_ssid` for each allowed SSID. Local
`config roaming` sections describe only local collectors; their internal names
do not need to match another node. Do not provision learned BSSIDs.

```uci
config peer 'managed_peer'
        option address '192.168.1.2'
        option bridge_mac '02:00:00:00:00:02'
        option ssid_mode 'auto'
        list roam_ssid 'Home'
```

The provisioner must also enable the local collectors for the selected SSIDs.
LuCI continues to own `/etc/config/wrtmesh_peers`; its per-MAC edits and deletion
markers take precedence over provisioned policy. Keep that file outside the
provisioner's ownership so software installation and configuration deployments
preserve local overrides. An empty SSID selection retains station and topology
exchange without enabling roaming. Both sources use the same cache validation,
IP/MAC checks, expiry rules and hostapd application evidence.

## Behavior

The default schedule is a 30-second local check and heartbeat, and a
300-second strict collection/actual-table audit. Automatic candidates reuse
the observer's 30-second peer snapshots at each worker check; no extra
per-SSID HTTP request is made. The snapshot expires after 95 seconds.
Each automatic neighbor report carries a lifetime of three publisher check
intervals, with a minimum of 125 seconds. This covers four default 30-second
waits (local sampling, peer polling, application and the next worker check)
plus five seconds of scheduling slack. Receivers honor shorter lifetimes
from older peers down to 95 seconds. A fresh snapshot cannot renew a frozen
report revision. Station-count changes do not invalidate AP metadata.

Each worker commits its local report, digest and publication time together in
its private `status.json`. The observer reads the snapshots before
sampling uptime once for all report ages. This keeps each revision paired
with its own timestamp even when a worker publishes during collection.
Local worker evidence expires at three check intervals (90 seconds by
default). The receiving AP applies the separate report lifetime above.
The public v1 `own.json` remains available for legacy peers.

At startup the observer groups local networks once and rechecks worker
snapshots every 250 ms for up to five seconds. It publishes the available
reports even if a worker never becomes ready. An automatic
worker whose first fetch fails checks the shared cache again after at most
eight seconds, then resumes its configured schedule. These startup checks
do not retain withdrawn reports or extend any expiry time.

Migrated pinned peers keep their 60-second fetch and default 180-second
revision expiry. The legacy configuration names one explicit peer per profile
or accepts `peer_mode 'fleet'`, a `peers` list, and shared `config peer` sections
with addresses, bridge identities and old per-profile BSSIDs. Each peer has an
independent revision TTL and cache; the complete fresh union is
installed once per hostapd object. A single AP with no peers is supported.

The fleet is bounded to 16 APs. The matching firmware increases both hostapd
control-reply buffers to 64 KiB so that the validated bounded neighbor list can
be read back without truncation. The private cache is repaired after missing
aggregate files and is discarded if a local BSSID change would alias an old
peer. The original single-peer configuration remains compatible.

Legacy public neighbor JSON remains version 1. Its main endpoint is
`/wrtmesh/own.json`; other legacy endpoints are `/wrtmesh/PROFILE/own.json`.
Only this older path-based protocol needs coordinated profile IDs; the new
Mesh snapshot matches SSIDs directly, regardless of internal worker names. A 404 response permits one fallback to
the predecessor `/xr-roaming/` path; a validated legacy choice is cached.
Timeouts, denied requests and invalid payloads do not trigger fallback.
Peer link counts may differ from the local AP's count, bounded to three and to
the automatically validated per-SSID candidate set, or the old pinned allowlist
for migrated relationships. Legacy HTTP bodies retain their 16 KiB limit;
Mesh snapshots and hostapd control replies remain bounded to 64 KiB.

Metadata uses the same Mesh transport on the management LAN. Peer identity
and BSSID checks validate the report fields.
Keep the metadata endpoint inaccessible from the guest network as part of the
AP's management-input policy. Do not run another neighbor-table controller,
such as usteer or DAWN, against the same hostapd objects.

## Configuration and lifecycle

No ESS profile or peer ships predefined. The procd observer runs independently
of the ESS workers. Set up local profiles and peers in **Network → Mesh**.
Configuration writes use authenticated local RPC methods with separate read
and write ACLs. The plaintext peer endpoint has no configuration operations.

Legacy roaming uses a DHCP address on `lan`/`br-lan.1`. With LuCI-managed peers,
the roaming worker also accepts a static address on `br-lan` or `br-lan.1` and
checks that the target is on the same subnet. The Mesh observer uses the primary
private IPv4 address of the management LAN.

```sh
/etc/init.d/wrtmesh reload
/usr/lib/wrtmesh/helper.sh status main
```

The CLI IDs are internal diagnostic identifiers. `helper.sh profiles` lists
enabled internal workers after validating the complete typed section set,
token bounds and the seventeen-controller limit. Status is read-only
and does not take the worker's exclusive lock. Reload reconciles enabled procd
instances and invalidates configuration caches without restarting wireless.

For a missing neighbor, check the publishing AP first. Its private
`/tmp/wrtmesh-private/mesh/local.json` records why an enabled network was
omitted under `skipped`. For each part in `data.roaming[].parts[]`, match
`envelope.revision` to the worker's `own_report.revision` before comparing
ages. The snapshot's `seen` minus the part's `age` should equal the worker's
`last_success.check` (publication uptime). `sampled_uptime` records the later
status update. On the receiving AP, `/tmp/wrtmesh-private/mesh/peers.json`
keeps the earliest estimated publication time for each source revision in
`report_seen`. A fresh peer snapshot can contain an expired report.

Before a live package upgrade, the pre-install hook stops the old service and
waits for existing old and new worker locks, including profiles absent from the
new configuration. It refuses a symlinked or still-held lock
rather than replacing modules beneath a running worker. Offline rootfs
installation respects `IPKG_INSTROOT` and performs no target service calls.
Package installation does not run `uci-defaults` or commit unrelated UCI edits.

Earlier configurations named `/etc/config/xr_roaming` and `/etc/config/xr_mesh`
are migrated automatically on installation or first service start after a
firmware upgrade. Raw originals are saved with mode 0600 under
`/etc/wrtmesh/migration/roaming.uci` and `peers.uci`; APK `.apk-save` copies have
separate backups. New populated canonical files take precedence. Migration is
idempotent, stages both copies and refuses symlinks or conflicting backups.
The old active files are removed only after their contents have been preserved.
The canonical UCI files survive sysupgrade when settings are retained; the
extra migration archive is not automatically included in sysupgrade backups.

All active configuration, service, library, RPC, frontend and discovery names
use `wrtmesh`. The package keeps only the old read-only HTTP paths and discovery
recognition needed to communicate with earlier nodes, plus the predecessor
package `PROVIDES` entry needed for APK replacement. There is no old local
configuration, service or RPC alias. External configuration generators must
use the new paths and service name when deploying this version.

`/etc/config/wrtmesh` and `/etc/config/wrtmesh_peers` are conffiles. Installed code, the init script and
the `/www/wrtmesh` symlink are package-owned. The symlink targets the RAM
publication directory; private state, published JSON and locks live in `/tmp`
and must not be retained across upgrades.
Historical profile state paths are retained. Other IDs use a `profile-ID`
private directory, keeping arbitrary IDs such as `lock` or `peers` separate
from the main worker's internal files. These internal prefixes do not alter
the public URL or ESS identity.

## Firmware upgrades

Do not copy an entire old `/etc` or `/usr/lib/wrtmesh` over a new image.
Firmware upgrades should preserve configuration and device SSH host keys,
while obtaining runtime code from the new image's package set.

The public package intentionally contains no site inventory, credentials,
factory backup, SSH keys or runtime peer data.

## Local checks

Run the tests as root on Linux, in an isolated build/test environment with
Python 3, jq and the usual POSIX utilities:

```sh
python3 tests/check-wrtmesh-package.py
python3 tests/test-roaming.py
python3 tests/test-mesh.py --c7-rootfs PATH
python3 tests/test-configuration.py --c7-rootfs PATH
python3 tests/test-ssid-policy.py --c7-rootfs PATH
```

The package checker covers unconfigured defaults and lifecycle/lock handling without
calling a real service. The second stages the actual package runtime into
synthetic command/socket fixtures. Supplying `--c7-rootfs PATH` additionally
exercises C7 BusyBox ash and its slim jq through `qemu-aarch64`; without it the
two target-specific checks are explicitly skipped. Root is required because
the helper intentionally validates root ownership of private state.

After building and extracting an APK to a separate directory, add
`--installed-root PATH` to the package checker to verify that its runtime and
RAM symlink match the source. These local checks do not substitute for guarded
live installation and actual hostapd/procd acceptance on the AP.

With Playwright and Chromium installed, run the Overview include loader and
both views in a browser using fixture RPC responses:

```sh
node tests/test-luci-browser.cjs PATH_TO_UNPATCHED_LUCI_FEED
```

Pass an unpacked APK root as a second argument to exercise its installed
copies of the modules. Set `WRTMESH_PLAYWRIGHT` or `WRTMESH_CHROMIUM` to
use a non-default module or browser executable. The harness uses LuCI's
Bootstrap desktop/mobile styles by default. For GlassTheme acceptance, set
`WRTMESH_THEME_ROOT` to the static asset directory containing
`glass/css/cascade.css`. For MaoFan, point it to the directory containing
`maofan/cascade.css` and set `WRTMESH_THEME=maofan`.
Set `WRTMESH_SCREENSHOTS` to an output directory to
capture desktop/mobile Overview and Mesh views with synthetic client data.

Build a standalone signed APK with the checksum-pinned SDK:

```sh
python3 ci/build-package.py --work /tmp/wrtmesh-sdk --output artifacts
```

The tag workflow builds the APK, checks replacement with APK 3 and publishes
the package, public signing key, signed index, checksums and provenance.
