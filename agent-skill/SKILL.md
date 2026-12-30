---
name: hupore-disk-manager
description: Inspect explicitly approved local projects, prepare disk capacity preflight and evidence-based cleanup review. Read-only preview; no project deletion, movement, restore, or external transfer.
---

# 휴포레 디스크 매니저 PIN3 사용 기준

- 최초 사용자가 승인한 로컬 프로젝트 루트 또는 직접 상위 폴더만 자동 탐색/검사한다. 승인 범위 확대·동기화 폴더·백업/원본/복구/개인/인증 자료 접근 금지. 재승인 없이 새 범위를 추측하지 않는다.
- node launch.cjs 또는 Start-DiskManager.bat이 이미 실행 중인 경우 정확한 loopback 주소만 사용한다. 자동 설치, PATH/시작프로그램 변경, 전역 MCP 등록, 외부 전송을 하지 않는다.
- MCP가 먼저 명시적으로 연결된 경우 tools/list에서 이름과 입력 계약을 실제 확인한다. 현재 도구는 status/analyze/plan/explain/fit과 automation_status/automation_scan/automation_preflight이다. 실제 MCP 연결 없는 상태를 연결로 표시하지 않는다.
- 작업 전에는 승인 프로젝트 루트의 automation_preflight(path,reserveBytes,perTaskBytes,requested)로 실제 현재 여유와 입력 추정을 비교한다. 추정치와 예약/실제 작업 통제를 혼동하지 않는다. 부족하거나 가정을 확인할 수 없으면 새 대용량 복제를 보류하고 원인을 표시한다.
- 최근 측정 시각, 캐시 만료, 논리/할당/회수 추정/실제 여유 증가를 따로 기록한다. 여러 경로 하드링크 합집합, 보호·미확인 링크·권한·작업자 의존성은 HOLD로 표시한다.
- 이름, 오래됨, 논리 용량만으로 실제 프로젝트 파일을 삭제하지 않는다. 복구판·원본·사용자 데이터·서명키·가동 중 작업·공유 런타임 보호. 모든 실제 후보 정리는 별도 승인/복구 근거/정확한 실측 확인 후 향후 기능으로 처리한다.
- synthetic-cleanup.cjs는 APP 자체 생성 격리 시험이며 실제 프로젝트 경로도 API도 받지 않는다. 시험 결과를 사용자 프로젝트 자동 회수 성능으로 표현하지 않는다.

# 운영 증거
자동 스케줄이 동작하는 범위는 서버 프로세스가 살아 있는 동안이다. 운영체제 시작 시 실행, Codex 작업 자동 후크, 실제 프로젝트 자동 삭제, 실제 제품 배포는 미검증이다. 현재 상태는 HOLD, 읽기 전용 후보이다.

## PIN3 보강
- 발견된 프로젝트는 현재 canonical parent/marker를 직접 접근 때마다 재확인하며 stale 접근을 측정하지 않습니다. 불완전 탐색은 이전 캐시 UNKNOWN, 완전 재탐색에서 표식 미발견만 MISSING입니다.
- 보호 .git/.env/backup 등 이름은 부모 Dirent에서 skip하고 내부/내용을 읽지 않습니다. PARTIAL visibleLogicalBytes는 검사한 일부 파일의 논리 크기만 뜻하며 전체 할당/회수량은 null입니다. 안전 개별 폴더만 물리 추정; 여러 폴더 합산 금지.
- 격리 합성 정리는 CLOSED + 현재 등록 manifest가 확인되는 소유 항목만 1회 한도 삭제, 동일 manifest 반복 0회. 미확인/변경/이전 승인 상속 없음. 실제 사용자 프로젝트 자동 정리 기능은 미구현입니다.