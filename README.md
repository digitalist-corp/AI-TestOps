<div align="center">

# AI-TestOps

**웹 서비스의 테스트 계획부터 실행, 실패 검토, 재검증까지 관리하는 QA 플랫폼**

[![Deploy to test server](https://github.com/digitalist-corp/AI-TestOps/actions/workflows/deploy-test.yml/badge.svg)](https://github.com/digitalist-corp/AI-TestOps/actions/workflows/deploy-test.yml)
![Playwright](https://img.shields.io/badge/Playwright-2EAD33?logo=playwright&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Spring Boot 3.3](https://img.shields.io/badge/Spring_Boot-3.3-6DB33F?logo=springboot&logoColor=white)
![LangGraph](https://img.shields.io/badge/LangGraph-Python-1C3C3C?logo=langchain&logoColor=white)
![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)

[바로 써 보기](https://ai-testops.pages.dev/login) ·
[사용설명서](https://ai-testops.pages.dev/guide/index.html) ·
[빠른 시작](#빠른-시작) ·
[개발 현황과 할 일](docs/roadmap.md) ·
[팀](#팀) · [프로젝트 차터](#프로젝트-차터)

</div>

## AI-TestOps로 무엇을 확인할 수 있나요?

개발팀이 **어떤 기능을 누가 검증했고, 실패했다면 무엇을 다시 확인해야 하는지** 한 프로젝트에서 추적합니다. PM은 계획 표에 기대 결과를 적고, 팀원은 Playwright 실행 결과와 실패 증거를 확인합니다. AI는 검사 목적과 실제 기록을 대조해 질문이나 수정안을 제안합니다.

**예를 들어**, 팀원에게 선택 실행 버튼이 숨겨지는지 검사하다가 로그인 전에 사이트 주소를 찾지 못했다면 어떻게 처리할까요? 실행은 실패했지만 버튼 노출 여부는 미확인입니다. PM은 결함 상세에서 계획과 중단 단계를 비교하고 접속 환경 확인을 요청할 수 있습니다. 권한 검사는 접속 복구 후 다시 진행합니다.

## 주요 기능

| 업무 | 현재 사용할 수 있는 기능 |
|---|---|
| 프로젝트와 역할 | 관리자는 전체 현황과 사용자·프로젝트를 관리합니다. PM은 맡은 프로젝트의 계획과 결함을, 팀원은 배정된 작업과 결과를 확인합니다. |
| 화면 지도 | 배포 주소를 탐색하거나 GitHub 저장소를 분석합니다. 화면을 노드로, 이동 경로를 선으로 연결해 접근이 막힌 화면과 테스트 결과를 확인합니다. |
| 테스트 계획 | 계획 표에 담당자·마감일·우선순위·기대 결과를 기록합니다. 엑셀에서 붙여넣거나 CSV로 내보낼 수 있습니다. |
| 케이스 작성 | AI 생성, 클릭 녹화, 기존 테스트 연결 중 하나를 선택합니다. 첫 테스트 브리핑에서 검토할 항목을 계획에 추가할 수 있습니다. |
| 실행과 증거 | Docker 환경에서 Playwright 테스트를 선택하거나 예약 실행합니다. 실행별 단계 기록·화면·영상으로 실패 지점을 확인하고 실패한 항목을 다시 실행합니다. |
| 결함과 수정 | 유사한 실패를 묶고 제품·테스트 스크립트·환경·불안정·미분류로 나눕니다. 이전에 승인한 수정 사례를 참고해 변경안을 검토합니다. |
| 진척과 품질 | 프로젝트 대시보드에서 계획 대비 작성률·완료율, 미해결 결함과 추세를 봅니다. 정기 실행은 날짜별 결과와 최근 7일 통과율을 제공합니다. |

<p align="center">
  <img src="docs/images/structure-map.jpg" width="85%" alt="화면 지도 — 찾은 화면을 상자로, 이동을 선으로 그리고 테스트 결과를 색으로 표시">
</p>

### 실패 검토와 승인

**AIT Brief**는 결함 상세에서 계획의 기대 결과, 실제 검사 내용, 실패 단계, 실행 번호를 대조합니다. Deep Agents가 근거와 이력을 조회하고, 정책 검사를 거친 질문을 PM이나 관리자가 검토합니다.

1. PM과 관리자는 **실행 → 결함 → 내 검토 설정**에서 프로젝트별로 ‘전체 확인’ 또는 ‘핵심만 확인’을 선택합니다. 일반 실패는 설정에 따라 즉시 검토하거나 모아 봅니다. 필수 근거가 부족하면 판단을 보류합니다.
2. **실행 후 자동 검토**는 기본적으로 꺼져 있습니다. 켜면 서버가 실행 종료 후 여러 사용자를 합쳐 실행당 최대 3회 분석을 요청합니다. 브라우저의 AI 스위치와 별도로 저장됩니다.
3. **결함을 펼쳐** 근거와 불확실한 부분을 확인합니다. PM과 관리자가 직접 검토를 요청하려면 브라우저 AI 스위치를 켭니다. 스위치를 꺼도 기존 요청은 승인·거절할 수 있습니다. 팀원은 공유 검토 상태를 조회합니다.

| 검토 대상 | 사람이 승인하면 일어나는 일 |
|---|---|
| AIT Brief 확인 요청 | 같은 요청을 SQLite 발신함에 한 번 저장합니다. 외부 메시지를 보내거나 코드를 변경하지 않습니다. |
| 테스트 스크립트 수정안 | 격리 환경의 검증 결과와 변경 내용을 검토한 뒤 반영하고 재실행합니다. 승인된 사례는 비슷한 실패의 다음 제안에 활용합니다. |
| 제품 소스 수정 제안 | 검토용 diff를 제공합니다. 저장소에 변경을 반영하는 일은 담당자가 맡습니다. |

<p align="center">
  <img src="apps/web/public/guide/images/v3/plan-table.png" width="49%" alt="계획 표 — 미작성 행과 작성됨 행, 행마다 AI로 만들기 · 클릭으로 만들기 · 기존 테스트 연결">
  <img src="apps/web/public/guide/images/v3/dashboard.png" width="49%" alt="대시보드 — 계획 → 작성 → 실행 → 통과와 완료율">
</p>

## 사용 흐름

| 순서 | 누가 | 하는 일 | 어디서 |
|---|---|---|---|
| 1 | 관리자 | 사이트 주소(+ GitHub 저장소)로 프로젝트를 만들고 PM을 지정합니다. 등록 직후 사이트를 탐색해 첫 테스트를 만들고 돌려 봅니다 | 프로젝트 목록 → 새 프로젝트 |
| 2 | 프로젝트 참여자 | 찾은 화면과 확인 상태를 봅니다 | 계획 › 화면 지도 |
| 3 | PM | 계획 항목을 적거나 엑셀에서 붙여넣고, 팀원 · 마감일을 정합니다 | 계획 › 계획 표 |
| 4 | PM | 행마다 AI로 만들기 · 클릭으로 만들기 · 기존 테스트 연결로 테스트를 잇습니다 | 계획 표 · AI › AI 검토 |
| 5 | 팀원 | 배정된 케이스를 실행하고 결과 · 결함을 봅니다 | 홈 · 실행 › 결과 · 결함 |
| 6 | PM · 관리자 | 실패 근거와 질문을 검토하고 확인 요청을 승인하거나 거절합니다 | 실행 › 결함 |
| 7 | PM | 테스트 수정이 필요하면 변경안과 검증 결과를 검토하고 재실행 결과를 확인합니다 | 실행 결과 → AI 루프 패널 |

자세한 사용법 · 용어 · 흐름도는 앱 안 [사용설명서 v3](https://ai-testops.pages.dev/guide/index.html)(`/guide`)에 있습니다.

## 빠른 시작

**필요한 것:** Docker (Desktop 4GB 이상 권장), Node.js

```bash
git clone https://github.com/digitalist-corp/AI-TestOps.git
cd AI-TestOps
cp .env.example .env
```

`.env`에서 두 값을 채웁니다.

- `PLAYOPS_ENCRYPTION_KEY` — `openssl rand -base64 32`로 만든 값. **한 번 정하면 바꾸지 마세요** (저장된 AI 키를 풀 수 없게 됩니다).
- `LOGIN_PASSWORD` — 첫 관리자 계정(`LOGIN_USERNAME`) 비밀번호. 기본 비밀번호로 로그인하면 변경 화면으로 이동합니다.

```bash
npm run dev          # 개발 모드: Web HMR + API 자동 재시작
npm run down:dev     # 종료
npm run logs:dev     # 로그
```

| 서비스 | 주소 |
|---|---|
| Web | http://localhost:3000 |
| API | http://localhost:8080/actuator/health |
| API 디버그 | localhost:5005 |
| PostgreSQL | localhost:5433 |

개발용 Compose에는 AIT Brief 분석기가 포함됩니다. 자동 검토에는 기본 모델 설정과 프로젝트별 활성화가 필요합니다. 테스트 수정용 LangGraph 서비스(상세 구성은 아래 참조)는 별도 프로필로 실행합니다.

```bash
docker compose -f docker-compose.dev.yml --profile ai up -d ai-service
```

AI 공급자(Claude · GPT)와 API 키는 관리자가 앱 안 **AI 설정**에서 등록합니다. 운영 모드는 `npm run prod`이며, 두 모드는 같은 컨테이너 이름 · 포트를 쓰므로 하나를 내린 뒤 다른 하나를 올립니다.

### 테스트

```bash
# API (Mac에는 JDK 없이 Docker의 JDK 21 이미지로)
docker run --rm -v "$PWD/apps/api":/app -v api-gradle-cache:/home/gradle/.gradle -w /app \
  gradle:8.10.2-jdk21 ./gradlew test --no-daemon --console=plain

# Web
npm run build --workspace apps/web
```

실패 원인 분류 평가셋은 [`docs/eval`](docs/eval/README.md)에서 재현할 수 있습니다.

## 아키텍처

```text
 Web (React 19)  ──REST──▶  API (Spring Boot 3.3) ──JPA──▶ PostgreSQL 16 (Flyway)
                              │  권한 · 승인 게이트 · LLM 프록시 · MCP 도구
                              ├──▶ Runner (Node · Playwright, 작업마다 일회성 Docker 컨테이너)
                              ├──▶ ait-brief (Deep Agents · LangGraph · SQLite 발신함)
                              └──▶ ai-service (Python · LangGraph)
                                     └─ MCP로 Spring 도구 호출, 체크포인트는 PostgreSQL `langgraph` 스키마
```

```text
apps/
  web          # React 19 + Vite + TypeScript
  api          # Spring Boot 3.3 / Java 21 — 오케스트레이션, 승인, LLM 프록시, 스케줄러
  api/ai-runner# AI 작업용 Node 러너
  ai-service   # Python LangGraph 학습 루프 (compose 프로필 ai)
  ait-brief    # 개인별 검토 질문 생성, 결정 기록과 발신함
  worker       # 테스트 실행 워커
playwright-projects/playops-self   # 플랫폼 자체 회귀 테스트
docs/                              # 설계 · 계약 · 인수인계 · 과제 산출물
```

- **`api`만 `docker.sock`과 Git 자격 증명을 가집니다.** 실행 컨테이너는 체크아웃된 코드만 받고, 결과와 diff는 볼륨에 남기면 `api`가 반영합니다.
- 프로젝트마다 독립된 볼륨을 써서 다른 프로젝트의 코드에 접근할 수 없습니다.
- 실행 컨테이너의 네트워크는 AI 공급자 API와 콜백 엔드포인트로만 열립니다.
- AI가 고칠 수 있는 경로는 프로젝트별 `allowedPathGlobs` / `deniedPathGlobs`로 제한합니다.

## 기술 스택

| 영역 | 기술 |
|---|---|
| Web | React 19, Vite, TypeScript, Tailwind CSS 4, React Flow(@xyflow), ag-Grid, ECharts, Monaco Editor, A2UI |
| API | Spring Boot 3.3 (Java 21), Spring Data JPA, Flyway, PostgreSQL 16 |
| AI 서비스 | Python, Deep Agents, SQLite, LangGraph, langgraph-checkpoint-postgres, FastAPI, MCP |
| 테스트 실행 | Node.js, Playwright, Docker |
| AI | Claude / GPT (관리자 등록 공용 키, API 서버 프록시로 일원화) |
| 인프라 | Docker Compose, GitHub Actions (배포 · PR 가드), Cloudflare Pages · Tunnel |

## 문서

- [제품 현황과 우선순위](docs/roadmap.md) · [AIT Brief 실행 및 검증](apps/ait-brief/README.md)

- 설계: [Architecture](docs/architecture.md) · [To-Be](docs/tobe-architecture.md) · [AI 통합](docs/ai-integration-architecture.md) · [AI Job Spec](docs/ai-job-spec.md) · [LangGraph 배치 결정](docs/langgraph-placement-decision.md)
- 계약: [사이트맵 API](docs/sitemap-api-contract.md) · [시나리오 · 환경 관리](docs/scenario-env-management.md)
- 운영: [Runtime Sizing](docs/ops-sizing.md) · [첫 실행 문제 해결](docs/first-run-troubleshooting.md)
- 기록: [개발계획 v2](docs/dev-plan-v2.md) · [인수인계](docs/handoff)
- 과제 산출물(PRD · TRD · 차터 · UI 설계서 · 발표 자료 등 Office 파일)은 저장소 밖에서 관리합니다.

## 기여하기

- 브랜치는 `dev`에서 만들고 PR도 `dev`로 엽니다. `main`은 `dev`에서만 병합되며, 배포마다 자체 회귀 테스트를 통과해야 합니다.
- 커밋 메시지는 한국어로, 앞에 `feat:` `fix:` `docs:` `chore:` 같은 종류를 붙입니다.
- `.env`, `storage/`, 비밀번호 · API 키는 커밋하지 않습니다.

---

## 프로젝트 차터

| 항목 | 내용 |
|---|---|
| 프로젝트 | **AI-TestOps** — 웹 QA 계획 · 자동 실행 · 결함 검토 · 재검증 |
| 팀 · 과정 | aQm · 한성대학교 기업연계 캡스톤디자인 |
| 캡스톤 기간 | 2026-08-28 ~ 2026-12-11 (최종발표) |
| 기준 문서 | PRD · 차터 · TRD v3.0 (2026-11-17, v4.0 개정 중) · 사용설명서 v3 (2026-11-22) |
| 현황 기준일 | 2026-12-20 · [후속 개발 계획](docs/roadmap.md) |

### 문제

- 테스트 케이스를 코드로 직접 써야 해서 도입이 느리다.
- 기존 AI 도구는 대상 서비스를 보지 않고 설명만으로 셀렉터를 추측해서, 처음 만든 테스트가 자주 실패한다. 분석 없이 만든 테스트는 같은 요청 6건 중 1건만 손대지 않고 통과했다.
- 실패가 나면 테스트 문제인지 앱 버그인지 가리느라 로그를 하나씩 열어 봐야 하고, 같은 실패를 매번 처음부터 고친다.
- (11/10 지도 회의) QA · 현업이 가장 먼저 보고 싶은 "전체 몇 건 중 몇 건 통과, 어디서 실패"가 바로 보이지 않고, 담당자 · 마감일 같은 계획 정보가 없다.

### 목표

아래 수치는 캡스톤 당시 평가 기록입니다. 최신 배포의 실시간 지표는 프로젝트 대시보드에서 확인합니다.

| 목표 | 기준 | 결과 |
|---|---|---|
| 화면을 보고 만든 테스트가 바로 동작 | 10건 중 6건 이상 무수정 통과 | 6건 중 5건 (10건 측정 예정) |
| 화면을 빠짐없이 찾음 | 대상 2종에서 90% 이상 발견 | 9개 중 9개 |
| 실패 원인 자동 분류 | 원인을 아는 20건에서 정확도 70% 이상 | 18건 (90%) |
| 안전한 AI 변경 | 사람 승인 없는 AI 반영 0건, main 직접 반영 0건 | 승인 게이트 테스트로 고정 |
| 플랫폼 자체 회귀 방지 | 배포마다 자체 회귀 테스트 통과 | 배포 · GitHub 링크 각 12 / 12 |

### 개발 범위와 현황

현재 배포본의 프로젝트 첫 화면은 대시보드입니다. QA 시트 첫 화면과 수동 판정은 별도 브랜치에서 개발 중입니다. [기능별 상태와 다음 검증 기준](docs/roadmap.md)을 참고하세요.

**범위 밖** — Playwright 외 테스트 프레임워크, 모바일 네이티브 앱, 부하 테스트, 외부 고객 대상 상용 운영

### 팀

| 담당 | 역할 |
|---|---|
| **장준호** ([@Junho73](https://github.com/Junho73)) | PM · FE — 일정 · 산출물, 코드베이스 분석, 화면 지도, 역할별 홈, 학습 루프 통합, 제품 코드 수정 제안 |
| **김윤재** ([@YoonJae00](https://github.com/YoonJae00)) | BE · Server — 실행 러너 · 사이트 탐색 · 녹화, 보안, 계획 우선 흐름 · 대시보드, 비전공자 브리핑, 테스트 서버 · CI/CD |
| 지도교수님 · 부장님 | 방향 지도, 산출물 검토, 테스트 서버 제공, 현업 관점 검토 |

### 마일스톤

| 캡스톤 기간 | 내용 | 상태 |
|---|---|---|
| 9/14 ~ 9/29 | 착수 — 제안 발표, 개선안 · 차터 · PRD v2.0 | ✅ |
| 10/5 ~ 10/9 | Sprint 1 — 코드베이스 분석 | ✅ |
| 10/12 ~ 10/23 | Sprint 2 — 산출물 개정, 배포 장애 · 화면 버그 수정 | ✅ |
| 10/26 ~ 11/6 | Sprint 3 — 사이트 탐색 · 보안, 화면 지도, **중간발표(11/6)** | ✅ |
| 11/9 ~ 11/20 | Sprint 4 — 역할별 홈, 계획 · 결함 흐름, ai-service(LangGraph) · 학습 루프, 분류 평가셋 | ✅ |
| 11/21 ~ 11/24 | 시연 준비 — 계획 우선 흐름 · 대시보드 정리, 제품 코드 수정 제안, **시연(11/24)** | 완료 |
| 11/25 ~ 12/11 | 캡스톤 최종발표 · QA 시트 작업 착수 | 발표 완료 · 시트 개발 중 |
| 12/12 ~ 12/20 | 결함 근거 검토, 개인 설정, 실행 후 자동 검토와 승인 이력 | [배포 반영](https://github.com/digitalist-corp/AI-TestOps/pull/218) |

### 지키는 원칙

1. **사람 승인 게이트** — AI가 만든 변경은 사람이 승인해야 반영된다 (`aiAutoApplyEnabled` 기본값 `false`).
2. **실행 격리** — 테스트 · AI 작업 · 저장소 복제는 일회성 컨테이너에서 하고, `docker.sock`과 자격 증명은 `api`만 가진다.
3. **지어낸 셀렉터 금지** — 셀렉터는 코드나 화면에 실제로 있는 속성으로만 만든다.
4. **배울 것만 배운다** — 검증을 줄이거나 실제 사이트를 가짜 화면으로 바꾼 수정은 위험 표시 후 학습 기억에서 뺀다.
5. **배포 게이트** — main은 dev에서만 병합되고, 배포마다 자체 회귀 테스트를 통과해야 한다.
