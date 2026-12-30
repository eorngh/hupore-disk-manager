# Measurement evidence and reproducible NTFS lab

All observations below use the official pinned Agentdisk 0.4.2 engine on one Windows PC. Values are anonymized. No real project path, original media, credentials, transcripts or user file contents are included.

| Case | Logical bytes | Allocated estimate | Physical reclaim estimate |
| --- | ---: | ---: | ---: |
| Selected cache, actual metadata | 7,586,897,425 | 7,673,225,216 | 11,554,816 |
| Selected synthetic NTFS project, initially | 196,608 | 131,072 | 65,536 |
| Same synthetic project, exterior staging hardlink observed | 196,608 | 131,072 | 0 |

The first row explains why a 7.59 GB cache may offer only about 11.6 MB estimated potential reclaim (decimal units). It was not removed to obtain this number. The synthetic fixture's external link was observed through local hardlink metadata when a sync staging link appeared; it was not removed or changed. Neither result is a measured post-deletion gain or universal coverage guarantee. Compression, permission failures, link topology, changes after scanning and other processes can affect estimates.

## Reproduce the link principle without cloud synchronization

This independent lab uses invented bytes and intentionally creates only small files (128 KiB physical payload). It does not remove anything or access existing projects. Choose an existing ordinary development directory on a local NTFS volume you own, not a cloud sync location. The example uses `D:\Dev` as a placeholder, not a real project path. First follow README to manually obtain and check the separate upstream executable. Run from the source/package folder with PowerShell.

```powershell
$base = Join-Path 'D:\Dev' ('Hupore-NtfsLab-' + (Get-Date -Format yyyyMMdd-HHmmss))
if (Test-Path -LiteralPath $base) { throw 'Choose a new lab folder' }
$p = Join-Path $base 'project'
$o = Join-Path $base 'outside'
New-Item -ItemType Directory -Path $p,$o | Out-Null

$bytes = New-Object byte[] 65536
(New-Object Random 123).NextBytes($bytes)
$f = Join-Path $p 'shared.dat'
$u = Join-Path $p 'unique.dat'
[IO.File]::WriteAllBytes($f,$bytes)
New-Item -ItemType HardLink -Path (Join-Path $p 'same.dat') -Target $f | Out-Null
New-Item -ItemType HardLink -Path (Join-Path $o 'external.dat') -Target $f | Out-Null
[IO.File]::WriteAllBytes($u,$bytes)

$agentdisk = '.\vendor\agentdisk\agentdisk.exe'
& $agentdisk --version
& $agentdisk size $p --json --threads 2

New-Item -ItemType HardLink -Path (Join-Path $o 'unique-external.dat') -Target $u | Out-Null
& $agentdisk size $p --json --threads 2
fsutil hardlink list $u
```

Expect unchanged logical size 196,608; on an ordinary uncompressed NTFS layout like the verified fixture, allocation estimate 131,072 and reclaim estimate 65,536 then 0. Other allocation/compression or concurrent link behavior may differ; report observed results instead of claiming expected numbers. This documented example is a separate non-cloud reproduction, not a new benchmark run. Leave the lab for inspection; the example intentionally contains no destructive command.

## Independent cleanup fixture scope

The packaged source has `synthetic-cleanup.cjs`, an isolated self-test that creates its own synthetic fixture, validates file identity/hash, owned manifest/closed state, approval generation and links, removes at most one eligible synthetic file through its test rule, rejects protected/changed/shared/unlisted or stale items, verifies idempotency, then tears down only fixture items it created. No arbitrary user path can be supplied. No HTTP/MCP cleanup endpoint exists and this must never be used as a production cleanup feature.

Source-only staging regression passed 21/23 test cases, 2 real-upstream-dependent tests skipped because this tree intentionally excludes the binary; no failures. See [verification](RELEASE-CHECKS.md) for exact scope.
