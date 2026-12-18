# AIT Brief · 준호

QA를 맡은 PM의 확인 요청서를 만드는 개인 출품작입니다. 합성 실행 이벤트에서 계획과 검사 설명의 차이를 찾고, 이미 살펴본 실패는 다시 알리지 않습니다.

## 재현

Python 3.12와 인터넷 연결이 필요합니다. ZIP을 풀고 이 파일이 있는 폴더에서 실행하세요. 아래 명령은 macOS와 Linux 기준입니다.

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m pytest -q
python -m cli replay --suite demo
python -m cli review
```

기본값은 **모의 판단**입니다. 외부 모델을 호출하지 않습니다. 재생은 10개 합성 시나리오를 실행하며, 선호 비교만 두 행입니다. 승인·거절·취소는 미리 정한 시나리오 신호이고 임시 발신함은 재생 종료 시 사라집니다. 재생 화면은 침묵도 보여 주는 검수용 로그입니다. 실제 알림은 발송하지 않습니다.

`review`는 첫 합성 사례를 직접 검토하는 명령입니다. 승인, 거절, 취소 중 하나를 입력합니다. 다른 입력은 결정을 유보합니다. 같은 폴더의 brief.sqlite에 체크포인트와 결정을 남기므로 다시 열어도 이미 결정된 요청은 바뀌지 않습니다. 새 실험은 ZIP을 새 폴더에 풀어 시작하세요.

## 실제 모델 검증

별도로 [Claude Code](https://code.claude.com/docs/en/quickstart)를 설치하고 로그인한 뒤 Opus 5.5 사용 권한을 확인하세요. 개발 검증에는 Claude Code 2.1.323을 썼습니다. **계정 사용량이 차감되며 요금제에 따라 과금될 수 있습니다.** 최초 연결만 확인하려면 두 번째 줄까지 실행하세요. 키나 운영 데이터는 필요 없습니다.

```sh
export AIT_MODEL=claude-opus-5-5
python -m model
python -m cli replay --suite demo --live --record my-run.json
python -m cli review --live
```

기록 파일은 덮어쓰지 않습니다. 다시 실행할 때는 새 이름을 사용하세요. 모델 설정 누락은 오류 종료합니다. 호출 오류나 정책 위반은 보류하고 재생 검증을 실패로 표시합니다. 모의 판단으로 대체하지 않습니다. 모델 호출에는 합성 데이터만 사용하세요.

## 웹 연동 (AI-TestOps 결함 화면)

결함 탭에서 결함을 펼치면 **AIT Brief 근거 검토** 패널이 나옵니다. Spring API(`AitBriefService`)가 실제 결함·실행·계획 행에서 근거를 만들고, 이 폴더의 `server.py`가 Deep Agents 판단과 승인 대기를 맡습니다.

```sh
export AIT_TOKEN=$(openssl rand -hex 24)        # Spring과 같은 값
python -m server --port 8765 --db brief-web.sqlite          # 모의 판단
AIT_MODEL=claude-opus-5-5 python -m server --port 8765 --live   # 실제 모델
```

API에는 `playops.ait-brief.url=http://127.0.0.1:8765`와 `playops.ait-brief.token=<AIT_TOKEN>`을 줍니다. 둘 중 하나라도 없으면 패널은 "분석기가 꺼져 있어요"로 표시하고 어댑터를 부르지 않습니다.

- 어댑터는 127.0.0.1에만 열리고 `X-AIT-Token`이 맞아야 응답합니다. 요청 본문은 기록하지 않습니다.
- Spring은 오류 원문 대신 정리한 한 줄만 보냅니다. 주소·메일·토큰·긴 비밀값을 지우고 200자로 자릅니다. 어댑터도 정해진 7개 필드 밖의 값은 버립니다.
- 검토 요청과 승인·거절은 프로젝트 PM과 관리자만 할 수 있습니다. 인터셉터가 먼저 막고, 서비스가 결정 직전에 역할을 다시 읽습니다.
- 결정 직전에 결함을 다시 계산합니다. 후속 실행이 성공했거나 근거가 바뀌었으면 승인해도 저장하지 않고 STALE로 닫습니다. 권한이 없는 호출은 요청을 닫지 않습니다.
- 요청 ID는 프로젝트·결함 키 접두어와 근거 해시로 만듭니다. 검사 원문과 실패 단계에서 시각·대기 시간(`5000ms`, `2026-12-15T03:00Z`, `30초` 등)만 지워서, 같은 실패가 반복돼도 카드와 재촉은 한 번입니다. HTTP 상태, 개수, 계획 기대값의 숫자는 그대로 두어 다른 근거로 봅니다. 다른 결함의 요청 ID는 400으로 거절합니다.
- 결정은 SQLite 체크포인트와 발신함에 남아 새로고침이나 재시작 뒤에도 유지됩니다. 승인은 로컬 발신함에 1건 저장할 뿐이고 자동 수정·발송은 없습니다.
- 계획 기대값이 없으면 근거 부족으로 보류합니다. 묶음·침묵·보류·정정 결과는 저장하지 않아서 다시 누르면 다시 판단합니다.
- 어댑터는 요청을 하나씩 처리합니다. 실모델 판단 중에는 다른 조회가 기다리고, Spring은 10초 뒤 503을 돌려줍니다.

