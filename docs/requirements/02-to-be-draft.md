# 요구사항 분석 결과 검토 · 전체 제품 기준 (Argent 포함, 초안)

> 작성일 2026-12-29 · 검토용 초안 · 짝 문서: [기존 제품 기준](01-as-is-review.md)
>
> 이 문서는 지도교수님 피드백 「기능 강화: Argent(이미지, 모바일, TV)」과 [roadmap](../roadmap.md)의 남은 과제를 합친 목표 제품의 요구사항과 화면 흐름 초안이다. 교수님과 팀이 승인하기 전까지 확정안이 아니다.
> 확정되면 Google Drive의 PRD·TRD·기능흐름도 원본과 Figma 「02 개선안」에 반영한다.

## 1. 방향

**웹 테스트는 Playwright를 유지하고, 모바일 앱·TV·화면 비교는 Argent로 넓힌다.** 사용자는 실행 도구를 고르지 않는다. 프로젝트를 만들 때 대상(웹 / 모바일 앱 / TV)만 고른다.

```mermaid
flowchart LR
    P["계획 · QA 시트"] --> C["테스트 케이스"]
    C --> X{"대상"}
    X -->|웹| PW["Playwright<br/>.spec.ts"]
    X -->|모바일 앱 · TV| AR["Argent<br/>.argent/e2e/*.yaml"]
    PW --> EV["공통 실행 결과<br/>단계 · 오류 · 화면 · 영상"]
    AR --> EV
    EV --> D["결함 · AIT Brief"]
    D --> F["수정 제안 → 사람 승인 → 재실행"]
```

Playwright를 유지하는 이유:
- 웹의 테스트 생성, 녹화, 테스트 수정안, 단계 기록은 모두 Playwright 형식에 맞춰져 있다. 바꾸면 이 기능들을 다시 만들어야 한다.
- Argent는 웹에서 Chromium만 지원한다. 지금 템플릿에 있는 Firefox 실행을 잃는다.
- 제품 소스 수정 제안은 오류 메시지, 실행 단계, 저장소 소스만 쓴다. Argent 결과를 같은 형식으로 바꾸면 모바일에서도 재사용할 수 있다.

## 2. 교수님 피드백 해석

| 항목 | 해석 | Argent로 가능한 범위 (2026-12 공식 문서 기준) |
|---|---|---|
| 이미지 | 기준 화면과 지금 화면을 비교해 레이아웃·색·아이콘 변화를 찾는다 | 스크린샷을 기준 이미지와 비교하는 단계를 지원한다. 웹은 Playwright의 화면 비교로 같은 기능을 만든다. |
| 모바일 | Android·iOS 앱을 테스트한다 | 에이전트가 앱을 조작하며 테스트를 녹화하고 YAML로 저장한다. 저장한 테스트는 AI 없이 `argent e2e run`으로 다시 실행한다. |
| TV | TV 앱을 리모컨 방식으로 테스트한다 | 에이전트는 Apple TV, Android TV, Fire TV를 조작할 수 있다. 저장한 테스트를 다시 실행하는 E2E는 **Fire TV(Vega)만** 지원한다. |

"이미지"가 화면 비교가 아니라 이미지 인식을 뜻하신 것이라면 FR-21을 다시 쓴다.

## 3. 새 기능 요구사항

기존 FR-01~FR-16 번호는 유지하고, 새 요구사항은 FR-17부터 붙인다.

### 3.1 기존 제품에서 이어지는 요구사항 (roadmap P0·P1)

