# AI 사무실 연결 제안 — PIN3

기존 사무실 운영판이나 v0.3 원본을 변경하지 않았습니다. 실제 통합/자동 에이전트 상태 연결은 미구현입니다. 이 파일은 로컬 스냅샷을 시각적으로 연결할 향후 계약입니다.

- GET /api/automation/status에서 mode, running, lastRun, nextRun, projects[].state/measurement/diagnostic/fit/lastMeasuredAt/expiresAt을 가져오는 읽기 전용 방식. 실제 통합 전에는 미연결로 표시.
- running은 검사 수행 중이며 nextRun은 다음 예약 시각이다. 에이전트가 실제 코딩 중인 뜻이 아니다.
- 각 프로젝트의 FRESH/STALE/HOLD/NEW/MISSING, 측정 방식 REAL_METADATA 또는 SYNTHETIC, actualFreedBytes=null, 후보 검토 및 미검증은 별도 표현.
- 사용자 프로젝트 절대경로, 인증/개인 정보, 원본 이름을 외부에 제공하지 않는다. 화면 로컬에서도 필요한 최소 표시만 한다.
- 에이전트가 작업 전에 automation_preflight에서 현재 가용량과 입력 작업량을 비교하도록 명시적으로 연동할 수 있다. 현재 자동 후크 및 실제 제어는 구현/검증되지 않았다.
- 사무실 아바타 작업 시각화는 스냅샷 시각과 범위만 근거로 판단하며 연동 미확인/오래됨/실제 작업 여부를 가짜 활성화로 표시하지 않는다.

## PIN3 보강
- 발견된 프로젝트는 현재 canonical parent/marker를 직접 접근 때마다 재확인하며 stale 접근을 측정하지 않습니다. 불완전 탐색은 이전 캐시 UNKNOWN, 완전 재탐색에서 표식 미발견만 MISSING입니다.
- 보호 .git/.env/backup 등 이름은 부모 Dirent에서 skip하고 내부/내용을 읽지 않습니다. PARTIAL visibleLogicalBytes는 검사한 일부 파일의 논리 크기만 뜻하며 전체 할당/회수량은 null입니다. 안전 개별 폴더만 물리 추정; 여러 폴더 합산 금지.
- 격리 합성 정리는 CLOSED + 현재 등록 manifest가 확인되는 소유 항목만 1회 한도 삭제, 동일 manifest 반복 0회. 미확인/변경/이전 승인 상속 없음. 실제 사용자 프로젝트 자동 정리 기능은 미구현입니다.