## 구현과 검수 범위

- replay.py는 이벤트 8개 필드와 합성 원본을 대조합니다. 동일 이벤트와 최초 적재는 모델 호출 전에 제외합니다. PM·프로젝트·케이스·버전·환경·역할별 이력은 재생 프로세스 메모리에 둡니다.
- model.py의 BaseChatModel 어댑터는 Claude CLI의 JSON 도구 선택을 LangChain 도구 호출로 변환합니다. CLI 자체 도구와 MCP는 끕니다. Deep Agents의 create_deep_agent가 read_case_evidence와 read_history를 실행하고, 모델은 조회 결과로 조치와 질문을 작성합니다. provider의 네이티브 함수 호출은 사용하지 않습니다.
- agent.py와 policy.py가 참조 ID, 형식, 인용, 조치 일관성을 검사합니다. 관찰은 원본에서 가져옵니다. 모든 자연어 추론의 진실성을 증명하지는 못합니다. 검증문이 없는 예제에서 검사 설명의 차이만 확인할 수 있습니다.
- review.py는 저장 권한을 모델과 분리합니다. Deep Agents의 interrupt_on 대신 별도 LangGraph의 interrupt와 Command, SqliteSaver로 중단·재개합니다. 승인 시 권한과 최신 결과 콜백을 다시 확인합니다. SQLite의 요청 ID 기본 키로 첫 결정만 저장하고 승인된 카드만 발신함으로 집계합니다. 만료는 명시적 expire 신호입니다. 권한과 실행 결과는 로컬 합성 상태이며 실제 인증·배포·자동 수정·메일 발송은 없습니다.
- records/probe.json은 연결 검증입니다. records/live-*.json은 최종 실측입니다. 각 파일에서 첫 판단을 여러 승인 분기에 재사용해 독립 판단은 8회입니다. 각 행에 합성 이벤트 ID, 근거, 도구, 모델, 결정, 신호와 저장 건수를 담았습니다. initial과 second 폴더는 개발 중 실패를 포함한 이전 실행입니다. 실제 PM의 처리 시간이나 운영 정확도는 측정하지 않았습니다.

기존 공동 캡스톤 AI-TestOps에서 계획 표, 실행 이력과 수동 판정이라는 업무 맥락을 참고했습니다. 이 패키지의 Python 모듈, 테스트, 합성 예제와 검증 자료는 개인 출품용 신규 작업입니다. Codex, Claude Code, Antigravity를 개발 보조에 이용했습니다. 원본 서비스 코드, 화면, DB와 계정은 포함하지 않습니다.

[대회 안내](https://aifactory.space/ko/competitions/9326) · [규칙](https://aifactory.space/ko/competitions/9326/rules) · [Deep Agents](https://docs.langchain.com/oss/python/deepagents/quickstart) · [LangGraph 중단과 재개](https://docs.langchain.com/oss/python/langgraph/interrupts)

## 2026-12-15 검수 기록

| 단계 | 명령 및 결과 |
|---|---|
| #208 | python -m model에서 실제 조회 후 EV-731 반환. 미설정 시 종료 코드 1 |
| #209~212 | python -m pytest -q에서 52건 통과. 실측 기록 대조 포함, 테스트 자체는 외부 모델 호출 없음 |
| 모의 재생 | python -m cli replay --suite demo에서 10개 시나리오 통과 |
| 실모델 재생 | --live --record로 최종 3회 실행. 24회 판단, 시나리오별 3/3 일치, 33행 중 과잉 알림 0건, 누락 0건, 승인 없는 저장 0건 |
| #213 | 10쪽 설명서와 실측 기록 재생 영상 117초. 제출과 접수 확인은 참가자 담당 |

개발 중 첫 3회는 33행 중 9행이 검증 오류로 보류됐습니다. 최초 오류 원인을 세분해 기록하지 않아 정확한 원인은 미확인입니다. 조회와 최종 출력 지시를 분리한 다음 3회는 새 기대값 처리에서 정책 충돌 1행이 있었습니다. 이전 실패와의 차이를 먼저 검토하도록 지시를 보완했습니다. 최종 수치는 동일 합성 예제에 대한 회귀 검증이며 별도 평가셋의 정확도가 아닙니다.

새 환경의 단독 연결 검사에서 한 번 실패한 뒤 동일 환경의 재호출은 성공했습니다. 최초 실패 원인은 확정하지 못했습니다. 단독 검사에서도 도구 선택과 결과 형식 지시를 분리하고 오류 유형을 표시하도록 보완했습니다.