| FR | 기능 | 요구사항 | 우선순위 |
|---|---|---|:---:|
| FR-17 | QA 시트 | 모든 역할이 같은 시트에서 시작한다. PASS·FAIL·BLOCKED·NOT_RUN·N/A를 저장한다. 자동 제안이 사람의 판정을 덮어쓰지 않는다. XLSX로 내보낸다. | 상 |
| FR-18 | 기대 결과 대조 | AI가 만든 테스트의 검사식이 계획의 기대 결과와 다르면 검토 대상으로 표시한다(#204). | 상 |
| FR-19 | 결함 종결 | 결함 상세에서 실행 번호, 실패 단계, 원인 후보, 담당자, 승인한 수정안, 재검증 결과를 잇는다. 확인 요청 승인만으로 결함을 닫지 않는다. | 상 |
| FR-20 | 대시보드 이동 | 일정 지연, 담당자 미지정, 반복 실패를 누르면 해당 케이스와 다음 할 일로 간다. | 중 |

### 3.2 Argent로 넓히는 요구사항

| FR | 기능 | 요구사항 | 우선순위 |
|---|---|---|:---:|
| FR-21 | 화면 비교 (이미지) | 케이스에 "화면 비교" 단계를 넣는다. 첫 실행 화면을 기준 이미지로 저장하고, 기준 이미지는 PM이 승인해야 바뀐다. 차이가 나면 결함에 세 장(기준 · 지금 · 차이)을 보여 준다. 웹은 Playwright, 앱은 Argent로 실행한다. | 상 |
| FR-22 | 대상 유형 | 프로젝트 등록 때 웹 / 모바일 앱 / TV를 고른다. 앱은 앱 파일(.apk 등)이나 패키지 이름을 등록한다. | 상 |
| FR-23 | 기기 관리 | 관리자가 실행 기기(Android 에뮬레이터, iOS 시뮬레이터, Argent Cloud)를 등록하고 상태를 본다. 기기 1대는 한 번에 실행 1건만 맡는다. | 상 |
| FR-24 | 모바일 테스트 작성 | 계획 행에서 "에이전트로 녹화"를 누르면 에이전트가 기기에서 흐름을 수행하고 YAML 테스트를 만든다. 사람이 YAML과 단계별 화면을 검토해 승인한다. | 상 |
| FR-25 | 모바일 실행과 결과 | `argent e2e run`으로 실행한다. 결과를 기존 실행 결과 형식(단계 · 오류 · 실패 화면)으로 바꿔 실행 이력, 결함, QA 시트에 똑같이 보여 준다. | 상 |
| FR-26 | 모바일 수정 제안 | 모바일 실패에도 AIT Brief와 제품 소스 수정 제안을 쓴다. 지금 읽는 파일 확장자(.tsx, .kt 등)에 .swift, .dart를 추가한다. | 중 |
| FR-27 | TV 탐색 점검 | TV는 저장형 테스트 대신 에이전트 탐색 점검을 한다. 리모컨 이동 경로, 포커스 상태, 화면을 기록해 결과로 남긴다. Fire TV는 FR-24·25 방식도 쓴다. | 하 |

### 3.3 새 비기능 요구사항

| NFR | 요구사항 |
|---|---|
| NFR-06 기기 자원 | 에뮬레이터는 웹 러너보다 메모리를 많이 쓴다. 테스트 서버에서 웹 러너와 함께 돌릴 수 있는지 시험한 뒤 동시 실행 수를 정한다. Android는 Linux에서 KVM이 필요하다. iOS는 Mac(Xcode)이나 Argent Cloud가 필요하다. |
| NFR-07 비용 | Argent 자체는 무료다. Argent Cloud는 Runner(Mac 1대)당 월 299달러다. 클라우드를 쓰려면 예산 승인을 받는다. |
| NFR-08 민감정보 | 비밀번호는 Argent의 비밀값 자리표시자로 넣는다. 그러면 그 단계부터 스크린샷이 남지 않는다. 기존 #156·#157 기준을 모바일 결과에도 적용한다. |
| NFR-09 실행 시간 | Argent는 한 번에 기기 1대를 쓰고 폴더 안 테스트를 순서대로 돌린다. 큰 묶음은 기기 여러 대로 나눈다. |

### 3.4 범위 변경

README의 "범위 밖"에서 **모바일 네이티브 앱**과 **Playwright 외 테스트 프레임워크**를 빼고, Argent로 지원하는 범위를 적는다. 부하 테스트와 외부 상용 운영은 그대로 범위 밖이다.

## 4. 목표 화면 흐름도

### 4.1 전체 화면

초록색은 새 화면, 노란색은 바뀌는 화면이다.

```mermaid
flowchart TD
    Login["로그인"] --> Home["홈 (역할별)"]
    Home --> Projects["프로젝트 목록"]
    Home --> Devices["실행 환경<br/>Runner 컨테이너 + 기기"]
    Home --> Users["사용자 관리"]

    Projects --> NewProject["새 프로젝트<br/>대상: 웹 / 모바일 앱 / TV"]
    NewProject -->|웹| WebSetup["사이트 주소 · 저장소"]
    NewProject -->|모바일 앱 · TV| AppSetup["앱 파일 · 패키지 이름<br/>기기 선택"]
    WebSetup --> Briefing["첫 실행 브리핑"]
    AppSetup --> Briefing
    Briefing --> Sheet

    Projects --> Sheet["QA 시트 (첫 화면)"]

    subgraph WS["프로젝트 작업 공간"]
        Sheet --> Plan["계획 · 기대 결과"]
        Sheet --> Author{"케이스 만들기"}
        Author --> AiGen["AI로 만들기 (웹)"]
        Author --> Rec["클릭으로 만들기 (웹)"]
        Author --> AgentRec["에이전트로 녹화<br/>(모바일 · TV)"]
        AgentRec --> YamlReview["YAML · 단계 화면 검토"]
        Sheet --> Runs["실행 이력"]
        Runs --> Defects["결함 상세"]
        Defects --> Visual["화면 비교 결과<br/>기준 · 지금 · 차이"]
        Defects --> Brief["AIT Brief · 수정 제안"]
        Visual --> Baseline["기준 이미지 승인"]
        Sheet --> Dash["대시보드"]
        Sheet --> Map["화면 지도 (웹)"]
        Sheet --> Settings["설정 · 팀원 · 실행 기기"]
    end

    classDef new fill:#d9f2e3,stroke:#2e8b57,color:#111
    classDef changed fill:#fff2cc,stroke:#b8860b,color:#111
    class AppSetup,AgentRec,YamlReview,Visual,Baseline new
    class Devices,NewProject,Sheet,Settings,Defects changed
```

### 4.2 모바일 앱 테스트 흐름

```mermaid
sequenceDiagram
    actor PM
    participant W as AI-TestOps
    participant A as Argent 에이전트
    participant D as 기기 (에뮬레이터)
    PM->>W: 계획 행에서 "에이전트로 녹화"
    W->>A: 기대 결과와 대상 앱 전달
    A->>D: 앱 실행, 단계별 조작
    D-->>A: 화면 · 요소 트리
    A-->>W: YAML 테스트 + 단계별 화면
    PM->>W: YAML 검토 후 승인
    W->>D: argent e2e run (AI 없이)
    D-->>W: 통과 / 실패 화면 · 오류
    W->>W: 공통 결과 형식으로 변환
    W-->>PM: QA 시트 판정 제안 · 결함
```

### 4.3 화면 비교 흐름

```mermaid
flowchart LR
    A["화면 비교 단계 실행"] --> B{"기준 이미지 있음?"}
    B -->|없음| C["지금 화면을 기준 후보로 저장"]
    C --> D["PM이 기준 승인"]
    B -->|있음| E{"차이 허용 범위 안?"}
    E -->|예| F["통과"]
    E -->|아니오| G["결함: 기준 · 지금 · 차이"]
    G --> H{"PM 판단"}
    H -->|의도한 변경| D
    H -->|버그| I["결함 처리 · 수정 제안"]
```

## 5. 화면 변경 목록

| 화면 | 변경 | 관련 FR |
|---|---|---|
| 새 프로젝트 | 대상 유형 선택, 앱 등록 입력 추가 | FR-22 |
| Runner 컨테이너 → 실행 환경 | 기기 목록과 상태 추가 | FR-23 |
| 프로젝트 첫 화면 | 대시보드 → QA 시트 | FR-17 |
| 계획 행의 케이스 만들기 | 모바일·TV 프로젝트에서 "에이전트로 녹화" 표시 | FR-24 |
| YAML 검토 (새 화면) | 단계별 화면과 YAML 나란히 보기, 승인·거절 | FR-24 |
| 결함 상세 | 화면 비교 결과, 기준 이미지 승인 | FR-19, FR-21 |
| 화면 지도 | 웹 전용으로 표시 (앱 화면 지도는 후속) | — |

## 6. 단계

| 단계 | 할 일 | 끝났다고 보는 기준 |
|---|---|---|
| 0 | 교수님 확인 (7절) | 범위와 우선순위 확정 |
| 1 | Android 시험: 예제 앱 1개로 녹화 → 재실행 | 같은 테스트가 AI 없이 두 번 연속 통과 |
| 2 | 화면 비교: 웹 1건 + Android 1건 | 의도적으로 바꾼 화면을 결함으로 잡고, 기준 승인 뒤 통과 |
| 3 | 통합: 대상 유형, 기기 관리, 결과 변환 | 모바일 실패가 결함과 QA 시트에 웹과 똑같이 보임 |
| 4 | 수정 제안 연결 | 예제 앱에 넣은 버그의 원인 파일을 수정 제안이 가리킴 |
| 5 | TV 탐색 점검 (여유 시) | Android TV 에뮬레이터 점검 결과 1건 기록 |

기존 P0(QA 시트 통합, #202~#204, #155~#158)는 1단계와 병행한다.

## 7. 교수님·팀에 확인할 것

1. "이미지"는 화면 비교를 뜻하시는지, 이미지 인식을 뜻하시는지.
2. iOS를 지금 범위에 넣을지. 넣으려면 Mac이나 Argent Cloud 비용이 필요하다.
3. TV는 저장형 테스트가 Fire TV만 되는데, 탐색 점검으로 충분한지.
4. 시험할 모바일 앱을 어디서 구할지 (팀 예제 앱 / 기업 앱).
5. 기존 P0와 Argent 작업의 우선순위.

## 참고

- [Argent 지원 플랫폼](https://docs.swmansion.com/argent/docs/fundamentals/supported-platforms)
- [Argent E2E](https://docs.swmansion.com/argent/docs/features/e2e/) · [E2E YAML](https://docs.swmansion.com/argent/docs/reference/e2e-yaml/) · [화면 비교](https://docs.swmansion.com/argent/docs/features/visual-regression/)
- [Argent 소개와 Cloud 가격](https://argent.swmansion.com/llms-full.txt)
