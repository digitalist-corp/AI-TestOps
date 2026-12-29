# AI-TestOps 팀 문서

2026년 12월 26일 기준 통합본은 V2.0이다. 이전 개별 문서의 버전과 Flyway 번호는 별도로 관리한다.

## 자료별 관리 위치

| 위치 | 관리 대상 |
|---|---|
| Google Drive | PRD, TRD, 마일스톤, 기능흐름도, 프로그램목록의 편집 원본을 관리한다. 파일명은 유지하고 변경 이력을 남긴다. |
| Figma 프로젝트 소개 | 01 현행 화면, 02 개선안, 03 서비스 소개, 04 기획, 05 구조, 06 컨벤션, 07 API를 검토한다. |
| GitHub | 실행 코드와 함께 바뀌는 계약, 운영 절차, 테스트 데이터와 README 이미지를 관리한다. |

## 현재 기능과 개발안

- [dev 기준 현황](roadmap.md)에서 프로젝트 대시보드와 계획 표, AIT Brief의 검토 설정과 승인 범위를 확인한다. 승인된 확인 요청은 내부 발신함에 저장한다.
- [QA 시트 통합 과제](https://github.com/digitalist-corp/AI-TestOps/issues/206)에서 판정 기능과 역할별 테스트를 추적한다. 배포된 V28 개인 설정과 개발 브랜치의 판정 마이그레이션 번호가 겹친다. 통합 전에 번호와 이력을 확인한다.
- 변경을 반영하면 원본의 버전과 변경일을 갱신하고 해당 Figma 화면에 같은 기준을 기록한다. 승인 전 기능은 개선안에 둔다.

## 검토 중인 초안

- 요구사항 분석 결과 검토와 화면 흐름도: [기존 제품 기준](requirements/01-as-is-review.md) · [전체 제품 기준(Argent 포함)](requirements/02-to-be-draft.md). 승인되면 Drive 원본과 Figma에 옮긴다.

## 저장소에 남긴 기술 자료

- [구조](architecture.md), [AI 작업 계약](ai-job-spec.md), [사이트맵 API](sitemap-api-contract.md), [기능별 계약](design/)
- [승인 검토](approval-gate-audit.md), [실패 분류 평가](eval/README.md), [첫 실행 문제 해결](first-run-troubleshooting.md), [운영 용량](ops-sizing.md)
- [역할별 홈 설계](superpowers/specs/2026-11-19-role-dashboards-design.md)는 홈 화면 코드에서 참조한다.
