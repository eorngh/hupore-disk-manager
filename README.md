# Hupore Disk Manager

**Know what you can actually reclaim before your coding agents run out of disk.**

Windows local-first disk capacity dashboard & read-only MCP tools, powered by [Agentdisk](https://github.com/laaielichter/Agentdisk).

[English](#why-hupore) · [한국어](#한국어) · [Measurement lab](BENCHMARK.md) · [Verification](RELEASE-CHECKS.md) · [MIT license](LICENSE)

> **Public beta source candidate · Windows preview.** This is an automatic *discovery and read-only analysis* tool, not an automatic deletion product. No real project files are deleted, moved, compressed or purged. Cleanup behavior is tested only in isolated synthetic fixtures. A second-PC compatibility test and production workflow validation are still pending. Do not expose its local server publicly.

## Why Hupore

One observed cache looked like **7.59 GB**, but Agentdisk reported only **11.6 MB** potentially reclaimable. A synthetic NTFS fixture with an externally added hardlink changed the estimated reclaimable allocation from 65,536 bytes to zero while logical size remained the same. These are metadata estimates, not actual deleted or recovered bytes. [See the evidence and reproduce the fixture](BENCHMARK.md).

Agentdisk supplies the disk measurement engine. Hupore adds a Korean dashboard, explicit project scope, automatic bounded discovery and inspection, a workload capacity estimate, and separate evidence for physical reclaimability versus safe cleanup.

| Dashboard figure | Meaning |
| --- | --- |
| Logical size | Sum of reported file lengths |
| Allocated estimate | Measured/estimated physical allocation |
| Reclaimable estimate | Potential physical space if all eligible references were removed |
| Approved safe cleanup | Separately reviewed scope; unknown in this beta |
| Actually freed | Separately observed before/after difference; unmeasured for real projects |

### What happens automatically

- Approve one project root or one development parent folder in a local console. The server remembers that explicit choice in a private local file. The browser cannot broaden scope.
- While the dashboard server runs, it inspects direct child folders in an approved parent for project markers such as `package.json`, `Cargo.toml`, `pyproject.toml`, `.git`, or supported project files. It does not need to read marker content.
- Its default read-only schedule checks a bounded batch (up to 6 projects) about every 15 minutes. Cache TTL is 30 minutes; incomplete discovery keeps the previous record as **UNKNOWN**, not "deleted". Markers and canonical access scope are rechecked before direct analysis.
- Protected directory/file entries are skipped. A partial inventory lists only observed logical bytes and counts, separately from **unknown whole-project allocated/reclaimable values**. Disjoint folders may share hardlinks; physical totals must not be added blindly.
- Capacity preflight uses current free space of the selected project's volume plus your per-task estimate. Reserve-space deficit and job-space deficit are distinct. It never reserves space or starts a worker.
- Manual scan, plan preview and path-free JSON export are available; no cleanup endpoint or approved/deleted status is invented. Preview tokens expire and do not act as OS locks.

## Requirements and setup

Test environment: one Windows x64 PC, Node.js v24.19.0, upstream Agentdisk v0.4.2 Windows x64. Node.js 24.x is required for this beta; independently installed Node on other systems and other disk formats have not been verified.

This **source** tree does not bundle the Node runtime or upstream executable. Obtain Node from its [official site](https://nodejs.org/) if needed. For full measurement capability, manually obtain the pinned upstream Windows archive from [Agentdisk v0.4.2](https://github.com/laaielichter/Agentdisk/releases/tag/v0.4.2) and verify its SHA-256 using local tools. No installer script, security bypass or automatic download is provided.

Official Windows archive SHA-256:
```text
A00F2FA4976DACAC406A09DC7112638FD52E8647FDB584DDEA8D6C12FC5D4241
```

Place only the matching extracted executable at `vendor/agentdisk/agentdisk.exe` and retain the upstream notices. Check with PowerShell before use:
```powershell
Get-FileHash -LiteralPath .\vendor\agentdisk\agentdisk.exe -Algorithm SHA256
```

Expected executable SHA-256:
```text
C43C57EA35B9528C70D0069A7A5A145CB41FAF4396847E525B25A8E7D1B27412
```

The engine checks file identity, hash and exact version before normal measurement. The archive hash matches the official checksums; the executable was unsigned. Hash validation is not a security audit. A bundled release asset, if later provided, is subject to separate verification and distribution review.

## Quick start

1. Keep the source folder intact in an allowed, non-sensitive development directory. Whole drive roots, user-wide/system/private/sync/backup paths are not supported.
2. Run `Start-DiskManager.bat` in a normal local console. First run: select **R** for one project or **P** for one development parent; review the exact absolute scope and enter **YES** to save local approval. Enter without a scope analyzes only the application folder for that session.
3. Open the loopback address printed by the server (normally `http://127.0.0.1:9478/`). Browse the automatic dashboard, inspect discovered folders, and use **지금 검사** (scan now) or capacity preflight.
4. Stop with Ctrl+C in the console. This is not a background Windows service. Scope changes use `node launch.cjs --configure` in the local console; browser requests cannot edit approval.
5. Keep `local-scopes.json` private and out of Git. It contains local approved paths. Export summary JSON only as needed; paths, accounts and request/plan tokens are excluded from that summary.

The stdio entry point is `node mcp.cjs`. It offers eight read-only tools: status, analyze, plan, fit, explain, automation_status, automation_scan, automation_preflight (each prefixed with `hupore_disk_`). Configure clients manually with explicit local scope/approval; no client auto-registration or production agent hook is included. The HTTP server and MCP session have their own process-local state; MCP requests do not control an independently running dashboard.

### Test locally

With existing Node.js:
```powershell
node --test automation-tests.cjs
```

The source-only suite skips two upstream-engine checks if the separate executable is absent. With a matching executable, those checks must run and pass; a wrong executable is not treated as an allowed skip. The tests create a private small synthetic fixture in the app directory and tear down only their own files; do not run them on application userdata or cloud-synced staging. Explicit isolated cleanup test: `node synthetic-cleanup.cjs` (synthetic-only, no arbitrary path parameter). This self-test is not available as a product cleanup endpoint.

## Trust and limitations

- Real metadata, synthetic input and unknown provenance are distinguished. Actual safe cleanup and reclaimed bytes are not inferred from estimate fields.
- A name-based protection policy, inventory budget and link handling do not prove that a project is recoverable or safe to delete. Preserve original/recovery versions, credentials, user data and active work.
- Current project scope may become invalid, including vanished markers or partially observed parents. The app does not treat missing visibility as proof that a path was physically removed.
- No general automatic cleanup, cloud migration or central dashboard, unreviewed agent prelaunch behavior, actual production hook, or public network access. Another PC, actual production workloads and physical phone operation are not verified.
- See [release checks](RELEASE-CHECKS.md) and [security reporting](SECURITY.md). Local source beta is not production cleanup software.

## License and upstream credits

Hupore source is licensed under [MIT](LICENSE). Agentdisk remains its separate upstream project, [MIT or Apache-2.0](https://github.com/laaielichter/Agentdisk), with original license text and notices in `vendor/agentdisk/`. See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). This source tree intentionally omits the upstream executable. Hupore's MIT license does not relicense third-party software.

---

## 한국어

**개발 중 저장공간이 부족해지기 전에 실제 회수 예상량과 다음 작업의 용량 예산을 확인하세요.**

휴포레 디스크 매니저는 Agentdisk 기반 Windows용 공개 베타 소스입니다. 한 번 로컬 콘솔에서 개발 범위를 승인하면 서버 실행 중 프로젝트를 자동으로 발견하고 읽기 전용 측정·진단을 수행합니다.

- R(프로젝트 하나) 또는 P(개발용 부모 폴더 하나)를 선택하고 YES로 승인합니다. `local-scopes.json`은 개인 경로가 포함된 로컬 파일이며 Git에 올리지 않습니다.
- Windows x64, 기존 Node.js 24.x, 별도 공식 Agentdisk 0.4.2 Windows x64 바이너리 및 해시 확인이 필요합니다. 위 설치 전 확인 절차를 따르세요. 실행 파일은 소스 트리에 포함하지 않았습니다.
- BAT 실행 → 화면 열기 → 자동 발견/검사 → 작업 전 예산 조회 → Ctrl+C 종료. 기본 읽기 검사 주기는 약 15분, 캐시 유효기간은 30분입니다.
- 논리·할당 추정·회수 예상·안전 승인·실측을 구별합니다. 보호 항목을 제외한 부분 집계는 전체 용량이 아닙니다. 불완전 탐색은 현재 존재 미확인으로 표시합니다.
- 실제 프로젝트 자동 삭제·이동·클라우드 전송·작업 자동 실행은 미지원입니다. 삭제 관련 검증은 별도 생성한 합성 fixture에만 적용됩니다.
- 한 Windows PC에서 시험했으며 다른 PC·실제 운영 워크플로·물리 휴대폰 검증은 남아 있습니다. [검증 범위](RELEASE-CHECKS.md)와 [합성 재현](BENCHMARK.md)을 확인하세요.

Hupore 자체 MIT 라이선스와 Agentdisk의 MIT 또는 Apache-2.0 조건을 구분합니다. 배포 자산의 실제 구성과 검증 상태는 해당 릴리스에서 별도로 확인해야 합니다.
